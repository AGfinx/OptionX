import type { UTCTimestamp } from 'lightweight-charts';
import {
  normalizeSortedUniqueSeries,
  toUtcTimestamp,
} from '@/lib/charts/normalizeTime';
import type {
  AlertItem,
  LiveOptionQuote,
  LiveUnderlyingQuote,
  OptionObservationPoint,
  PublicTradeRecord,
  RealizedVolEstimate,
  SurfaceGridData,
  UnderlyingBar,
} from '@/lib/schemas/cockpit';
import type { FillRecord, OperatingMode, StrategyRecord } from '@/server/types/domain';

export type CandlestickPoint = {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type VolumePoint = {
  time: UTCTimestamp;
  value: number;
  color: string;
};

export type LinePoint = {
  time: UTCTimestamp;
  value: number;
};

export type LineSeriesInput = {
  id: string;
  label: string;
  color: string;
  lineWidth?: 1 | 2 | 3 | 4;
  dashed?: boolean;
  data: LinePoint[];
};

export type ChartMarker = {
  id: string;
  time: UTCTimestamp;
  position: 'aboveBar' | 'belowBar' | 'inBar';
  shape: 'circle' | 'square' | 'arrowUp' | 'arrowDown';
  color: string;
  text: string;
  label: string;
  source: string;
  severity: 'info' | 'warning' | 'critical' | 'positive' | 'negative';
  explanation: string;
};

const MAX_VISIBLE_MARKERS = 60;

export function adaptUnderlyingPriceSeries(params: {
  bars: UnderlyingBar[];
  liveQuote: LiveUnderlyingQuote | null;
}): {
  candles: CandlestickPoint[];
  volume: VolumePoint[];
  lines: LineSeriesInput[];
  ohlcAvailable: boolean;
  statusNote: string;
} {
  const rawCandles: CandlestickPoint[] = [];
  const rawVol: VolumePoint[] = [];

  for (const bar of params.bars) {
    const time = toUtcTimestamp(bar.openTimeMs);
    if (!time) continue;
    rawCandles.push({
      time,
      open: bar.openPrice,
      high: bar.highPrice,
      low: bar.lowPrice,
      close: bar.closePrice,
    });
    rawVol.push({
      time,
      value: bar.volume,
      color:
        bar.closePrice >= bar.openPrice
          ? 'rgba(0, 200, 83, 0.45)'
          : 'rgba(255, 23, 68, 0.45)',
    });
  }

  const normCandles = normalizeSortedUniqueSeries(
    rawCandles,
    (c) =>
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.open > 0 &&
      c.high >= c.low
  );

  const normVol = normalizeSortedUniqueSeries(
    rawVol,
    (v) => Number.isFinite(v.value) && v.value >= 0
  );

  if (normCandles.points.length > 0) {
    const lines: LineSeriesInput[] = [];
    // Optional bid/ask reference level lines across the latest bars when live bookTicker exists
    if (
      params.liveQuote?.bid !== undefined &&
      params.liveQuote?.ask !== undefined &&
      normCandles.points.length >= 2
    ) {
      const startT = normCandles.points[Math.max(0, normCandles.points.length - 12)]!.time;
      const endT = normCandles.points[normCandles.points.length - 1]!.time;
      if (endT > startT) {
        lines.push({
          id: 'ref-bid',
          label: 'Live Bid',
          color: 'rgba(0, 200, 83, 0.75)',
          lineWidth: 1,
          dashed: true,
          data: [
            { time: startT, value: params.liveQuote.bid },
            { time: endT, value: params.liveQuote.bid },
          ],
        });
        lines.push({
          id: 'ref-ask',
          label: 'Live Ask',
          color: 'rgba(255, 23, 68, 0.75)',
          lineWidth: 1,
          dashed: true,
          data: [
            { time: startT, value: params.liveQuote.ask },
            { time: endT, value: params.liveQuote.ask },
          ],
        });
      }
    }

    return {
      candles: normCandles.points,
      volume: normVol.points,
      lines,
      ohlcAvailable: true,
      statusNote: `Real OHLCV (${normCandles.points.length} bars · ${normCandles.duplicateCount} deduped · ${normCandles.rejectedCount} rejected)`,
    };
  }

  // Fallback when only live ticker exists: NEVER manufacture OHLC candles
  const tickerTime = toUtcTimestamp(params.liveQuote?.timestamp);
  if (tickerTime && params.liveQuote?.price !== undefined && params.liveQuote.price > 0) {
    return {
      candles: [],
      volume: [],
      lines: [
        {
          id: 'ticker-only',
          label: 'TICKER SERIES — OHLC UNAVAILABLE',
          color: '#00E5FF',
          lineWidth: 2,
          data: [{ time: tickerTime, value: params.liveQuote.price }],
        },
      ],
      ohlcAvailable: false,
      statusNote: 'TICKER SERIES — OHLC UNAVAILABLE (historical klines not yet loaded)',
    };
  }

  return {
    candles: [],
    volume: [],
    lines: [],
    ohlcAvailable: false,
    statusNote: 'UNAVAILABLE — Waiting for Binance OHLCV klines',
  };
}

export function adaptOptionPriceSeries(params: {
  observations: OptionObservationPoint[];
  currentOption: LiveOptionQuote | undefined;
}): {
  lines: LineSeriesInput[];
  missingNotes: string[];
} {
  const missingNotes: string[] = [];
  const markPts: LinePoint[] = [];
  const bidPts: LinePoint[] = [];
  const askPts: LinePoint[] = [];
  const spreadPts: LinePoint[] = [];

  for (const obs of params.observations) {
    const time = toUtcTimestamp(obs.timestampMs);
    if (!time) continue;
    if (obs.markUsd !== undefined && obs.markUsd > 0) {
      markPts.push({ time, value: Number(obs.markUsd.toFixed(2)) });
    }
    if (obs.bidUsd !== undefined && obs.bidUsd > 0) {
      bidPts.push({ time, value: Number(obs.bidUsd.toFixed(2)) });
    }
    if (obs.askUsd !== undefined && obs.askUsd > 0) {
      askPts.push({ time, value: Number(obs.askUsd.toFixed(2)) });
    }
    if (
      obs.bidUsd !== undefined &&
      obs.askUsd !== undefined &&
      obs.askUsd >= obs.bidUsd
    ) {
      spreadPts.push({ time, value: Number((obs.askUsd - obs.bidUsd).toFixed(2)) });
    }
  }

  const normMark = normalizeSortedUniqueSeries(markPts, (p) => Number.isFinite(p.value) && p.value > 0);
  const normBid = normalizeSortedUniqueSeries(bidPts, (p) => Number.isFinite(p.value) && p.value > 0);
  const normAsk = normalizeSortedUniqueSeries(askPts, (p) => Number.isFinite(p.value) && p.value > 0);
  const normSpread = normalizeSortedUniqueSeries(spreadPts, (p) => Number.isFinite(p.value) && p.value >= 0);

  const lines: LineSeriesInput[] = [];
  if (normMark.points.length > 0) {
    lines.push({
      id: 'opt-mark',
      label: 'Mark Price ($)',
      color: '#00E5FF',
      lineWidth: 2,
      data: normMark.points,
    });
  } else {
    missingNotes.push('Mark price unavailable from Deribit for this contract');
  }

  if (normBid.points.length > 0) {
    lines.push({
      id: 'opt-bid',
      label: 'Bid ($)',
      color: '#00C853',
      lineWidth: 1,
      data: normBid.points,
    });
  } else {
    missingNotes.push('No active Deribit bid quote observed');
  }

  if (normAsk.points.length > 0) {
    lines.push({
      id: 'opt-ask',
      label: 'Ask ($)',
      color: '#FF1744',
      lineWidth: 1,
      data: normAsk.points,
    });
  } else {
    missingNotes.push('No active Deribit ask quote observed');
  }

  if (normSpread.points.length > 0) {
    lines.push({
      id: 'opt-spread',
      label: 'Spread ($)',
      color: '#FFB300',
      lineWidth: 1,
      dashed: true,
      data: normSpread.points,
    });
  }

  if (params.currentOption?.impliedVolatility === undefined) {
    missingNotes.push('Mark IV not supplied on current quote');
  }

  return { lines, missingNotes };
}

export function adaptImpliedVolatilitySeries(params: {
  observations: OptionObservationPoint[];
  bars: UnderlyingBar[];
  rvEstimate: RealizedVolEstimate;
}): {
  lines: LineSeriesInput[];
  notes: string;
} {
  const ivPts: LinePoint[] = [];
  const spreadPts: LinePoint[] = [];

  for (const obs of params.observations) {
    const time = toUtcTimestamp(obs.timestampMs);
    if (!time) continue;
    if (obs.iv !== undefined && obs.iv > 0) {
      ivPts.push({ time, value: Number((obs.iv * 100).toFixed(2)) });
    }
    if (obs.ivRvSpread !== undefined && obs.ivRvSpread !== null) {
      spreadPts.push({ time, value: Number((obs.ivRvSpread * 100).toFixed(2)) });
    }
  }

  const rvPts: LinePoint[] = [];
  for (const bar of params.bars) {
    const time = toUtcTimestamp(bar.openTimeMs);
    if (!time || bar.rollingRv === null) continue;
    rvPts.push({ time, value: Number((bar.rollingRv * 100).toFixed(2)) });
  }

  const normIv = normalizeSortedUniqueSeries(ivPts, (p) => Number.isFinite(p.value) && p.value > 0);
  const normRv = normalizeSortedUniqueSeries(rvPts, (p) => Number.isFinite(p.value) && p.value > 0);
  const normSpread = normalizeSortedUniqueSeries(spreadPts, (p) => Number.isFinite(p.value));

  const lines: LineSeriesInput[] = [];
  if (normIv.points.length > 0) {
    lines.push({
      id: 'observed-iv',
      label: 'OBSERVED MARKET IV (%)',
      color: '#00E5FF',
      lineWidth: 2,
      data: normIv.points,
    });
  }
  if (normRv.points.length > 0) {
    lines.push({
      id: 'derived-rv',
      label: 'Derived RV (%)',
      color: '#FFB300',
      lineWidth: 2,
      dashed: true,
      data: normRv.points,
    });
  }
  if (normSpread.points.length > 0) {
    lines.push({
      id: 'iv-rv-spread',
      label: 'IV/RV Spread (vol pts)',
      color: '#00C853',
      lineWidth: 1,
      data: normSpread.points,
    });
  }

  const notes =
    params.rvEstimate.status === 'READY'
      ? `OBSERVED MARKET IV · RV from ${params.rvEstimate.source} (${params.rvEstimate.sampleCount} samples, ${params.rvEstimate.annualizationMethod})`
      : 'OBSERVED MARKET IV · Derived RV unavailable (insufficient real samples)';

  return { lines, notes };
}

export function adaptIvRvSpreadSeries(params: {
  observations: OptionObservationPoint[];
  rvEstimate: RealizedVolEstimate;
}): {
  lines: LineSeriesInput[];
  sufficient: boolean;
  notes: string;
} {
  if (params.rvEstimate.status !== 'READY') {
    return {
      lines: [],
      sufficient: false,
      notes: 'UNAVAILABLE — INSUFFICIENT HISTORY (requires >= 8 real underlying return samples)',
    };
  }

  const spreadPts: LinePoint[] = [];
  for (const obs of params.observations) {
    const time = toUtcTimestamp(obs.timestampMs);
    if (!time) continue;
    if (obs.iv !== undefined && params.rvEstimate.rv !== null) {
      const spread = (obs.iv - params.rvEstimate.rv) * 100;
      spreadPts.push({ time, value: Number(spread.toFixed(2)) });
    }
  }

  const norm = normalizeSortedUniqueSeries(spreadPts, (p) => Number.isFinite(p.value));
  if (norm.points.length === 0) {
    return {
      lines: [],
      sufficient: false,
      notes: 'UNAVAILABLE — INSUFFICIENT HISTORY (waiting for observed Deribit IV samples)',
    };
  }

  return {
    lines: [
      {
        id: 'iv-rv-only',
        label: 'IV/RV Spread (vol pts)',
        color: '#00E5FF',
        lineWidth: 2,
        data: norm.points,
      },
    ],
    sufficient: true,
    notes: `Window: ${params.rvEstimate.windowLength} | Interval: ${params.rvEstimate.samplingInterval} | Samples: ${params.rvEstimate.sampleCount} | ${params.rvEstimate.annualizationMethod}`,
  };
}

/**
 * Adapt maturity slice across k = log(K/F) from real SurfaceGridData,
 * explicitly separating OBSERVED, INTERPOLATED, and EXTRAPOLATED grid points.
 * Uses synthetic sequential index timestamps for strike/moneyness axis compatibility only when charting slice.
 */
export function adaptSurfaceSliceSeries(params: {
  grid: SurfaceGridData;
  targetMaturityYears: number;
}): {
  lines: LineSeriesInput[];
  observedCount: number;
  interpolatedCount: number;
  extrapolatedCount: number;
  missingCount: number;
} {
  const { grid, targetMaturityYears } = params;
  if (grid.observedPoints.length === 0 || grid.ny === 0 || grid.nx === 0) {
    return {
      lines: [],
      observedCount: 0,
      interpolatedCount: 0,
      extrapolatedCount: 0,
      missingCount: grid.nx,
    };
  }

  // Pick closest maturity row j in grid
  let bestJ = 0;
  let bestDist = Infinity;
  for (let j = 0; j < grid.ny; j++) {
    const d = Math.abs((grid.tAxis[j] ?? 0) - targetMaturityYears);
    if (d < bestDist) {
      bestDist = d;
      bestJ = j;
    }
  }

  // Anchor points on deterministic 1-hour step UTC timestamps representing ordered moneyness slices
  const baseUtc = 1_764_720_000;
  const obsPts: LinePoint[] = [];
  const interpPts: LinePoint[] = [];
  const extrapPts: LinePoint[] = [];
  let observedCount = 0;
  let interpolatedCount = 0;
  let extrapolatedCount = 0;
  let missingCount = 0;

  for (let i = 0; i < grid.nx; i++) {
    const idx = bestJ * grid.nx + i;
    const sigma = grid.sigmaFlat[idx];
    const cls = grid.classFlat[idx] ?? 0;
    const pseudoTime = (baseUtc + i * 3600) as UTCTimestamp;

    if (cls === 0 || sigma === undefined || !Number.isFinite(sigma)) {
      missingCount += 1;
      continue;
    }
    const pct = Number((sigma * 100).toFixed(2));
    if (cls === 1) {
      observedCount += 1;
      obsPts.push({ time: pseudoTime, value: pct });
    } else if (cls === 2) {
      interpolatedCount += 1;
      interpPts.push({ time: pseudoTime, value: pct });
    } else {
      extrapolatedCount += 1;
      extrapPts.push({ time: pseudoTime, value: pct });
    }
  }

  const lines: LineSeriesInput[] = [];
  if (obsPts.length > 0) {
    lines.push({
      id: 'slice-observed',
      label: `Observed IV (${observedCount})`,
      color: '#00E5FF',
      lineWidth: 2,
      data: obsPts,
    });
  }
  if (interpPts.length > 0) {
    lines.push({
      id: 'slice-interpolated',
      label: `Interpolated IV (${interpolatedCount})`,
      color: '#00C853',
      lineWidth: 2,
      dashed: true,
      data: interpPts,
    });
  }
  if (extrapPts.length > 0) {
    lines.push({
      id: 'slice-extrapolated',
      label: `Extrapolated IV (${extrapolatedCount})`,
      color: '#FFB300',
      lineWidth: 1,
      dashed: true,
      data: extrapPts,
    });
  }

  return {
    lines,
    observedCount,
    interpolatedCount,
    extrapolatedCount,
    missingCount,
  };
}

export function buildChartMarkers(params: {
  selectedSymbol: string;
  operatingMode: OperatingMode;
  publicTrades: PublicTradeRecord[];
  paperFills: FillRecord[];
  strategies: StrategyRecord[];
  alerts: AlertItem[];
  surfaceUpdatedAt: string | null;
  seriesTimeRange?: { min: number; max: number };
}): ChartMarker[] {
  const markers: ChartMarker[] = [];

  const inRange = (t: UTCTimestamp) => {
    if (!params.seriesTimeRange) return true;
    return t >= params.seriesTimeRange.min && t <= params.seriesTimeRange.max;
  };

  // 1. Real paper-trade fills (only in PAPER_TRADING mode)
  if (params.operatingMode === 'PAPER_TRADING') {
    for (const fill of params.paperFills) {
      if (fill.instrument !== params.selectedSymbol) continue;
      const t = toUtcTimestamp(fill.executedAt);
      if (!t || !inRange(t)) continue;
      markers.push({
        id: `fill-${fill.fillId}`,
        time: t,
        position: fill.side === 'BUY' ? 'belowBar' : 'aboveBar',
        shape: fill.side === 'BUY' ? 'arrowUp' : 'arrowDown',
        color: fill.side === 'BUY' ? '#00C853' : '#FF1744',
        text: `PAPER ${fill.side} ${fill.fillQty}`,
        label: `Paper ${fill.side}`,
        source: 'Paper OMS',
        severity: fill.side === 'BUY' ? 'positive' : 'negative',
        explanation: `Paper fill ${fill.fillQty} @ $${fill.fillPriceUsd}`,
      });
    }
  }

  // 2. Real public trades on selected instrument
  for (const tr of params.publicTrades.slice(0, 20)) {
    if (tr.instrumentName !== params.selectedSymbol) continue;
    const t = toUtcTimestamp(tr.timestamp);
    if (!t || !inRange(t)) continue;
    markers.push({
      id: `pub-${tr.id}`,
      time: t,
      position: tr.direction === 'buy' ? 'belowBar' : 'aboveBar',
      shape: 'circle',
      color: tr.direction === 'buy' ? '#00E5FF' : '#FFB300',
      text: `${tr.direction.toUpperCase()} ${tr.amount}`,
      label: `Public ${tr.direction.toUpperCase()}`,
      source: tr.source.toUpperCase(),
      severity: 'info',
      explanation: `Public ${tr.source} trade ${tr.amount} @ ${tr.price}`,
    });
  }

  // 3. Server-confirmed strategy signals (only if latestSignal is explicitly populated)
  for (const strat of params.strategies) {
    if (!strat.latestSignal) continue;
    const t = toUtcTimestamp(strat.latestSignal.outputTimestamp);
    if (!t || !inRange(t)) continue;
    markers.push({
      id: `sig-${strat.latestSignal.signalId}`,
      time: t,
      position: 'aboveBar',
      shape: 'square',
      color: '#00E5FF',
      text: `${strat.name.split(' ')[0]} ${strat.latestSignal.direction}`,
      label: `${strat.name} Signal`,
      source: strat.modelArtifactVersion,
      severity: 'info',
      explanation: `Confidence ${(strat.latestSignal.confidence * 100).toFixed(0)}% (${strat.latestSignal.approvalState})`,
    });
  }

  // 4. Risk / Margin / Provider alerts
  for (const alert of params.alerts.slice(0, 15)) {
    const t = toUtcTimestamp(alert.timestamp);
    if (!t || !inRange(t)) continue;
    markers.push({
      id: `alt-${alert.id}`,
      time: t,
      position: 'aboveBar',
      shape: 'square',
      color: alert.severity === 'CRITICAL' ? '#FF1744' : '#FFB300',
      text: alert.stateLabel,
      label: alert.title,
      source: alert.source,
      severity: alert.severity === 'CRITICAL' ? 'critical' : 'warning',
      explanation: alert.message,
    });
  }

  // 5. Surface calibration timestamp
  const calTime = toUtcTimestamp(params.surfaceUpdatedAt);
  if (calTime && inRange(calTime)) {
    markers.push({
      id: `surf-${calTime}`,
      time: calTime,
      position: 'belowBar',
      shape: 'circle',
      color: '#00E5FF',
      text: 'SURF',
      label: 'Market Surface Updated',
      source: 'Deribit Surface',
      severity: 'info',
      explanation: 'Observed/Interpolated Market IV surface snapshot refreshed',
    });
  }

  // Sort ascending & bound marker count to prevent rendering thousands at once
  return markers
    .sort((a, b) => a.time - b.time)
    .slice(-MAX_VISIBLE_MARKERS);
}
