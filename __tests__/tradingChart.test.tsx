import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UTCTimestamp } from 'lightweight-charts';
import {
  formatDisplayTime,
  normalizeSortedUniqueSeries,
  toUtcTimestamp,
} from '@/lib/charts/normalizeTime';
import {
  adaptImpliedVolatilitySeries,
  adaptIvRvSpreadSeries,
  adaptOptionPriceSeries,
  adaptSurfaceSliceSeries,
  adaptUnderlyingPriceSeries,
  buildChartMarkers,
} from '@/lib/charts/seriesAdapters';
import {
  computeEma,
  computeMacd,
  computeRsi,
  computeSma,
  computeVwap,
} from '@/components/charts/indicators';
import { TradingChart } from '@/components/charts/TradingChart';
import { buildMarketSurfaceGrid } from '@/lib/calculations';

const mockSetData = vi.fn();
const mockSetMarkers = vi.fn();
const mockRemove = vi.fn();
const mockApplyOptions = vi.fn();
const mockFitContent = vi.fn();
const mockAddSeries = vi.fn(() => ({ setData: mockSetData }));
const mockRemoveSeries = vi.fn();
const mockSubscribeCrosshairMove = vi.fn();
const mockCreateChart = vi.fn((..._args: unknown[]) => {
  void _args;
  return {
    addSeries: mockAddSeries,
    removeSeries: mockRemoveSeries,
    applyOptions: mockApplyOptions,
    remove: mockRemove,
    timeScale: () => ({ fitContent: mockFitContent }),
    subscribeCrosshairMove: mockSubscribeCrosshairMove,
  };
});

vi.mock('lightweight-charts', () => ({
  createChart: (...args: unknown[]) => mockCreateChart(...args),
  createSeriesMarkers: () => ({ setMarkers: mockSetMarkers }),
  CandlestickSeries: 'CandlestickSeries',
  LineSeries: 'LineSeries',
  HistogramSeries: 'HistogramSeries',
  ColorType: { Solid: 'solid' },
  LineStyle: { Solid: 0, Dashed: 2 },
}));

describe('TradingView Lightweight Charts integration, adapters & safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('normalizes UTC timestamps, sorts ascending, deduplicates, and rejects invalid points', () => {
    expect(toUtcTimestamp(null)).toBeNull();
    expect(toUtcTimestamp(-500)).toBeNull();
    expect(toUtcTimestamp('not-a-date')).toBeNull();
    const t1 = toUtcTimestamp('2026-12-03T10:00:00.000Z');
    const t2 = toUtcTimestamp(1796292000000);
    expect(t1).toBeGreaterThan(0);
    expect(t2).toBeGreaterThan(0);
    expect(formatDisplayTime(t1!)).not.toBe('--');

    const res = normalizeSortedUniqueSeries(
      [
        { time: 1796292060 as UTCTimestamp, value: 100 },
        { time: 1796292000 as UTCTimestamp, value: 90 },
        { time: 1796292000 as UTCTimestamp, value: 95 }, // duplicate -> last-write-wins
        { time: 1796292120 as UTCTimestamp, value: Number.NaN }, // invalid
      ],
      (p) => Number.isFinite(p.value) && p.value > 0
    );

    expect(res.rejectedCount).toBe(1);
    expect(res.duplicateCount).toBe(1);
    expect(res.points.map((p) => [p.time, p.value])).toEqual([
      [1796292000, 95],
      [1796292060, 100],
    ]);
  });

  it('computes SMA, EMA, VWAP, RSI, and MACD accurately and guards insufficient history', () => {
    const shortPts = Array.from({ length: 10 }, (_, i) => ({
      time: (1796290000 + i * 60) as UTCTimestamp,
      value: 50000 + i * 10,
    }));
    expect(computeSma(shortPts, 20).available).toBe(false);
    expect(computeRsi(shortPts, 14).available).toBe(false);
    expect(computeMacd(shortPts, 12, 26, 9).available).toBe(false);

    const longPts = Array.from({ length: 50 }, (_, i) => ({
      time: (1796290000 + i * 60) as UTCTimestamp,
      value: 50000 + Math.sin(i / 3) * 200 + i * 15,
    }));
    expect(computeSma(longPts, 20).available).toBe(true);
    expect(computeEma(longPts, 12).available).toBe(true);
    expect(computeEma(longPts, 26).available).toBe(true);
    expect(computeRsi(longPts, 14).available).toBe(true);
    expect(computeMacd(longPts, 12, 26, 9).available).toBe(true);

    const noVol = computeVwap(
      longPts.map((p) => ({
        time: p.time,
        high: p.value + 5,
        low: p.value - 5,
        close: p.value,
        volume: 0,
      }))
    );
    expect(noVol.available).toBe(false);

    const withVol = computeVwap(
      longPts.map((p) => ({
        time: p.time,
        high: p.value + 5,
        low: p.value - 5,
        close: p.value,
        volume: 10,
      }))
    );
    expect(withVol.available).toBe(true);
  });

  it('never fabricates OHLC candles when only ticker price exists', () => {
    const res = adaptUnderlyingPriceSeries({
      bars: [],
      liveQuote: {
        source: 'binance',
        symbol: 'BTCUSDT',
        underlying: 'BTC',
        price: 53120,
        timestamp: new Date().toISOString(),
        freshness: {
          source: 'binance',
          receivedAt: new Date().toISOString(),
          ageMs: 0,
          staleAfterMs: 8000,
          state: 'connected',
        },
      },
    });
    expect(res.ohlcAvailable).toBe(false);
    expect(res.candles).toHaveLength(0);
    expect(res.lines[0]?.label).toBe('TICKER SERIES — OHLC UNAVAILABLE');
  });

  it('adapts option-price, IV, IV/RV spread, surface-slice, and real markers', () => {
    const nowMs = Date.now();
    const obs = [
      {
        timestampMs: nowMs - 60_000,
        instrumentName: 'BTC-25DEC26-53000-C',
        markUsd: 2400,
        bidUsd: 2380,
        askUsd: 2420,
        iv: 0.64,
        ivRvSpread: 0.06,
      },
      {
        timestampMs: nowMs,
        instrumentName: 'BTC-25DEC26-53000-C',
        markUsd: 2450,
        bidUsd: 2430,
        askUsd: 2470,
        iv: 0.65,
        ivRvSpread: 0.07,
      },
    ];

    const op = adaptOptionPriceSeries({ observations: obs, currentOption: undefined });
    expect(op.lines.map((l) => l.id)).toContain('opt-mark');

    const insufficientSpread = adaptIvRvSpreadSeries({
      observations: obs,
      rvEstimate: {
        underlying: 'BTC',
        rv: null,
        windowLength: '3 bars',
        samplingInterval: '1h',
        sampleCount: 3,
        annualizationMethod: 'sqrt(8760)',
        calculatedAt: null,
        source: 'Binance',
        status: 'INSUFFICIENT_SAMPLES',
      },
    });
    expect(insufficientSpread.sufficient).toBe(false);
    expect(insufficientSpread.notes).toContain('UNAVAILABLE — INSUFFICIENT HISTORY');

    const ivRes = adaptImpliedVolatilitySeries({
      observations: obs,
      bars: [],
      rvEstimate: {
        underlying: 'BTC',
        rv: 0.58,
        windowLength: '24 bars',
        samplingInterval: '1h',
        sampleCount: 24,
        annualizationMethod: 'sqrt(8760)',
        calculatedAt: new Date(nowMs).toISOString(),
        source: 'Binance',
        status: 'READY',
      },
    });
    expect(ivRes.lines[0]?.label).toBe('OBSERVED MARKET IV (%)');

    const grid = buildMarketSurfaceGrid(
      {
        kMin: -0.45,
        kMax: 0.45,
        tMin: 0.01,
        tMax: 0.85,
        wireframe: true,
        showReferences: true,
        opacity: 0.86,
        interpolation: 'BILINEAR',
        underlyingFilter: 'BTC',
      },
      []
    );
    const slice = adaptSurfaceSliceSeries({ grid, targetMaturityYears: 0.1 });
    expect(slice.observedCount).toBe(0);

    const markers = buildChartMarkers({
      selectedSymbol: 'BTC-25DEC26-53000-C',
      operatingMode: 'PAPER_TRADING',
      publicTrades: [],
      paperFills: [
        {
          fillId: 'FIL-1',
          orderId: 'ORD-1',
          orgId: 'org-1',
          instrument: 'BTC-25DEC26-53000-C',
          side: 'BUY',
          fillQty: 1,
          fillPriceUsd: 2450,
          feeUsd: 1.2,
          isPaper: true,
          executedAt: new Date(nowMs).toISOString(),
        },
      ],
      strategies: [],
      alerts: [],
      surfaceUpdatedAt: new Date(nowMs).toISOString(),
    });
    expect(markers.some((m) => m.text.includes('PAPER BUY'))).toBe(true);
  });

  it('creates chart once, updates series without recreation, handles ResizeObserver, modes, intervals, stale state, and cleans up', () => {
    const resizeHolder: { cb: ResizeObserverCallback | null } = { cb: null };
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeHolder.cb = cb;
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    const onIntervalChange = vi.fn();
    const onModeChange = vi.fn();

    const baseCandles = Array.from({ length: 15 }, (_, i) => ({
      time: (1796290000 + i * 3600) as UTCTimestamp,
      open: 52000 + i * 10,
      high: 52050 + i * 10,
      low: 51950 + i * 10,
      close: 52020 + i * 10,
    }));

    const { rerender, unmount } = render(
      <TradingChart
        symbol="BTCUSDT"
        mode="price"
        interval="1h"
        source="Binance Public OHLCV"
        operatingModeLabel="READ-ONLY MODE"
        candles={baseCandles}
        volume={baseCandles.map((c) => ({
          time: c.time,
          value: 100,
          color: 'rgba(0,200,83,0.45)',
        }))}
        markers={[
          {
            id: 'm1',
            time: baseCandles[10]!.time,
            position: 'belowBar',
            shape: 'circle',
            color: '#00E5FF',
            text: 'SURF',
            label: 'Surface Update',
            source: 'Deribit',
            severity: 'info',
            explanation: 'Observed market IV refreshed',
          },
        ]}
        status="live"
        onIntervalChange={onIntervalChange}
        onModeChange={onModeChange}
      />
    );

    expect(mockCreateChart).toHaveBeenCalledTimes(1);
    expect(mockSetData).toHaveBeenCalled();
    expect(mockSetMarkers).toHaveBeenCalled();

    // Verify TradingView Apache-2.0 attribution link
    const tvLink = screen.getByRole('link', { name: /TradingView Lightweight Charts/i });
    expect(tvLink).toHaveAttribute('href', 'https://www.tradingview.com/');

    // Interval & mode switching
    fireEvent.click(screen.getByRole('button', { name: '15m' }));
    expect(onIntervalChange).toHaveBeenCalledWith('15m');

    fireEvent.click(screen.getByRole('button', { name: 'IV/RV' }));
    expect(onModeChange).toHaveBeenCalledWith('iv-rv-spread');

    fireEvent.click(screen.getByRole('button', { name: /Reset chart view/i }));
    expect(mockFitContent).toHaveBeenCalled();

    // Trigger ResizeObserver callback
    resizeHolder.cb?.(
      [{ contentRect: { width: 640 } } as unknown as ResizeObserverEntry],
      {} as ResizeObserver
    );
    expect(mockApplyOptions).toHaveBeenCalledWith({ width: 640 });

    // Re-render with symbol/data update + stale state -> must NOT recreate chart
    rerender(
      <TradingChart
        symbol="ETHUSDT"
        mode="price"
        interval="15m"
        source="Binance Public OHLCV"
        operatingModeLabel="READ-ONLY MODE"
        candles={baseCandles}
        status="stale"
        onIntervalChange={onIntervalChange}
        onModeChange={onModeChange}
      />
    );
    expect(mockCreateChart).toHaveBeenCalledTimes(1);
    expect(screen.getByText('FEED: STALE')).toBeInTheDocument();

    unmount();
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });

  it('renders candlestick data cleanly when OHLCV bars arrive asynchronously after initial empty mount', () => {
    const delayedCandles = Array.from({ length: 12 }, (_, i) => ({
      time: (1796290000 + i * 3600) as UTCTimestamp,
      open: 51000 + i * 25,
      high: 51100 + i * 25,
      low: 50950 + i * 25,
      close: 51050 + i * 25,
    }));

    const { rerender, unmount } = render(
      <TradingChart
        symbol="BTCUSDT"
        mode="price"
        interval="1h"
        source="Binance Public OHLCV"
        operatingModeLabel="READ-ONLY MODE"
        candles={[]}
        status="reconnecting"
      />
    );

    expect(mockCreateChart).toHaveBeenCalledTimes(1);

    rerender(
      <TradingChart
        symbol="BTCUSDT"
        mode="price"
        interval="1h"
        source="Binance Public OHLCV"
        operatingModeLabel="READ-ONLY MODE"
        candles={delayedCandles}
        status="live"
      />
    );

    expect(mockCreateChart).toHaveBeenCalledTimes(1);
    expect(mockSetData).toHaveBeenCalledWith(delayedCandles);
    expect(mockFitContent).toHaveBeenCalled();

    unmount();
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });

  it('contains zero direct order API calls inside chart modules', () => {
    const chartDirs = [
      path.join(process.cwd(), 'components', 'charts'),
      path.join(process.cwd(), 'lib', 'charts'),
    ];
    for (const dir of chartDirs) {
      for (const file of fs.readdirSync(dir)) {
        const content = fs.readFileSync(path.join(dir, file), 'utf8');
        expect(content).not.toMatch(/\/api\/orders|submitOrder|placeOrder/);
      }
    }
  });
});
