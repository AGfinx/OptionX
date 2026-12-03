import type { UTCTimestamp } from 'lightweight-charts';

export type ScalarPoint = {
  time: UTCTimestamp;
  value: number;
};

export type OhlcIndicatorBar = {
  time: UTCTimestamp;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

export type IndicatorId =
  | 'EMA_12'
  | 'EMA_26'
  | 'SMA_20'
  | 'VWAP'
  | 'RSI_14'
  | 'MACD_12_26_9';

export type IndicatorOutput<T> = {
  id: IndicatorId;
  label: string;
  available: boolean;
  reason?: string;
  data: T[];
};

export type MacdPoint = {
  time: UTCTimestamp;
  macd: number;
  signal: number;
  histogram: number;
};

export function computeSma(
  points: ScalarPoint[],
  period = 20
): IndicatorOutput<ScalarPoint> {
  if (points.length < period) {
    return {
      id: 'SMA_20',
      label: `SMA(${period})`,
      available: false,
      reason: `Requires >= ${period} observations (have ${points.length})`,
      data: [],
    };
  }

  const out: ScalarPoint[] = [];
  let rollingSum = 0;
  for (let i = 0; i < points.length; i++) {
    rollingSum += points[i]!.value;
    if (i >= period) {
      rollingSum -= points[i - period]!.value;
    }
    if (i >= period - 1) {
      out.push({
        time: points[i]!.time,
        value: Number((rollingSum / period).toFixed(4)),
      });
    }
  }

  return {
    id: 'SMA_20',
    label: `SMA(${period})`,
    available: true,
    data: out,
  };
}

export function computeEma(
  points: ScalarPoint[],
  period: 12 | 26
): IndicatorOutput<ScalarPoint> {
  const id: IndicatorId = period === 12 ? 'EMA_12' : 'EMA_26';
  if (points.length < period) {
    return {
      id,
      label: `EMA(${period})`,
      available: false,
      reason: `Requires >= ${period} observations (have ${points.length})`,
      data: [],
    };
  }

  const k = 2 / (period + 1);
  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += points[i]!.value;
  }
  let ema = seedSum / period;
  const out: ScalarPoint[] = [
    { time: points[period - 1]!.time, value: Number(ema.toFixed(4)) },
  ];

  for (let i = period; i < points.length; i++) {
    ema = points[i]!.value * k + ema * (1 - k);
    out.push({ time: points[i]!.time, value: Number(ema.toFixed(4)) });
  }

  return {
    id,
    label: `EMA(${period})`,
    available: true,
    data: out,
  };
}

export function computeVwap(
  bars: OhlcIndicatorBar[]
): IndicatorOutput<ScalarPoint> {
  const hasVolume =
    bars.length >= 2 && bars.some((b) => b.volume !== undefined && b.volume > 0);
  if (!hasVolume) {
    return {
      id: 'VWAP',
      label: 'VWAP',
      available: false,
      reason: 'VWAP unavailable: real volume data missing or zero',
      data: [],
    };
  }

  let cumPV = 0;
  let cumVol = 0;
  const out: ScalarPoint[] = [];
  for (const bar of bars) {
    const vol = bar.volume ?? 0;
    if (vol <= 0) continue;
    const typicalPrice = (bar.high + bar.low + bar.close) / 3;
    cumPV += typicalPrice * vol;
    cumVol += vol;
    if (cumVol > 0) {
      out.push({
        time: bar.time,
        value: Number((cumPV / cumVol).toFixed(4)),
      });
    }
  }

  return {
    id: 'VWAP',
    label: 'VWAP',
    available: out.length > 0,
    reason: out.length > 0 ? undefined : 'Insufficient positive volume bars',
    data: out,
  };
}

export function computeRsi(
  points: ScalarPoint[],
  period = 14
): IndicatorOutput<ScalarPoint> {
  if (points.length < period + 1) {
    return {
      id: 'RSI_14',
      label: `RSI(${period})`,
      available: false,
      reason: `Requires >= ${period + 1} observations (have ${points.length})`,
      data: [],
    };
  }

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = points[i]!.value - points[i - 1]!.value;
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  const out: ScalarPoint[] = [];

  const toRsi = (g: number, l: number) => {
    if (l === 0) return g === 0 ? 50 : 100;
    const rs = g / l;
    return 100 - 100 / (1 + rs);
  };

  out.push({
    time: points[period]!.time,
    value: Number(toRsi(avgGain, avgLoss).toFixed(2)),
  });

  for (let i = period + 1; i < points.length; i++) {
    const diff = points[i]!.value - points[i - 1]!.value;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out.push({
      time: points[i]!.time,
      value: Number(toRsi(avgGain, avgLoss).toFixed(2)),
    });
  }

  return {
    id: 'RSI_14',
    label: `RSI(${period})`,
    available: true,
    data: out,
  };
}

export function computeMacd(
  points: ScalarPoint[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): IndicatorOutput<MacdPoint> {
  const minRequired = slow + signalPeriod;
  if (points.length < minRequired) {
    return {
      id: 'MACD_12_26_9',
      label: `MACD(${fast},${slow},${signalPeriod})`,
      available: false,
      reason: `Requires >= ${minRequired} observations (have ${points.length})`,
      data: [],
    };
  }

  const ema12 = computeEma(points, 12).data;
  const ema26 = computeEma(points, 26).data;
  const ema12Map = new Map(ema12.map((p) => [p.time, p.value]));

  const macdLine: ScalarPoint[] = [];
  for (const p26 of ema26) {
    const v12 = ema12Map.get(p26.time);
    if (v12 !== undefined) {
      macdLine.push({
        time: p26.time,
        value: Number((v12 - p26.value).toFixed(4)),
      });
    }
  }

  if (macdLine.length < signalPeriod) {
    return {
      id: 'MACD_12_26_9',
      label: `MACD(${fast},${slow},${signalPeriod})`,
      available: false,
      reason: `Insufficient MACD signal bars`,
      data: [],
    };
  }

  const kSig = 2 / (signalPeriod + 1);
  let sigEma =
    macdLine.slice(0, signalPeriod).reduce((a, b) => a + b.value, 0) / signalPeriod;

  const out: MacdPoint[] = [
    {
      time: macdLine[signalPeriod - 1]!.time,
      macd: macdLine[signalPeriod - 1]!.value,
      signal: Number(sigEma.toFixed(4)),
      histogram: Number((macdLine[signalPeriod - 1]!.value - sigEma).toFixed(4)),
    },
  ];

  for (let i = signalPeriod; i < macdLine.length; i++) {
    const pt = macdLine[i]!;
    sigEma = pt.value * kSig + sigEma * (1 - kSig);
    out.push({
      time: pt.time,
      macd: pt.value,
      signal: Number(sigEma.toFixed(4)),
      histogram: Number((pt.value - sigEma).toFixed(4)),
    });
  }

  return {
    id: 'MACD_12_26_9',
    label: `MACD(${fast},${slow},${signalPeriod})`,
    available: true,
    data: out,
  };
}
