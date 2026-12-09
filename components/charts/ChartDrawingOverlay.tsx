'use client';

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { IChartApi, ISeriesApi, Time } from 'lightweight-charts';
import {
  FIBONACCI_LEVELS,
  type ChartAnchor,
  type ChartDrawing,
  type DrawingToolMode,
  type DrawingType,
  defaultStyleFor,
  generateId,
  isComplete,
  isCreationTool,
  maxAnchorsFor,
  minAnchorsFor,
} from '@/lib/charts/drawings';
import { useDrawingStore } from '@/lib/charts/drawingStore';

const HIT_RADIUS = 10; // px, anchor / drawing hit-test

type ChartDrawingOverlayProps = {
  containerRef: React.RefObject<HTMLDivElement | null>;
  chartApi: IChartApi | null;
  priceApi: ISeriesApi<'Candlestick'> | null;
  chartId: string;
};

type DragState = {
  mode: 'none' | 'anchor' | 'drawing' | 'create';
  drawingId: string | null;
  anchorIndex: number;
  // Chart coordinates at drag start (for whole-drawing moves)
  startTime: number;
  startPrice: number;
};

// --- chart coordinate conversion --------------------------------------
function toScreenX(chartApi: IChartApi, time: number): number | null {
  const c = chartApi.timeScale().timeToCoordinate(time as unknown as Time);
  return c === null ? null : Number(c);
}

function toScreenY(priceApi: ISeriesApi<'Candlestick'>, price: number): number | null {
  const c = priceApi.priceToCoordinate(price);
  return c === null ? null : Number(c);
}

function timeFromScreen(chartApi: IChartApi, x: number): number | null {
  const t = chartApi.timeScale().coordinateToTime(x);
  return t === null ? null : Number(t);
}

function priceFromScreen(priceApi: ISeriesApi<'Candlestick'>, y: number): number | null {
  const p = priceApi.coordinateToPrice(y);
  return p === null ? null : Number(p);
}

export function ChartDrawingOverlay({
  containerRef,
  chartApi,
  priceApi,
  chartId,
}: ChartDrawingOverlayProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const chartApiRef = useRef<IChartApi | null>(null);
  const priceApiRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const rafRef = useRef<number | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<DragState>({
    mode: 'none',
    drawingId: null,
    anchorIndex: 0,
    startTime: 0,
    startPrice: 0,
  });
  const activeDrawingIdRef = useRef<string | null>(null);

  // Keep the latest chart APIs in refs so pointer handlers always read them
  // without needing them as effect dependencies.
  useEffect(() => {
    chartApiRef.current = chartApi;
    priceApiRef.current = priceApi;
  }, [chartApi, priceApi]);

  const {
    drawings,
    selectedId,
    activeTool,
    color,
    lineWidth,
    lineStyle,
    text,
    setActiveTool,
    selectDrawing,
    addDrawing,
    updateDrawing,
    deleteDrawing,
    moveAnchor,
    moveDrawing,
    undo,
    redo,
    pushHistory,
  } = useDrawingStore();

  // --- sizing ---------------------------------------------------------
  // Dimensions are read directly from the container ref on every render so the
  // overlay is immediately synchronized with the container size (including the
  // initial mount). The ResizeObserver below only forces a re-render when the
  // container is resized after mount.
  const [, forceResize] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      forceResize((n) => n + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [containerRef]);

  const containerEl = containerRef.current;
  const width = containerEl?.clientWidth ?? 0;
  const height = containerEl?.clientHeight ?? 0;

  // --- chart coordinate conversion subscriptions (zoom / pan) ---------
  useEffect(() => {
    if (!chartApi) return;
    const timeScale = chartApi.timeScale();
    const onChange = () => {
      // Schedule a light tick so drawings follow zoom / pan.
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
        });
      }
    };
    const subscribeTime =
      typeof timeScale.subscribeVisibleTimeRangeChange === 'function';
    const unsubscribeTime =
      typeof timeScale.unsubscribeVisibleTimeRangeChange === 'function';
    if (subscribeTime) {
      timeScale.subscribeVisibleTimeRangeChange(onChange);
    }
    return () => {
      if (unsubscribeTime) {
        timeScale.unsubscribeVisibleTimeRangeChange(onChange);
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [chartApi]);

  // --- persistence: bind the store to this chart instance -------------
  useEffect(() => {
    if (!chartId) return;
    if (useDrawingStore.getState().chartId !== chartId) {
      useDrawingStore.getState().setChartId(chartId);
    }
  }, [chartId]);

  // --- keyboard shortcuts ---------------------------------------------
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const { activeTool: tool } = useDrawingStore.getState();
      const isCmd = e.ctrlKey || e.metaKey;

      if (e.key === 'Escape') {
        e.preventDefault();
        if (tool !== 'cursor') setActiveTool('cursor');
        dragRef.current = {
          mode: 'none',
          drawingId: null,
          anchorIndex: 0,
          startTime: 0,
          startPrice: 0,
        };
        pointerDownRef.current = null;
        activeDrawingIdRef.current = null;
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const id = useDrawingStore.getState().selectedId;
        if (id !== null) deleteDrawing(id);
        return;
      }

      if (isCmd && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }

      if (isCmd && e.key === 'z' && e.shiftKey) {
        e.preventDefault();
        redo();
        return;
      }

      const key = e.key.toLowerCase();
      const shortcutToTool: Record<string, DrawingToolMode> = {
        h: 'horizontal-line',
        t: 'trend-line',
        f: 'fibonacci',
        e: 'eraser',
        v: 'cursor',
        i: 'vertical-line',
        r: 'ray',
        g: 'rectangle',
        a: 'text',
        l: 'arrow',
        c: 'parallel-channel',
      };
      const target = shortcutToTool[key];
      if (target && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setActiveTool(target);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setActiveTool, deleteDrawing, undo, redo]);

  // --- helpers --------------------------------------------------------
  const ready = Boolean(chartApi && priceApi && width > 0 && height > 0);

  const pointsForDrawing = useCallback(
    (drawing: ChartDrawing): { x: number; y: number }[] | null => {
      if (!ready || !chartApi || !priceApi) return null;
      const pts: { x: number; y: number }[] = [];
      for (const a of drawing.anchors) {
        const x = toScreenX(chartApi, a.time);
        const y = toScreenY(priceApi, a.price);
        if (x === null || y === null) return null;
        pts.push({ x, y });
      }
      return pts;
    },
    [chartApi, priceApi, ready]
  );

  // Extend a segment (p0 -> p1) to the chart bounding box (used by rays).
  const extendToBounds = useCallback(
    (p0: { x: number; y: number }, p1: { x: number; y: number }) => {
      let tMin = 0;
      let tMax = 1;
      const clip = (bound: number, start: number, delta: number, lo: number, hi: number) => {
        if (Math.abs(delta) < 1e-6) {
          return start >= lo && start <= hi;
        }
        let t0 = (lo - start) / delta;
        let t1 = (hi - start) / delta;
        if (t0 > t1) [t0, t1] = [t1, t0];
        tMin = Math.max(tMin, t0);
        tMax = Math.min(tMax, t1);
        return tMin <= tMax;
      };
      if (!clip(width, p0.x, p1.x - p0.x, 0, width)) return null;
      if (!clip(height, p0.y, p1.y - p0.y, 0, height)) return null;
      if (tMin > tMax) return null;
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      return {
        from: { x: p0.x + dx * tMin, y: p0.y + dy * tMin },
        to: { x: p0.x + dx * tMax, y: p0.y + dy * tMax },
      };
    },
    [width, height]
  );

  // --- pointer helpers ------------------------------------------------
  const svgPoint = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const svg = svgRef.current;
      const el = containerRef.current;
      if (!svg || !el) return null;
      // The overlay SVG sits absolutely at the container's top-left corner, so
      // client coordinates offset by the container's bounding rect give svg
      // coordinates. This avoids relying on SVG CTM (unavailable in jsdom).
      const rect = el.getBoundingClientRect();
      // eslint-disable-next-line no-console
      console.log(
        '[overlay] svgPoint clientX=',
        clientX,
        'clientY=',
        clientY,
        'rect.left=',
        rect.left,
        'rect.top=',
        rect.top
      );
      return { x: clientX - rect.left, y: clientY - rect.top };
    },
    [containerRef]
  );

  const hitAnchor = useCallback(
    (pts: { x: number; y: number }[], px: number, py: number): number | null => {
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i]!;
        const dx = p.x - px;
        const dy = p.y - py;
        if (dx * dx + dy * dy <= HIT_RADIUS * HIT_RADIUS) return i;
      }
      return null;
    },
    []
  );

  const distanceToSegment = useCallback(
    (px: number, py: number, a: { x: number; y: number }, b: { x: number; y: number }) => {
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const apx = px - a.x;
      const apy = py - a.y;
      const len2 = abx * abx + aby * aby;
      if (len2 === 0) return Math.hypot(apx, apy);
      let t = (apx * abx + apy * aby) / len2;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(px - (a.x + abx * t), py - (a.y + aby * t));
    },
    []
  );

  const hitDrawing = useCallback(
    (drawing: ChartDrawing, pts: { x: number; y: number }[], px: number, py: number) => {
      const anchorHit = hitAnchor(pts, px, py);
      if (anchorHit !== null) return { kind: 'anchor', index: anchorHit } as const;
      for (let i = 0; i < pts.length - 1; i++) {
        if (distanceToSegment(px, py, pts[i]!, pts[i + 1]!) <= HIT_RADIUS) {
          return { kind: 'body', index: i } as const;
        }
      }
      if (pts.length === 1) {
        const p0 = pts[0]!;
        const d = Math.hypot(p0.x - px, p0.y - py);
        if (d <= HIT_RADIUS + 20) return { kind: 'body', index: 0 } as const;
      }
      return null;
    },
    [hitAnchor, distanceToSegment]
  );

  const findHitDrawing = useCallback(
    (px: number, py: number) => {
      for (const d of drawings) {
        const pts = pointsForDrawing(d);
        if (!pts) continue;
        const hit = hitDrawing(d, pts, px, py);
        if (hit) return { drawing: d, hit, pts };
      }
      return null;
    },
    [drawings, pointsForDrawing, hitDrawing]
  );

  // --- pointer events -------------------------------------------------
  const startCreate = useCallback(
    (clientX: number, clientY: number) => {
      if (!ready || !chartApiRef.current) return;
      const sp = svgPoint(clientX, clientY);
      if (!sp) return;
      const t = timeFromScreen(chartApiRef.current!, sp.x);
      const p = priceFromScreen(priceApiRef.current!, sp.y);
      // eslint-disable-next-line no-console
      console.log(
        '[overlay] startCreate sp=',
        sp,
        't=',
        t,
        'p=',
        p,
        'chartApiRef=',
        !!chartApiRef.current,
        'priceApiRef=',
        !!priceApiRef.current
      );
      if (t === null || p === null) return;
      const anchor: ChartAnchor = { time: t, price: p };
      const style = defaultStyleFor();
      const drawing: ChartDrawing = {
        id: generateId(),
        type: activeTool as DrawingType,
        anchors: [anchor],
        color,
        lineWidth,
        lineStyle,
        fillColor: style.fillColor,
        text: text || '',
        visible: true,
      };
      pointerDownRef.current = { x: sp.x, y: sp.y };
      dragRef.current = {
        mode: 'create',
        drawingId: null,
        anchorIndex: 0,
        startTime: t,
        startPrice: p,
      };
      activeDrawingIdRef.current = null;
      addDrawing(drawing);
    },
    [
      ready,
      svgPoint,
      activeTool,
      color,
      lineWidth,
      lineStyle,
      text,
      addDrawing,
    ]
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.stopPropagation();
      const svg = svgRef.current;
      if (!svg) return;
      if (typeof svg.setPointerCapture === 'function') {
        svg.setPointerCapture(e.pointerId);
      }

      const sp = svgPoint(e.clientX, e.clientY);
      if (!sp) return;

      if (isCreationTool(activeTool)) {
        startCreate(e.clientX, e.clientY);
        return;
      }

      if (activeTool === 'eraser') {
        const hit = findHitDrawing(sp.x, sp.y);
        if (hit) {
          deleteDrawing(hit.drawing.id);
          if (selectedId === hit.drawing.id) selectDrawing(null);
        }
        return;
      }

      // Cursor / select mode.
      const hit = findHitDrawing(sp.x, sp.y);
      if (!hit) {
        // Empty area: release the overlay so the chart can pan.
        if (typeof svg.releasePointerCapture === 'function') {
          svg.releasePointerCapture(e.pointerId);
        }
        svg.style.pointerEvents = 'none';
        const restore = () => {
          if (svgRef.current) svgRef.current.style.pointerEvents = 'auto';
          window.removeEventListener('pointerup', restore);
        };
        window.addEventListener('pointerup', restore, { once: true });
        selectDrawing(null);
        return;
      }

      selectDrawing(hit.drawing.id);
      activeDrawingIdRef.current = null;
      if (hit.hit.kind === 'anchor') {
        dragRef.current = {
          mode: 'anchor',
          drawingId: hit.drawing.id,
          anchorIndex: hit.hit.index,
          startTime: hit.drawing.anchors[hit.hit.index]!.time,
          startPrice: hit.drawing.anchors[hit.hit.index]!.price,
        };
      } else {
        const base = hit.drawing.anchors[0]!;
        dragRef.current = {
          mode: 'drawing',
          drawingId: hit.drawing.id,
          anchorIndex: 0,
          startTime: base.time,
          startPrice: base.price,
        };
      }
    },
    [
      activeTool,
      svgPoint,
      startCreate,
      findHitDrawing,
      deleteDrawing,
      selectDrawing,
      selectedId,
    ]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (dragRef.current.mode === 'none') return;
      const sp = svgPoint(e.clientX, e.clientY);
      if (!sp) return;
      const t = timeFromScreen(chartApiRef.current!, sp.x);
      const p = priceFromScreen(priceApiRef.current!, sp.y);
      if (t === null || p === null) return;

      const mode = dragRef.current.mode;
      if (mode === 'anchor' && dragRef.current.drawingId) {
        moveAnchor(dragRef.current.drawingId, dragRef.current.anchorIndex, {
          time: t,
          price: p,
        });
      } else if (mode === 'drawing' && dragRef.current.drawingId) {
        moveDrawing(
          dragRef.current.drawingId,
          t - dragRef.current.startTime,
          p - dragRef.current.startPrice
        );
        dragRef.current.startTime = t;
        dragRef.current.startPrice = p;
      } else if (mode === 'create') {
        const currentId = useDrawingStore
          .getState()
          .drawings.at(-1)?.id;
        if (!currentId) return;
        if (currentId !== activeDrawingIdRef.current) {
          activeDrawingIdRef.current = currentId;
        }
        const drawing = useDrawingStore
          .getState()
          .drawings.find((d) => d.id === currentId);
        if (!drawing) return;
        const max = maxAnchorsFor(drawing.type);
        if (drawing.anchors.length < max) {
          updateDrawing(currentId, {
            anchors: [...drawing.anchors, { time: t, price: p }],
          });
        } else if (drawing.anchors.length === max && max === 2) {
          updateDrawing(currentId, {
            anchors: [drawing.anchors[0]!, { time: t, price: p }],
          });
        }
      }
    },
    [svgPoint, moveAnchor, moveDrawing, updateDrawing]
  );

  const onPointerUp = useCallback(() => {
    if (dragRef.current.mode === 'create') {
      const state = useDrawingStore.getState();
      const drawingId = state.drawings.at(-1)?.id;
      if (drawingId) {
        const drawing = state.drawings.find((d) => d.id === drawingId)!;
        if (!minAnchorsFor(drawing.type)) {
          deleteDrawing(drawingId);
        } else if (!isComplete(drawing.type, drawing.anchors)) {
          deleteDrawing(drawingId);
        } else {
          pushHistory();
          selectDrawing(drawingId ?? null);
          updateDrawing(drawingId, { selected: true });
        }
      }
    }
    dragRef.current = {
      mode: 'none',
      drawingId: null,
      anchorIndex: 0,
      startTime: 0,
      startPrice: 0,
    };
    pointerDownRef.current = null;
    activeDrawingIdRef.current = null;
    const svg = svgRef.current;
    if (svg) svg.style.pointerEvents = 'auto';
  }, [deleteDrawing, pushHistory, selectDrawing, updateDrawing]);

  // --- render ---------------------------------------------------------
  if (!ready) return null;

  const elements: React.ReactNode[] = [];

  for (const drawing of drawings) {
    const pts = pointsForDrawing(drawing);
    if (!pts) continue;
    const selected = drawing.id === selectedId;

    const dash =
      drawing.lineStyle === 'dashed'
        ? '6,4'
        : drawing.lineStyle === 'dotted'
          ? '2,2'
          : 'none';

    const baseProps = {
      'data-drawing-id': drawing.id,
      'data-selected': selected,
      stroke: drawing.color,
      strokeWidth: drawing.lineWidth,
      strokeDasharray: dash,
      fill: drawing.fillColor ?? 'none',
    } as const;

    switch (drawing.type) {
      case 'horizontal-line': {
        const y = pts[0]!.y;
        elements.push(
          <line
            key={drawing.id}
            {...baseProps}
            x1={0}
            y1={y}
            x2={width}
            y2={y}
            className="optionx-drawing"
          />
        );
        break;
      }
      case 'vertical-line': {
        const x = pts[0]!.x;
        elements.push(
          <line
            key={drawing.id}
            {...baseProps}
            x1={x}
            y1={0}
            x2={x}
            y2={height}
            className="optionx-drawing"
          />
        );
        break;
      }
      case 'text': {
        const content = drawing.text || 'Text';
        const boxWidth = Math.max(44, content.length * 6 + 12);
        elements.push(
          <g
            key={drawing.id}
            data-drawing-id={drawing.id}
            className="optionx-drawing"
            transform={`translate(${pts[0]!.x},${pts[0]!.y})`}
          >
            <rect
              x={-boxWidth / 2}
              y={-11}
              width={boxWidth}
              height={18}
              fill={drawing.fillColor ?? '#0B0E14'}
              stroke={drawing.color}
              strokeWidth={1}
              rx={4}
            />
            <text
              x={0}
              y={5}
              fill={drawing.color}
              fontSize={11}
              fontFamily="JetBrains Mono, monospace"
              textAnchor="middle"
              pointerEvents="none"
            >
              {content}
            </text>
          </g>
        );
        break;
      }
      case 'arrow': {
        if (pts.length >= 2) {
          const from = pts[0]!;
          const to = pts[1]!;
          elements.push(
            <line
              key={drawing.id}
              {...baseProps}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              className="optionx-drawing"
            />
          );
          const headLen = 8;
          const angle = Math.atan2(to.y - from.y, to.x - from.x);
          elements.push(
            <polygon
              key={`${drawing.id}-head`}
              points={`${to.x},${to.y} ${to.x - headLen * Math.cos(angle - Math.PI / 6)},${to.y - headLen * Math.sin(angle - Math.PI / 6)} ${to.x - headLen * Math.cos(angle + Math.PI / 6)},${to.y - headLen * Math.sin(angle + Math.PI / 6)}`}
              fill={drawing.color}
              className="optionx-drawing"
            />
          );
        }
        break;
      }
      case 'trend-line': {
        if (pts.length >= 2) {
          elements.push(
            <line
              key={drawing.id}
              {...baseProps}
              x1={pts[0]!.x}
              y1={pts[0]!.y}
              x2={pts[1]!.x}
              y2={pts[1]!.y}
              className="optionx-drawing"
            />
          );
        }
        break;
      }
      case 'ray': {
        if (pts.length >= 2) {
          const ext = extendToBounds(pts[0]!, pts[1]!);
          if (ext) {
            elements.push(
              <line
                key={drawing.id}
                {...baseProps}
                x1={ext.from.x}
                y1={ext.from.y}
                x2={ext.to.x}
                y2={ext.to.y}
                className="optionx-drawing"
              />
            );
          }
        }
        break;
      }
      case 'rectangle': {
        if (pts.length >= 2) {
          const a = pts[0]!;
          const b = pts[1]!;
          elements.push(
            <rect
              key={drawing.id}
              {...baseProps}
              x={Math.min(a.x, b.x)}
              y={Math.min(a.y, b.y)}
              width={Math.abs(b.x - a.x)}
              height={Math.abs(b.y - a.y)}
              className="optionx-drawing"
            />
          );
        }
        break;
      }
      case 'fibonacci': {
        if (pts.length >= 2) {
          const p0 = pts[0]!.y;
          const p1 = pts[1]!.y;
          for (const { label, ratio } of FIBONACCI_LEVELS) {
            const y = p0 + (p1 - p0) * ratio;
            elements.push(
              <line
                key={`fib-${drawing.id}-${label}`}
                {...baseProps}
                x1={0}
                y1={y}
                x2={width}
                y2={y}
                strokeWidth={drawing.lineWidth * 0.6}
                className="optionx-drawing"
              />
            );
            elements.push(
              <text
                key={`fib-label-${drawing.id}-${label}`}
                data-drawing-id={drawing.id}
                x={width - 6}
                y={y - 4}
                fill={drawing.color}
                fontSize={9}
                fontFamily="JetBrains Mono, monospace"
                textAnchor="end"
                pointerEvents="none"
              >
                {label}
              </text>
            );
          }
        }
        break;
      }
      case 'parallel-channel': {
        if (pts.length >= 3) {
          const a = pts[0]!;
          const b = pts[1]!;
          const c = pts[2]!;
          const ext1 = extendToBounds(a, b);
          const dirX = b.x - a.x;
          const dirY = b.y - a.y;
          const len = Math.hypot(dirX, dirY) || 1;
          const p2 = {
            x: c.x + (dirX / len) * 1000,
            y: c.y + (dirY / len) * 1000,
          };
          const ext2 = extendToBounds(c, p2);
          if (ext1) {
            elements.push(
              <line
                key={`${drawing.id}-1`}
                {...baseProps}
                x1={ext1.from.x}
                y1={ext1.from.y}
                x2={ext1.to.x}
                y2={ext1.to.y}
                className="optionx-drawing"
              />
            );
          }
          if (ext2) {
            elements.push(
              <line
                key={`${drawing.id}-2`}
                {...baseProps}
                x1={ext2.from.x}
                y1={ext2.from.y}
                x2={ext2.to.x}
                y2={ext2.to.y}
                className="optionx-drawing"
              />
            );
          }
        }
        break;
      }
    }

    // Selection handles.
    if (selected) {
      for (let i = 0; i < pts.length; i++) {
        const handle = pts[i]!;
        elements.push(
          <circle
            key={`handle-${drawing.id}-${i}`}
            cx={handle.x}
            cy={handle.y}
            r={5}
            fill="#0B0E14"
            stroke={drawing.color}
            strokeWidth={2}
            className="optionx-drawing-handle"
            style={{ cursor: 'crosshair' }}
          />
        );
      }
    }
  }

  return (
    <svg
      ref={svgRef}
      data-testid="optionx-drawing-overlay"
      className="optionx-drawing-overlay"
      width={width}
      height={height}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        display: 'block',
        // 'auto' so selection / drawing tools can capture; empty-area clicks in
        // cursor mode temporarily release the overlay so the chart can pan.
        pointerEvents: 'auto',
        zIndex: 4,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      aria-label="Chart drawing layer"
    >
      <defs>
        <style>{`
          .optionx-drawing { stroke-linecap: round; stroke-linejoin: round; }
          .optionx-drawing-handle { cursor: crosshair; }
        `}</style>
      </defs>
      {elements}
    </svg>
  );
}
