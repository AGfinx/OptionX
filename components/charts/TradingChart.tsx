'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { ChartInterval, ChartMode } from '@/lib/schemas/cockpit';
import type {
  CandlestickPoint,
  ChartMarker,
  LineSeriesInput,
  VolumePoint,
} from '@/lib/charts/seriesAdapters';
import {
  computeEma,
  computeMacd,
  computeRsi,
  computeSma,
  computeVwap,
  type IndicatorId,
  type ScalarPoint,
} from '@/components/charts/indicators';
import { ChartToolbar } from '@/components/charts/ChartToolbar';
import { ChartDrawingTools } from '@/components/charts/ChartDrawingTools';
import { ChartDrawingOverlay } from '@/components/charts/ChartDrawingOverlay';
import { useDrawingStore } from '@/lib/charts/drawingStore';
import { ChartLegend, type CrosshairLegendState } from '@/components/charts/ChartLegend';
import { ChartEmptyState } from '@/components/charts/ChartEmptyState';
import {
  ChartDataStatus,
  type ChartFeedStatus,
} from '@/components/charts/ChartDataStatus';
import { usePlatformStore } from '@/state/usePlatformStore';

export type TradingChartProps = {
  symbol: string;
  mode: ChartMode;
  interval: ChartInterval;
  source: string;
  operatingModeLabel: string;
  candles?: CandlestickPoint[];
  volume?: VolumePoint[];
  lines?: LineSeriesInput[];
  markers?: ChartMarker[];
  status: ChartFeedStatus;
  statusNote?: string;
  lastUpdated?: string;
  openInterest?: number;
  volume24h?: number;
  onIntervalChange?: (interval: ChartInterval) => void;
  onModeChange?: (mode: ChartMode) => void;
  onMarkerSelect?: (marker: ChartMarker) => void;
};

const EMPTY_CANDLES: CandlestickPoint[] = [];
const EMPTY_VOLUME: VolumePoint[] = [];
const EMPTY_LINES: LineSeriesInput[] = [];
const EMPTY_MARKERS: ChartMarker[] = [];

// Browser-prefixed Fullscreen API fallbacks. The fullscreen request is made on
// the chart's container wrapper so the chart, toolbar, and legend all expand
// together and stay usable while fullscreen.
const requestFullscreen = (el: Element): Promise<void> => {
  const request =
    el.requestFullscreen ??
    prefixedElementMethod(el, 'webkitRequestFullscreen') ??
    prefixedElementMethod(el, 'mozRequestFullScreen') ??
    prefixedElementMethod(el, 'msRequestFullscreen');
  if (request) {
    return request.call(el) as Promise<void>;
  }
  return Promise.reject(new Error('Fullscreen API is not available'));
};

const exitFullscreenDocument = (): Promise<void> => {
  const exit =
    document.exitFullscreen ??
    prefixedDocumentMethod('webkitExitFullscreen') ??
    prefixedDocumentMethod('mozCancelFullScreen') ??
    prefixedDocumentMethod('msExitFullscreen');
  if (exit) {
    return exit.call(document) as Promise<void>;
  }
  return Promise.reject(new Error('Fullscreen API is not available'));
};

const prefixedElementMethod = (
  el: Element,
  name: 'webkitRequestFullscreen' | 'mozRequestFullScreen' | 'msRequestFullscreen'
): (() => Promise<void>) | undefined => {
  const method = (el as unknown as Record<string, unknown>)[name];
  return typeof method === 'function'
    ? (method as unknown as (() => Promise<void>))
    : undefined;
};

const prefixedDocumentMethod = (
  name: 'webkitExitFullscreen' | 'mozCancelFullScreen' | 'msExitFullscreen'
): (() => Promise<void>) | undefined => {
  const method = (document as unknown as Record<string, unknown>)[name];
  return typeof method === 'function'
    ? (method as unknown as (() => Promise<void>))
    : undefined;
};

const fullscreenElement = (): Element | null => {
  const doc = document as unknown as Record<string, unknown>;
  return (
    (doc.fullscreenElement ??
      doc.webkitFullscreenElement ??
      doc.mozFullScreenElement ??
      doc.msFullscreenElement) as Element | null
  );
};

const FULLSCREEN_CHANGE_EVENTS: ReadonlyArray<string> = [
  'fullscreenchange',
  'webkitfullscreenchange',
  'mozfullscreenchange',
  'MSFullscreenChange',
];

export function TradingChart({
  symbol,
  mode,
  interval,
  source,
  operatingModeLabel,
  candles = EMPTY_CANDLES,
  volume = EMPTY_VOLUME,
  lines = EMPTY_LINES,
  markers = EMPTY_MARKERS,
  status,
  statusNote,
  lastUpdated,
  openInterest,
  volume24h,
  onIntervalChange,
  onModeChange,
  onMarkerSelect,
}: TradingChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const rafRef = useRef<number | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const lineSeriesMapRef = useRef<Map<string, ISeriesApi<'Line'>>>(new Map());
  const markersApiRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const markerTargetRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null>(null);
  const macdHistRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const prevCandlesMetaRef = useRef<{
    len: number;
    firstTime: unknown;
    lastTime: unknown;
  }>({ len: 0, firstTime: undefined, lastTime: undefined });

  const [activeIndicators, setActiveIndicators] = useState<IndicatorId[]>(['EMA_12']);
  const [showVolume, setShowVolume] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(() => !!fullscreenElement());
  const [chartApi, setChartApi] = useState<IChartApi | null>(null);
  const [priceApi, setPriceApi] = useState<ISeriesApi<'Candlestick'> | null>(null);
  const [chartInitError, setChartInitError] = useState<string | null>(null);
  const [selectedMarker, setSelectedMarker] = useState<ChartMarker | null>(null);

  const [hoverCrosshair, setHoverCrosshair] = useState<CrosshairLegendState | null>(
    null
  );

  const session = usePlatformStore((s) => s.session);
  const chartId = `drawings:${session?.orgId ?? 'anon'}:${symbol}:${interval}`;

  const activeTool = useDrawingStore((s) => s.activeTool);
  const selectedId = useDrawingStore((s) => s.selectedId);
  const drawingsCount = useDrawingStore((s) => s.drawings.length);
  const dcColor = useDrawingStore((s) => s.color);
  const dcLineWidth = useDrawingStore((s) => s.lineWidth);
  const dcLineStyle = useDrawingStore((s) => s.lineStyle);
  const setActiveTool = useDrawingStore((s) => s.setActiveTool);
  const deleteDrawing = useDrawingStore((s) => s.deleteDrawing);
  const clearDrawings = useDrawingStore((s) => s.clearDrawings);
  const undo = useDrawingStore((s) => s.undo);
  const redo = useDrawingStore((s) => s.redo);
  const setDrawingStyle = useDrawingStore((s) => s.setDrawingStyle);

  // Base scalar series for indicator calculation (from real OHLC closes or primary line)
  const baseScalarPoints: ScalarPoint[] = useMemo(() => {
    if (candles.length > 0) {
      return candles.map((c) => ({ time: c.time, value: c.close }));
    }
    const primary = lines[0]?.data ?? [];
    return primary.map((p) => ({ time: p.time, value: p.value }));
  }, [candles, lines]);

  // Calculate active indicators locally from real normalized data
  const indicatorOutputs = useMemo(() => {
    const lineOverlays: LineSeriesInput[] = [];
    const notes: string[] = [];
    let rsiData: ScalarPoint[] = [];
    let macdData: ReturnType<typeof computeMacd>['data'] = [];

    for (const ind of activeIndicators) {
      if (ind === 'EMA_12') {
        const res = computeEma(baseScalarPoints, 12);
        if (res.available) {
          lineOverlays.push({
            id: 'ind-ema-12',
            label: res.label,
            color: '#00E5FF',
            lineWidth: 1,
            data: res.data,
          });
        } else if (res.reason) {
          notes.push(`${res.label}: ${res.reason}`);
        }
      } else if (ind === 'EMA_26') {
        const res = computeEma(baseScalarPoints, 26);
        if (res.available) {
          lineOverlays.push({
            id: 'ind-ema-26',
            label: res.label,
            color: '#FFB300',
            lineWidth: 1,
            data: res.data,
          });
        } else if (res.reason) {
          notes.push(`${res.label}: ${res.reason}`);
        }
      } else if (ind === 'SMA_20') {
        const res = computeSma(baseScalarPoints, 20);
        if (res.available) {
          lineOverlays.push({
            id: 'ind-sma-20',
            label: res.label,
            color: '#E6EDF3',
            lineWidth: 1,
            dashed: true,
            data: res.data,
          });
        } else if (res.reason) {
          notes.push(`${res.label}: ${res.reason}`);
        }
      } else if (ind === 'VWAP') {
        const volMap = new Map(volume.map((v) => [v.time, v.value]));
        const vwapBars = candles.map((c) => ({
          time: c.time,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: volMap.get(c.time) ?? 0,
        }));
        const res = computeVwap(vwapBars);
        if (res.available) {
          lineOverlays.push({
            id: 'ind-vwap',
            label: res.label,
            color: '#7C4DFF',
            lineWidth: 2,
            data: res.data,
          });
        } else if (res.reason) {
          notes.push(res.reason);
        }
      } else if (ind === 'RSI_14') {
        const res = computeRsi(baseScalarPoints, 14);
        if (res.available) rsiData = res.data;
        else if (res.reason) notes.push(`${res.label}: ${res.reason}`);
      } else if (ind === 'MACD_12_26_9') {
        const res = computeMacd(baseScalarPoints, 12, 26, 9);
        if (res.available) macdData = res.data;
        else if (res.reason) notes.push(`${res.label}: ${res.reason}`);
      }
    }

    return { lineOverlays, rsiData, macdData, notes };
  }, [activeIndicators, baseScalarPoints, candles, volume]);

  const hasRenderableData = candles.length > 0 || lines.some((l) => l.data.length > 0);

  // Default legend values when crosshair is not hovering
  const defaultLegend = useMemo<CrosshairLegendState>(() => {
    const lastC = candles[candles.length - 1];
    const firstC = candles[0];
    if (lastC) {
      const changePct =
        firstC && firstC.open > 0
          ? ((lastC.close - firstC.open) / firstC.open) * 100
          : undefined;
      const lastV = volume[volume.length - 1];
      return {
        timeUtc: lastC.time,
        open: lastC.open,
        high: lastC.high,
        low: lastC.low,
        close: lastC.close,
        changePct,
        volume: lastV?.value,
        lineValues: [],
      };
    }

    const primary = lines[0]?.data ?? [];
    const lastL = primary[primary.length - 1];
    const firstL = primary[0];
    const changePct =
      firstL && firstL.value !== 0 && lastL
        ? ((lastL.value - firstL.value) / Math.abs(firstL.value)) * 100
        : undefined;

    return {
      timeUtc: lastL?.time,
      primaryValue: lastL?.value,
      changePct,
      lineValues: lines.slice(0, 3).map((l) => ({
        label: l.label,
        value: l.data[l.data.length - 1]?.value ?? 0,
        color: l.color,
      })),
    };
  }, [candles, lines, volume]);

  // Resize the lightweight-charts instance to match the chart container's
  // current box. Used after entering/exiting fullscreen and on viewport or
  // orientation changes; scheduled via rAF so the DOM has settled first.
  const scheduleResize = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const chart = chartRef.current;
      const el = containerRef.current;
      if (!chart || !el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        chart.applyOptions({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    });
  }, []);

  const enterFullscreen = useCallback(async () => {
    const el = wrapperRef.current;
    if (!el) return;
    try {
      await requestFullscreen(el);
    } catch {
      // Fall back to an inline expanded layout when the Fullscreen API is
      // unavailable (e.g. a restricted iframe) so the UI still expands.
      setIsFullscreen(true);
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    try {
      await exitFullscreenDocument();
    } catch {
      setIsFullscreen(false);
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (isFullscreen) {
      void exitFullscreen();
    } else {
      void enterFullscreen();
    }
  }, [isFullscreen, enterFullscreen, exitFullscreen]);

  // Create chart ONCE on mount + ResizeObserver + clean dispose on unmount
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let chart: IChartApi;
    try {
      chart = createChart(el, {
        width: Math.max(el.clientWidth, 300),
        height: isFullscreen ? 480 : 320,
        layout: {
          background: { type: ColorType.Solid, color: '#0B0E14' },
          textColor: '#8B949E',
          fontFamily: 'JetBrains Mono, monospace',
          fontSize: 11,
        },
        grid: {
          vertLines: { color: '#1C222B' },
          horzLines: { color: '#1C222B' },
        },
        crosshair: {
          vertLine: { color: '#00E5FF', width: 1, style: LineStyle.Dashed },
          horzLine: { color: '#00E5FF', width: 1, style: LineStyle.Dashed },
        },
        rightPriceScale: {
          borderColor: '#30363D',
        },
        timeScale: {
          borderColor: '#30363D',
          timeVisible: true,
          secondsVisible: false,
        },
        localization: {
          timeFormatter: (t: Time) => {
            if (typeof t === 'number') {
              return new Intl.DateTimeFormat('en-US', {
                month: 'short',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              }).format(new Date(t * 1000));
            }
            return String(t);
          },
        },
      });
    } catch (err) {
      setChartInitError(
        err instanceof Error ? err.message : 'Lightweight Charts canvas unavailable'
      );
      return;
    }

    chartRef.current = chart;
    setChartApi(chart);
    const lineMap = lineSeriesMapRef.current;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#00C853',
      downColor: '#FF1744',
      borderUpColor: '#00C853',
      borderDownColor: '#FF1744',
      wickUpColor: '#00C853',
      wickDownColor: '#FF1744',
    });
    candleSeriesRef.current = candleSeries;
    setPriceApi(candleSeries);
    markersApiRef.current = createSeriesMarkers(candleSeries, []);
    markerTargetRef.current = candleSeries;

    const volSeries = chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: 'volume' },
        priceScaleId: '',
      },
      1
    );
    volumeSeriesRef.current = volSeries;

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoverCrosshair(null);
        return;
      }
      const cVal = param.seriesData.get(candleSeries) as
        | { open?: number; high?: number; low?: number; close?: number }
        | undefined;
      const vVal = param.seriesData.get(volSeries) as { value?: number } | undefined;

      const lineValues: CrosshairLegendState['lineValues'] = [];
      for (const [label, sApi] of lineMap.entries()) {
        const d = param.seriesData.get(sApi) as { value?: number } | undefined;
        if (d?.value !== undefined) {
          lineValues.push({ label, value: d.value, color: '#00E5FF' });
        }
      }

      setHoverCrosshair({
        timeUtc: typeof param.time === 'number' ? param.time : undefined,
        open: cVal?.open,
        high: cVal?.high,
        low: cVal?.low,
        close: cVal?.close,
        volume: vVal?.value,
        lineValues: lineValues.slice(0, 4),
      });
    });

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (rect && rect.width > 0) {
              chart.applyOptions({ width: Math.floor(rect.width) });
            }
          })
        : null;
    ro?.observe(el);

    return () => {
      ro?.disconnect();
      markersApiRef.current = null;
      lineMap.clear();
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      macdHistRef.current = null;
      chartRef.current = null;
      chart.remove();
    };
    // Intentionally create once; height/data updated cleanly without recreation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the fullscreen element styled in sync with the document's fullscreen
  // state (covers Escape) and resize the chart on fullscreen changes, window
  // resizes, and orientation changes.
  useEffect(() => {
    const handleFullscreenChange = () => {
      const next = !!fullscreenElement();
      setIsFullscreen(next);
      scheduleResize();
    };

    for (const eventName of FULLSCREEN_CHANGE_EVENTS) {
      document.addEventListener(eventName, handleFullscreenChange);
    }

    const handleWindowResize = () => {
      scheduleResize();
    };
    window.addEventListener('resize', handleWindowResize);
    window.addEventListener('orientationchange', handleWindowResize);

    // Measure once after mount so the chart matches the initial container size.
    scheduleResize();

    return () => {
      for (const eventName of FULLSCREEN_CHANGE_EVENTS) {
        document.removeEventListener(eventName, handleFullscreenChange);
      }
      window.removeEventListener('resize', handleWindowResize);
      window.removeEventListener('orientationchange', handleWindowResize);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleResize]);

  // Update series data in-place without recreating the chart instance
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const volSeries = volumeSeriesRef.current;
    if (!chart || !candleSeries || !volSeries) return;

    const prevMeta = prevCandlesMetaRef.current;
    const firstTime = candles[0]?.time;
    const lastCandle = candles[candles.length - 1];
    const lastTime = lastCandle?.time;
    const canIncrementalUpdate =
      candles.length > 0 &&
      typeof candleSeries.update === 'function' &&
      prevMeta.len === candles.length &&
      prevMeta.firstTime === firstTime &&
      prevMeta.lastTime === lastTime;

    if (canIncrementalUpdate && lastCandle) {
      candleSeries.update(lastCandle);
      const lastVol = volume[volume.length - 1];
      if (showVolume && lastVol && typeof volSeries.update === 'function') {
        volSeries.update(lastVol);
      } else {
        volSeries.setData(showVolume && candles.length > 0 ? volume : []);
      }
    } else {
      candleSeries.setData(candles);
      volSeries.setData(showVolume && candles.length > 0 ? volume : []);
      if (candles.length > 0 && prevMeta.len === 0) {
        const el = containerRef.current;
        if (el && el.clientWidth > 0) {
          chart.applyOptions({ width: Math.floor(el.clientWidth) });
        }
        chart.timeScale().fitContent();
      }
    }
    prevCandlesMetaRef.current = {
      len: candles.length,
      firstTime,
      lastTime,
    };

    const allLines = [...lines, ...indicatorOutputs.lineOverlays];
    const desiredLabels = new Set(allLines.map((l) => l.label));

    // Remove stale dynamic line series
    for (const [key, sApi] of lineSeriesMapRef.current.entries()) {
      if (!desiredLabels.has(key)) {
        chart.removeSeries(sApi);
        lineSeriesMapRef.current.delete(key);
      }
    }

    // Add or update line series
    for (const line of allLines) {
      let sApi = lineSeriesMapRef.current.get(line.label);
      if (!sApi) {
        sApi = chart.addSeries(LineSeries, {
          color: line.color,
          lineWidth: line.lineWidth ?? 2,
          lineStyle: line.dashed ? LineStyle.Dashed : LineStyle.Solid,
          title: line.label,
        });
        lineSeriesMapRef.current.set(line.label, sApi);
      }
      sApi.setData(line.data);
    }

    // Optional RSI / MACD sub-pane series
    if (indicatorOutputs.rsiData.length > 0) {
      let rsiApi = lineSeriesMapRef.current.get('RSI(14)');
      if (!rsiApi) {
        rsiApi = chart.addSeries(
          LineSeries,
          { color: '#FFB300', lineWidth: 1, title: 'RSI(14)' },
          1
        );
        lineSeriesMapRef.current.set('RSI(14)', rsiApi);
      }
      rsiApi.setData(indicatorOutputs.rsiData);
    }

    if (indicatorOutputs.macdData.length > 0) {
      if (!macdHistRef.current) {
        macdHistRef.current = chart.addSeries(
          HistogramSeries,
          { title: 'MACD Hist' },
          1
        );
      }
      macdHistRef.current.setData(
        indicatorOutputs.macdData.map((m) => ({
          time: m.time,
          value: m.histogram,
          color: m.histogram >= 0 ? 'rgba(0, 200, 83, 0.55)' : 'rgba(255, 23, 68, 0.55)',
        }))
      );
    } else if (macdHistRef.current) {
      macdHistRef.current.setData([]);
    }

    // Attach markers to candlestick series or first active line series
    const desiredTarget =
      candles.length > 0
        ? candleSeries
        : lineSeriesMapRef.current.values().next().value ?? null;
    if (desiredTarget) {
      if (markerTargetRef.current !== desiredTarget) {
        markersApiRef.current?.setMarkers([]);
        markersApiRef.current = createSeriesMarkers(desiredTarget, []);
        markerTargetRef.current = desiredTarget;
      }
      const lwMarkers: SeriesMarker<Time>[] = markers.map((m) => ({
        time: m.time as UTCTimestamp,
        position: m.position,
        shape: m.shape,
        color: m.color,
        text: m.text,
      }));
      markersApiRef.current?.setMarkers(lwMarkers);
    }
  }, [candles, volume, lines, indicatorOutputs, markers, showVolume]);

  const handleToggleIndicator = (id: IndicatorId) => {
    setActiveIndicators((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleResetView = () => {
    chartRef.current?.timeScale().fitContent();
  };

  const modeLabelMap: Record<ChartMode, string> = {
    price: 'Spot OHLCV',
    'option-price': 'Option Mark / Bid / Ask',
    'implied-volatility': 'OBSERVED MARKET IV',
    'iv-rv-spread': 'IV - Derived RV Spread',
    'surface-slice': 'Observed / Interpolated Surface Slice',
  };

  return (
    <div
      ref={wrapperRef}
      data-testid="optionx-chart-wrapper"
      className={[
        'relative z-10 space-y-2',
        isFullscreen
          ? 'fixed inset-0 z-50 p-0 border-0 rounded-none overflow-hidden max-w-none bg-[var(--bg-panel)] flex flex-col shadow-2xl'
          : 'rounded border border-[var(--border)] bg-[var(--bg-panel)] p-2.5',
      ].join(' ')}
      style={
        isFullscreen
          ? { width: '100vw', height: '100vh', margin: 0 }
          : undefined
      }
    >
      <ChartDataStatus
        status={status}
        source={source}
        operatingModeLabel={operatingModeLabel}
        lastUpdated={lastUpdated}
        statusNote={statusNote}
      />

      <ChartToolbar
        mode={mode}
        interval={interval}
        activeIndicators={activeIndicators}
        showVolume={showVolume}
        isFullscreen={isFullscreen}
        onModeChange={onModeChange}
        onIntervalChange={onIntervalChange}
        onToggleIndicator={handleToggleIndicator}
        onToggleVolume={() => setShowVolume((v) => !v)}
        onResetView={handleResetView}
        onToggleFullscreen={toggleFullscreen}
      />

      <ChartLegend
        symbol={symbol}
        modeLabel={modeLabelMap[mode]}
        source={source}
        lastUpdated={lastUpdated}
        crosshair={hoverCrosshair ?? defaultLegend}
        openInterest={openInterest}
        volume24h={volume24h}
        indicatorNotes={indicatorOutputs.notes}
      />

      <ChartDrawingTools
        activeTool={activeTool}
        setActiveTool={setActiveTool}
        selectedId={selectedId}
        drawingsCount={drawingsCount}
        onDeleteSelected={() => {
          if (selectedId !== null) deleteDrawing(selectedId);
        }}
        onClearAll={clearDrawings}
        onUndo={undo}
        onRedo={redo}
        color={dcColor}
        lineWidth={dcLineWidth}
        lineStyle={dcLineStyle}
        onSetStyle={setDrawingStyle}
      />

      {chartInitError ? (
        <ChartEmptyState
          symbol={symbol}
          status="error"
          reason={chartInitError}
        />
      ) : !hasRenderableData ? (
        <ChartEmptyState
          symbol={symbol}
          status={status}
          reason={statusNote ?? 'Waiting for real public market data observations...'}
        />
      ) : null}
      <div
        ref={containerRef}
        className={[
          'relative w-full rounded border border-[var(--border-subtle)] overflow-hidden',
          chartInitError || !hasRenderableData ? 'hidden' : '',
          isFullscreen ? 'flex-1 min-h-[200px]' : 'h-[320px]',
        ].filter(Boolean).join(' ')}
        aria-label={`${symbol} interactive financial chart (${modeLabelMap[mode]})`}
      >
        {/* Transparent drawing layer positioned on top of the Lightweight Charts canvas. */}
        <ChartDrawingOverlay
          containerRef={containerRef}
          chartApi={chartApi}
          priceApi={priceApi}
          chartId={chartId}
        />
      </div>

      {/* Real Markers Strip (clickable for details without inventing live executions) */}
      {markers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono-num">
          <span className="text-[var(--text-muted)] uppercase">Event Markers:</span>
          {markers.slice(-6).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setSelectedMarker(m);
                onMarkerSelect?.(m);
              }}
              className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-1.5 py-0.5 hover:border-[var(--cyan-hyperiv)]"
              style={{ color: m.color }}
              title={m.explanation}
            >
              {m.text} ({m.source})
            </button>
          ))}
          {selectedMarker && (
            <span className="text-[var(--text-primary)] ml-1">
              → {selectedMarker.label}: {selectedMarker.explanation}
            </span>
          )}
        </div>
      )}

      {/* Required Apache-2.0 Lightweight Charts Attribution */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-muted)] pt-0.5">
        <span>
          Informational market chart only — never submits exchange orders.
        </span>
        <a
          href="https://www.tradingview.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-[var(--cyan-hyperiv)] underline"
        >
          Charting powered by TradingView Lightweight Charts™ (Apache-2.0)
        </a>
      </div>
    </div>
  );
}
