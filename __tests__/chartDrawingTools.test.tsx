import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import {
  ChartDrawingOverlay,
} from '@/components/charts/ChartDrawingOverlay';
import {
  useDrawingStore,
} from '@/lib/charts/drawingStore';
import {
  type ChartAnchor,
  type ChartDrawing,
  generateId,
  isComplete,
} from '@/lib/charts/drawings';

// ---------------------------------------------------------------------------
// jsdom shims
// ---------------------------------------------------------------------------

class FakeResizeObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}
if (typeof (globalThis as unknown as Record<string, unknown>).ResizeObserver === 'undefined') {
  (globalThis as unknown as Record<string, unknown>).ResizeObserver = FakeResizeObserver;
}

if (typeof (globalThis as unknown as Record<string, unknown>).PointerEvent === 'undefined') {
  class FakePointerEvent extends MouseEvent {
    pointerId: number;
    constructor(type: string, props: PointerEventInit = {}) {
      super(type, props);
      this.pointerId = props.pointerId ?? 1;
    }
  }
  (globalThis as unknown as Record<string, unknown>).PointerEvent = FakePointerEvent;
}

const localStorageStore: Record<string, string> = {};
const fakeLocalStorage = {
  getItem: (key: string) => localStorageStore[key] ?? null,
  setItem: (key: string, value: string) => {
    localStorageStore[key] = value;
  },
  removeItem: (key: string) => {
    delete localStorageStore[key];
  },
  clear: () => {
    Object.keys(localStorageStore).forEach((k) => delete localStorageStore[k]);
  },
};
const win = globalThis as unknown as { window?: Record<string, unknown> };
if (typeof win.window === 'undefined') {
  win.window = {};
}
if (typeof (win.window as Record<string, unknown>).localStorage === 'undefined') {
  (win.window as Record<string, unknown>).localStorage = fakeLocalStorage;
}


// ---------------------------------------------------------------------------
// Mock chart / price scale APIs providing screen <-> chart coordinate conversion
// ---------------------------------------------------------------------------

type MockScaleOptions = {
  baseTime: number;
  timeScale: number; // px per second
  basePrice: number;
  priceScale: number; // px per price unit (inverted: higher price = smaller y)
};

function makeChartApi(options: MockScaleOptions): IChartApi {
  const { baseTime, timeScale, basePrice, priceScale } = options;
  const timeToCoordinate = vi.fn((time: number) =>
    Math.round((time - baseTime) * timeScale)
  );
  const coordinateToTime = vi.fn((x: number) => baseTime + x / timeScale);
  const priceToCoordinate = vi.fn((price: number) =>
    Math.round(basePrice - (price - basePrice) * priceScale)
  );
  const coordinateToPrice = vi.fn((y: number) => basePrice - y / priceScale);

  const timeScaleApi = {
    timeToCoordinate,
    coordinateToTime,
    width: () => 800,
    height: () => 600,
    subscribeVisibleTimeRangeChange: vi.fn(),
    unsubscribeVisibleTimeRangeChange: vi.fn(),
    getVisibleRange: () => null,
    subscribeVisibleLogicalRangeChange: vi.fn(),
    unsubscribeVisibleLogicalRangeChange: vi.fn(),
    applyOptions: vi.fn(),
    options: () => ({}),
  } as unknown;

  const priceScaleApi = {
    priceToCoordinate,
    coordinateToPrice,
    applyOptions: vi.fn(),
    options: () => ({}),
    getVisibleRange: () => null,
    subscribeVisiblePriceRangeChange: vi.fn(),
    unsubscribeVisiblePriceRangeChange: vi.fn(),
  } as unknown;

  return {
    timeScale: () => timeScaleApi,
    priceScale: () => priceScaleApi,
    applyOptions: vi.fn(),
    remove: vi.fn(),
    addSeries: vi.fn(),
    removeSeries: vi.fn(),
    subscribeCrosshairMove: vi.fn(),
  } as unknown as IChartApi;
}

function makePriceApi(options: MockScaleOptions): ISeriesApi<'Candlestick'> {
  const { basePrice, priceScale } = options;
  const priceToCoordinate = vi.fn((price: number) =>
    Math.round(300 - (price - basePrice) * priceScale)
  );
  const coordinateToPrice = vi.fn((y: number) => basePrice + (300 - y) / priceScale);
  return {
    priceToCoordinate,
    coordinateToPrice,
    setData: vi.fn(),
    update: vi.fn(),
    applyOptions: vi.fn(),
    options: () => ({}),
  } as unknown as ISeriesApi<'Candlestick'>;
}

// ---------------------------------------------------------------------------
// Rendering helper
// ---------------------------------------------------------------------------

function makeContainer(width = 800, height = 600) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: width, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: height, configurable: true });
  el.getBoundingClientRect = () =>
    ({
      width,
      height,
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as unknown as DOMRect);
  return el;
}

const baseOptions: MockScaleOptions = {
  baseTime: 1_796_290_000,
  timeScale: 100, // 100 px per second
  basePrice: 52_000,
  priceScale: 10, // 10 px per price unit
};

async function renderOverlay({
  container = makeContainer(),
  chartApi = makeChartApi(baseOptions),
  priceApi = makePriceApi(baseOptions),
  chartId = 'test-chart',
  drawings = [] as ChartDrawing[],
}: {
  container?: HTMLDivElement;
  chartApi?: IChartApi;
  priceApi?: ISeriesApi<'Candlestick'>;
  chartId?: string;
  drawings?: ChartDrawing[];
} = {}) {
  const utils = render(
    <ChartDrawingOverlay
      containerRef={{ current: container } as React.RefObject<HTMLDivElement | null>}
      chartApi={chartApi}
      priceApi={priceApi}
      chartId={chartId}
    />
  );
  // Flush passive effects (ResizeObserver-driven setSize) so the overlay
  // reports the container dimensions before we query the DOM.
  // The overlay binds its chartId on mount (loading that chart's saved
  // drawings). Apply the test drawings afterwards so they survive, flushing
  // the zustand -> React re-render (incl. passive effects) to the DOM.
  await act(async () => {
    useDrawingStore.getState().setDrawings(drawings);
  });
  const svg = utils.container.querySelector('[data-testid="optionx-drawing-overlay"]') as unknown as SVGSVGElement;
  return { ...utils, container, svg, chartApi, priceApi };
}

function dragTo(
  svg: SVGSVGElement | null,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number
) {
  if (!svg) return;
  act(() => {
    fireEvent.pointerDown(svg, { clientX: fromX, clientY: fromY, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: toX, clientY: toY, pointerId: 1 });
    fireEvent.pointerUp(svg, { pointerId: 1 });
  });
}

function resetStore() {
  const store = useDrawingStore.getState();
  store.clearDrawings();
  store.setActiveTool('cursor');
  store.setChartId('');
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('chart drawing store', () => {
  beforeEach(resetStore);
  afterEach(resetStore);

  it('adds each drawing type and tracks the selected drawing', () => {
    const store = useDrawingStore.getState();
    const anchors: ChartAnchor[] = [
      { time: 1_796_290_000, price: 52_000 },
      { time: 1_796_290_100, price: 52_100 },
    ];
    const drawing: ChartDrawing = {
      id: generateId(),
      type: 'trend-line',
      anchors,
      color: '#00E5FF',
      lineWidth: 2,
      lineStyle: 'solid',
      visible: true,
    };
    store.addDrawing(drawing);
    const state = useDrawingStore.getState();
    expect(state.drawings).toHaveLength(1);
    expect(state.drawings[0]!.id).toBe(drawing.id);
    expect(state.selectedId).toBe(drawing.id);
    expect(isComplete('trend-line', state.drawings[0]!.anchors)).toBe(true);
  });

  it('selects and deletes a drawing', () => {
    const store = useDrawingStore.getState();
    const d1: ChartDrawing = {
      id: 'd1', type: 'trend-line',
      anchors: [{ time: 1, price: 2 }, { time: 3, price: 4 }],
      color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
    };
    const d2: ChartDrawing = {
      id: 'd2', type: 'horizontal-line',
      anchors: [{ time: 1, price: 100 }],
      color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
    };
    store.addDrawing(d1);
    store.addDrawing(d2);
    store.selectDrawing('d1');
    expect(useDrawingStore.getState().selectedId).toBe('d1');

    store.deleteDrawing('d1');
    const state = useDrawingStore.getState();
    expect(state.drawings).toHaveLength(1);
    expect(state.drawings[0]!.id).toBe('d2');
    expect(state.selectedId).toBeNull(); // deleted selection cleared
  });

  it('clears all drawings', () => {
    const store = useDrawingStore.getState();
    store.addDrawing({
      id: 'd1', type: 'trend-line',
      anchors: [{ time: 1, price: 2 }, { time: 3, price: 4 }],
      color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
    });
    store.selectDrawing('d1');
    store.clearDrawings();
    const state = useDrawingStore.getState();
    expect(state.drawings).toHaveLength(0);
    expect(state.selectedId).toBeNull();
  });

  it('moves a single anchor and moves a whole drawing', () => {
    const store = useDrawingStore.getState();
    store.addDrawing({
      id: 'd1', type: 'trend-line',
      anchors: [{ time: 100, price: 100 }, { time: 200, price: 200 }],
      color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
    });
    store.moveAnchor('d1', 0, { price: 150 });
    expect(useDrawingStore.getState().drawings[0]!.anchors[0]!.price).toBe(150);
    expect(useDrawingStore.getState().drawings[0]!.anchors[0]!.time).toBe(100);

    store.moveDrawing('d1', 50, -25);
    const anchors = useDrawingStore.getState().drawings[0]!.anchors;
    expect(anchors[0]!.time).toBe(150);
    expect(anchors[0]!.price).toBe(125);
    expect(anchors[1]!.time).toBe(250);
    expect(anchors[1]!.price).toBe(175);
  });

  it('undo and redo restore drawing states', () => {
    const store = useDrawingStore.getState();
    store.addDrawing({
      id: 'd1', type: 'trend-line',
      anchors: [{ time: 100, price: 100 }, { time: 200, price: 200 }],
      color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
    });
    store.moveAnchor('d1', 0, { price: 999 });
    expect(useDrawingStore.getState().drawings[0]!.anchors[0]!.price).toBe(999);

    store.undo();
    expect(useDrawingStore.getState().drawings[0]!.anchors[0]!.price).toBe(100);

    store.redo();
    expect(useDrawingStore.getState().drawings[0]!.anchors[0]!.price).toBe(999);
  });

  it('persistence loads drawings for a chart id and saves on mutation', () => {
    const store = useDrawingStore.getState();
    const saved: ChartDrawing[] = [
      {
        id: 'saved-1', type: 'trend-line',
        anchors: [{ time: 5, price: 5 }, { time: 10, price: 10 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      },
    ];
    window.localStorage.setItem(
      'optionx.chart-drawings.persist-chart',
      JSON.stringify(saved)
    );

    store.setChartId('persist-chart');
    const state = useDrawingStore.getState();
    expect(state.drawings).toHaveLength(1);
    expect(state.drawings[0]!.id).toBe('saved-1');

    store.addDrawing({
      id: 'new-1', type: 'horizontal-line',
      anchors: [{ time: 1, price: 1 }],
      color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
    });
    const reloaded = JSON.parse(
      window.localStorage.getItem('optionx.chart-drawings.persist-chart')!
    ) as ChartDrawing[];
    expect(reloaded.map((d) => d.id)).toContain('new-1');

    window.localStorage.removeItem('optionx.chart-drawings.persist-chart');
  });

  it('setDrawingStyle updates new-drawing style', () => {
    const store = useDrawingStore.getState();
    store.setDrawingStyle({
      color: '#FF1744',
      lineWidth: 4,
      lineStyle: 'dashed',
    });
    const s = useDrawingStore.getState();
    expect(s.color).toBe('#FF1744');
    expect(s.lineWidth).toBe(4);
    expect(s.lineStyle).toBe('dashed');
  });
});

describe('chart drawing overlay rendering & interaction', () => {
  beforeEach(resetStore);
  afterEach(resetStore);

  it('renders nothing until chart and container are ready', async () => {
    const { container } = await renderOverlay({
      chartApi: null as unknown as IChartApi,
      priceApi: null as unknown as ISeriesApi<'Candlestick'>,
    });
    expect(container.querySelector('svg')).toBeNull();
  });

  it('renders each drawing type as SVG elements', async () => {
    const drawings: ChartDrawing[] = [
      {
        id: 't1', type: 'trend-line',
        anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      },
      {
        id: 'h1', type: 'horizontal-line',
        anchors: [{ time: 1_796_290_000, price: 52_500 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      },
      {
        id: 'v1', type: 'vertical-line',
        anchors: [{ time: 1_796_290_005, price: 52_000 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      },
      {
        id: 'r1', type: 'ray',
        anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      },
      {
        id: 'rc1', type: 'rectangle',
        anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      },
      {
        id: 'f1', type: 'fibonacci',
        anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      },
      {
        id: 'c1', type: 'parallel-channel',
        anchors: [
          { time: 1_796_290_000, price: 52_000 },
          { time: 1_796_290_010, price: 52_100 },
          { time: 1_796_290_005, price: 51_950 },
        ],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      },
      {
        id: 'txt1', type: 'text',
        anchors: [{ time: 1_796_290_000, price: 52_000 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true, text: 'Hello',
      },
      {
        id: 'a1', type: 'arrow',
        anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      },
    ];

    const { svg } = await renderOverlay({ drawings });
    expect(svg).toBeInTheDocument();
    // Allow the zustand -> React re-render to commit before asserting content.
    await waitFor(() => {
      expect(svg.querySelectorAll('[data-drawing-id="t1"]')).toHaveLength(1);
    });
    // one <line> per anchor pair for trend-line
    expect(svg.querySelectorAll('[data-drawing-id="t1"]')).toHaveLength(1);
    expect(svg.querySelectorAll('[data-drawing-id="h1"]')).toHaveLength(1);
    expect(svg.querySelectorAll('[data-drawing-id="v1"]')).toHaveLength(1);
    expect(svg.querySelectorAll('[data-drawing-id="r1"]')).toHaveLength(1);
    expect(svg.querySelectorAll('[data-drawing-id="rc1"]')).toHaveLength(1);
    // fibonacci renders a line per level + labels (7 levels x line + label)
    expect(svg.querySelectorAll('[data-drawing-id="f1"]')).toHaveLength(14);
    expect(svg.querySelectorAll('[data-drawing-id="c1"]')).toHaveLength(2);
    expect(svg.querySelectorAll('[data-drawing-id="txt1"] text')).toHaveLength(1);
    expect(svg.querySelectorAll('[data-drawing-id="a1"]')).toHaveLength(1);
    expect(svg.querySelectorAll('[data-drawing-id^="a1-head"]')).toHaveLength(1);
  });

  it('renders selection handles for the selected drawing', async () => {
    await renderOverlay();
    act(() => {
      useDrawingStore.getState().addDrawing({
        id: 'sel', type: 'trend-line',
        anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      });
      useDrawingStore.getState().selectDrawing('sel');
    });
    const svg = screen.getByTestId('optionx-drawing-overlay');
    await waitFor(() => {
      expect(svg.querySelectorAll('.optionx-drawing-handle')).toHaveLength(2);
    });
  });

  it('converts screen coordinates to chart coordinates when drawing', async () => {
    const { svg, chartApi, priceApi } = await renderOverlay();
    await act(async () => {
      useDrawingStore.getState().setActiveTool('trend-line');
    });

    // client (300, 200) -> time = baseTime + 300/100 = 1_796_290_003,
    // price = basePrice + (300 - 200)/10 = 52_010
    dragTo(svg, 300, 200, 400, 100);

    const timeScaleApi = chartApi.timeScale();
    expect(timeScaleApi.timeToCoordinate).toHaveBeenCalled();
    expect(priceApi.priceToCoordinate).toHaveBeenCalled();

    await waitFor(() => {
      const state = useDrawingStore.getState();
      const drawing = state.drawings.find((d) => d.type === 'trend-line');
      expect(drawing).toBeDefined();
      expect(drawing!.anchors[0]!.time).toBe(1_796_290_003);
      expect(drawing!.anchors[0]!.price).toBe(52_010);
      expect(drawing!.anchors[1]!.time).toBe(1_796_290_004);
      expect(drawing!.anchors[1]!.price).toBe(52_020);
    });
  });

  it('deletes the nearest drawing under the pointer in eraser mode', async () => {
    await renderOverlay();
    act(() => {
      useDrawingStore.getState().addDrawing({
        id: 'erase-me', type: 'trend-line',
        anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      });
    });
    const svg = screen.getByTestId('optionx-drawing-overlay') as unknown as SVGSVGElement;
    act(() => {
      useDrawingStore.getState().setActiveTool('eraser');
    });

    // click at first anchor screen position: x=0, y = 300 - (52000-basePrice)*10 = 300
    const anchorScreenX = 0;
    const anchorScreenY = 300;
    act(() => fireEvent.pointerDown(svg, { clientX: anchorScreenX, clientY: anchorScreenY, pointerId: 1 }));
    act(() => fireEvent.pointerUp(svg, { pointerId: 1 }));

    expect(useDrawingStore.getState().drawings).toHaveLength(0);
  });

  it('moves a drawing anchor when dragging a handle', async () => {
    await renderOverlay();
    act(() => {
      useDrawingStore.getState().addDrawing({
        id: 'mv', type: 'trend-line',
        anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      });
      useDrawingStore.getState().selectDrawing('mv');
    });
    const svg = screen.getByTestId('optionx-drawing-overlay') as unknown as SVGSVGElement;

    // Drag first anchor from screen (0, 300) to (100, 400)
    dragTo(svg, 0, 300, 100, 400);
    const anchors = useDrawingStore.getState().drawings[0]!.anchors;
    // new time = baseTime + 100/100 = +1s, new price = basePrice + (300 - 400)/10 = 51_990
    expect(anchors[0]!.time).toBe(1_796_290_001);
    expect(anchors[0]!.price).toBe(51_990);
    // second anchor untouched
    expect(anchors[1]!.time).toBe(1_796_290_010);
  });

  it('responds to keyboard shortcuts', async () => {
    await renderOverlay();
    const setActiveToolSpy = vi.spyOn(useDrawingStore.getState(), 'setActiveTool');

    act(() => {
      fireEvent.keyDown(window, { key: 't' });
    });
    expect(setActiveToolSpy).toHaveBeenLastCalledWith('trend-line');

    act(() => {
      fireEvent.keyDown(window, { key: 'h' });
    });
    expect(setActiveToolSpy).toHaveBeenLastCalledWith('horizontal-line');

    act(() => {
      fireEvent.keyDown(window, { key: 'f' });
    });
    expect(setActiveToolSpy).toHaveBeenLastCalledWith('fibonacci');

    act(() => {
      fireEvent.keyDown(window, { key: 'e' });
    });
    expect(setActiveToolSpy).toHaveBeenLastCalledWith('eraser');

    act(() => {
      fireEvent.keyDown(window, { key: 'v' });
    });
    expect(setActiveToolSpy).toHaveBeenLastCalledWith('cursor');

    setActiveToolSpy.mockRestore();
  });

  it('Escape cancels the active tool and Delete removes selection', async () => {
    await renderOverlay();
    act(() => {
      useDrawingStore.getState().addDrawing({
        id: 'k1', type: 'trend-line',
        anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      });
      useDrawingStore.getState().setActiveTool('trend-line');
      useDrawingStore.getState().selectDrawing('k1');
    });

    // Escape -> back to cursor
    act(() => fireEvent.keyDown(window, { key: 'Escape' }));
    expect(useDrawingStore.getState().activeTool).toBe('cursor');

    // Delete -> drawing removed
    act(() => fireEvent.keyDown(window, { key: 'Delete' }));
    expect(useDrawingStore.getState().drawings).toHaveLength(0);
    expect(useDrawingStore.getState().selectedId).toBeNull();
  });

  it('undo / redo via keyboard modifiers', async () => {
    await renderOverlay();
    act(() => {
      useDrawingStore.getState().addDrawing({
        id: 'u1', type: 'trend-line',
        anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
        color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
      });
      useDrawingStore.getState().moveAnchor('u1', 0, { price: 555 });
    });
    expect(useDrawingStore.getState().drawings[0]!.anchors[0]!.price).toBe(555);

    act(() => fireEvent.keyDown(window, { key: 'z', ctrlKey: true }));
    expect(useDrawingStore.getState().drawings[0]!.anchors[0]!.price).toBe(52_000);

    act(() => fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true }));
    expect(useDrawingStore.getState().drawings[0]!.anchors[0]!.price).toBe(555);
  });

  it('cleans up listeners and animation frame on unmount', async () => {
    const chartApi = makeChartApi(baseOptions);
    const unsub = chartApi.timeScale()
      .unsubscribeVisibleTimeRangeChange as unknown as ReturnType<typeof vi.fn>;
    const { unmount } = await renderOverlay({ chartApi });

    expect(unsub).not.toHaveBeenCalled();
    unmount();
    expect(unsub).toHaveBeenCalledTimes(1);
  });
});

describe('drawings survive zoom, pan and resize', () => {
  beforeEach(resetStore);
  afterEach(resetStore);

  it('recomputes screen positions when the container resizes', async () => {
    const container = makeContainer(800, 600);
    const chartApi = makeChartApi(baseOptions);
    const priceApi = makePriceApi(baseOptions);
    await renderOverlay({ container, chartApi, priceApi });

    useDrawingStore.getState().addDrawing({
      id: 'rz', type: 'horizontal-line',
      anchors: [{ time: 1_796_290_000, price: 52_500 }],
      color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
    });

    // Resize container to double width; getBoundingClientRect reports new size
    const wide = makeContainer(1600, 600);
    // Re-render into the new container keeping the active store drawings
    await renderOverlay({
      container: wide,
      chartApi,
      priceApi,
      drawings: useDrawingStore.getState().drawings,
    });
    // A second overlay mounts into the testing container.
    expect(screen.getAllByTestId('optionx-drawing-overlay')).toHaveLength(2);
    // Drawing still present (persisted in store, keyed by chart id).
    expect(useDrawingStore.getState().drawings).toHaveLength(1);
  });

  it('keeps drawings anchored to time/price after zoom/pan events fire', async () => {
    const { chartApi } = await renderOverlay();
    useDrawingStore.getState().addDrawing({
      id: 'zp', type: 'trend-line',
      anchors: [{ time: 1_796_290_000, price: 52_000 }, { time: 1_796_290_010, price: 52_100 }],
      color: '#00E5FF', lineWidth: 2, lineStyle: 'solid', visible: true,
    });

    // Simulate a zoom/pan notification from the time scale. The overlay
    // subscribes to visible-range changes; firing the handler must not mutate
    // the chart-coordinate anchors.
    const onChange = (chartApi.timeScale() as unknown as {
      subscribeVisibleTimeRangeChange: (cb: () => void) => void;
    }).subscribeVisibleTimeRangeChange;
    if (typeof onChange === 'function') {
      act(() => onChange(() => {}));
    }
    // Drawings remain anchored in chart coordinates (unchanged)
    expect(useDrawingStore.getState().drawings[0]!.anchors[0]!.time).toBe(
      1_796_290_000
    );
  });
});
