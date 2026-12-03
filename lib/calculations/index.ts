import type {
  ChartInterval,
  HypotheticalContract,
  LiveOptionQuote,
  ModelPricingRow,
  RealizedVolEstimate,
  StressCell,
  StressMatrix,
  SurfaceConfig,
  SurfaceGridData,
} from '@/lib/schemas/cockpit';

/** Standard normal PDF */
export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Standard normal CDF (Abramowitz & Stegun approximation) */
export function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * absX);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf =
    1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

/**
 * Compute annualized realized volatility (RV) from real historical close prices.
 * Returns status INSUFFICIENT_SAMPLES if fewer than 8 log-return observations exist.
 */
export function computeRealizedVolatilityFromCloses(
  closes: number[],
  interval: ChartInterval,
  underlying: 'BTC' | 'ETH',
  source: string
): RealizedVolEstimate {
  const periodsPerYearMap: Record<ChartInterval, number> = {
    '1m': 365 * 24 * 60,
    '5m': 365 * 24 * 12,
    '15m': 365 * 24 * 4,
    '1h': 365 * 24,
    '4h': 365 * 6,
    '1d': 365,
  };
  const periodsPerYear = periodsPerYearMap[interval] ?? 365 * 24;
  const annualizationMethod = `sqrt(${periodsPerYear}) (365d x 24h continuous)`;

  const valid = closes.filter((c) => Number.isFinite(c) && c > 0);
  const returns: number[] = [];
  for (let i = 1; i < valid.length; i++) {
    const prev = valid[i - 1]!;
    const curr = valid[i]!;
    returns.push(Math.log(curr / prev));
  }

  if (returns.length < 8) {
    return {
      underlying,
      rv: null,
      windowLength: `${valid.length} bars`,
      samplingInterval: interval,
      sampleCount: returns.length,
      annualizationMethod,
      calculatedAt: null,
      source,
      status: 'INSUFFICIENT_SAMPLES',
    };
  }

  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance =
    returns.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) /
    Math.max(1, returns.length - 1);
  const annualizedRv = Math.sqrt(variance * periodsPerYear);

  return {
    underlying,
    rv: Number(annualizedRv.toFixed(6)),
    windowLength: `${returns.length} return intervals`,
    samplingInterval: interval,
    sampleCount: returns.length,
    annualizationMethod,
    calculatedAt: new Date().toISOString(),
    source,
    status: 'READY',
  };
}

/** Single-leg Black-Scholes-Merton option pricing & Greeks */
export function computeBsmOption(
  spot: number,
  strike: number,
  maturityYears: number,
  vol: number,
  optionType: 'call' | 'put',
  rate = 0
): { priceUsd: number; delta: number; gamma: number; theta: number; vega: number } {
  const S = Math.max(spot, 1e-6);
  const K = Math.max(strike, 1e-6);
  const T = Math.max(maturityYears, 1 / (365 * 24));
  const sigma = Math.max(vol, 0.01);
  const sqrtT = Math.sqrt(T);

  const d1 = (Math.log(S / K) + (rate + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const disc = Math.exp(-rate * T);
  const pdfD1 = normPdf(d1);

  const priceUsd =
    optionType === 'call'
      ? S * normCdf(d1) - K * disc * normCdf(d2)
      : K * disc * normCdf(-d2) - S * normCdf(-d1);

  const delta = optionType === 'call' ? normCdf(d1) : normCdf(d1) - 1;
  const gamma = pdfD1 / (S * sigma * sqrtT);
  const vega = (S * pdfD1 * sqrtT) / 100;
  const theta =
    optionType === 'call'
      ? ((-S * pdfD1 * sigma) / (2 * sqrtT) - rate * K * disc * normCdf(d2)) / 365
      : ((-S * pdfD1 * sigma) / (2 * sqrtT) + rate * K * disc * normCdf(-d2)) / 365;

  return {
    priceUsd,
    delta,
    gamma,
    theta,
    vega,
  };
}

/**
 * Build real-data volatility surface grid from active Deribit observations.
 * Classifies every cell explicitly as:
 *   0 = MISSING, 1 = OBSERVED, 2 = INTERPOLATED, 3 = EXTRAPOLATED.
 */
export function buildMarketSurfaceGrid(
  config: SurfaceConfig,
  allOptions: LiveOptionQuote[]
): SurfaceGridData {
  const nx = 29;
  const ny = 21;
  const kAxis = new Float32Array(nx);
  const tAxis = new Float32Array(ny);
  const sigmaFlat = new Float32Array(nx * ny);
  const classFlat = new Uint8Array(nx * ny);

  for (let i = 0; i < nx; i++) {
    kAxis[i] = config.kMin + (i / (nx - 1)) * (config.kMax - config.kMin);
  }
  for (let j = 0; j < ny; j++) {
    tAxis[j] = config.tMin + (j / (ny - 1)) * (config.tMax - config.tMin);
  }

  const validObs = allOptions
    .filter(
      (o) =>
        o.underlying === config.underlyingFilter &&
        o.impliedVolatility !== undefined &&
        o.impliedVolatility > 0.02 &&
        o.impliedVolatility < 4.0 &&
        o.logMoneyness !== undefined &&
        o.maturityYears > 0
    )
    .map((o) => ({
      instrumentName: o.instrumentName,
      k: o.logMoneyness!,
      t: o.maturityYears,
      iv: o.impliedVolatility!,
      expiry: o.expiry,
      strike: o.strike,
      optionType: o.optionType,
      forwardPrice: o.forwardPrice,
      spreadBps: o.bidAskSpreadBps,
    }));

  const observedPoints = validObs.map((o) => ({
    instrumentName: o.instrumentName,
    k: o.k,
    t: o.t,
    iv: o.iv,
    spreadBps: o.spreadBps,
  }));

  let observedCount = 0;
  let interpolatedCount = 0;
  let extrapolatedCount = 0;
  let missingCount = 0;

  if (validObs.length === 0) {
    sigmaFlat.fill(Number.NaN);
    classFlat.fill(0);
    missingCount = nx * ny;
  } else {
    let minObsK = Infinity;
    let maxObsK = -Infinity;
    let minObsT = Infinity;
    let maxObsT = -Infinity;
    for (const obs of validObs) {
      if (obs.k < minObsK) minObsK = obs.k;
      if (obs.k > maxObsK) maxObsK = obs.k;
      if (obs.t < minObsT) minObsT = obs.t;
      if (obs.t > maxObsT) maxObsT = obs.t;
    }

    const dkCell = (config.kMax - config.kMin) / Math.max(nx - 1, 1);
    const dtCell = (config.tMax - config.tMin) / Math.max(ny - 1, 1);

    for (let j = 0; j < ny; j++) {
      const t = tAxis[j]!;
      for (let i = 0; i < nx; i++) {
        const k = kAxis[i]!;
        const idx = j * nx + i;

        // Check nearest observations in normalized (k, t) metric
        let minDist = Infinity;
        let nearestIv = Number.NaN;
        let weightedSum = 0;
        let weightTotal = 0;

        for (const obs of validObs) {
          const nk = (obs.k - k) / 0.12;
          const nt = (obs.t - t) / 0.15;
          const dist2 = nk * nk + nt * nt;
          const dist = Math.sqrt(dist2);
          if (dist < minDist) {
            minDist = dist;
            nearestIv = obs.iv;
          }
          const w = 1 / (dist2 + 0.008);
          weightedSum += w * obs.iv;
          weightTotal += w;
        }

        const nearCell = validObs.some(
          (obs) => Math.abs(obs.k - k) <= dkCell * 0.85 && Math.abs(obs.t - t) <= dtCell * 0.85
        );

        const insideHull =
          k >= minObsK && k <= maxObsK && t >= minObsT && t <= maxObsT;

        if (minDist > 2.6 || weightTotal <= 0) {
          sigmaFlat[idx] = Number.NaN;
          classFlat[idx] = 0; // MISSING
          missingCount += 1;
        } else {
          const interpIv =
            config.interpolation === 'NEAREST' ? nearestIv : weightedSum / weightTotal;
          sigmaFlat[idx] = interpIv;
          if (nearCell) {
            classFlat[idx] = 1; // OBSERVED
            observedCount += 1;
          } else if (insideHull) {
            classFlat[idx] = 2; // INTERPOLATED
            interpolatedCount += 1;
          } else {
            classFlat[idx] = 3; // EXTRAPOLATED
            extrapolatedCount += 1;
          }
        }
      }
    }
  }

  // 1. Calendar total variance w(k, t) = IV(k, t)^2 * t ONLY where real matched observations exist
  const kBuckets = [
    { label: 'k∈[-0.25,-0.15)', min: -0.25, max: -0.15 },
    { label: 'k∈[-0.15,-0.05)', min: -0.15, max: -0.05 },
    { label: 'k∈[-0.05,+0.05)', min: -0.05, max: 0.05 },
    { label: 'k∈[+0.05,+0.15)', min: 0.05, max: 0.15 },
    { label: 'k∈[+0.15,+0.25]', min: 0.15, max: 0.2501 },
  ];

  const calendarSeries = kBuckets
    .map((bucket) => {
      const inBucket = validObs.filter((o) => o.k >= bucket.min && o.k < bucket.max);
      const byExpiry = new Map<string, { t: number; ivSum: number; count: number }>();
      for (const obs of inBucket) {
        const cur = byExpiry.get(obs.expiry) ?? { t: obs.t, ivSum: 0, count: 0 };
        cur.ivSum += obs.iv;
        cur.count += 1;
        byExpiry.set(obs.expiry, cur);
      }

      const points = Array.from(byExpiry.entries())
        .map(([expiry, agg]) => {
          const iv = agg.ivSum / agg.count;
          return {
            t: agg.t,
            expiry,
            iv,
            totalVariance: iv * iv * agg.t,
          };
        })
        .sort((a, b) => a.t - b.t);

      let hasViolation = false;
      for (let i = 1; i < points.length; i++) {
        if (points[i]!.totalVariance < points[i - 1]!.totalVariance - 1e-4) {
          hasViolation = true;
          break;
        }
      }

      return {
        kBucketLabel: bucket.label,
        points,
        hasViolation,
      };
    })
    .filter((series) => series.points.length >= 2);

  // 2. Butterfly check on the single common expiry with the largest real strike count (>= 5)
  const byExpiryCalls = new Map<string, typeof validObs>();
  for (const obs of validObs) {
    if (obs.optionType !== 'call') continue;
    const list = byExpiryCalls.get(obs.expiry) ?? [];
    list.push(obs);
    byExpiryCalls.set(obs.expiry, list);
  }

  let bestExpiry: string | null = null;
  let bestList: typeof validObs = [];
  for (const [exp, list] of byExpiryCalls.entries()) {
    if (list.length > bestList.length) {
      bestExpiry = exp;
      bestList = list;
    }
  }

  const deduped = Array.from(
    new Map(bestList.sort((a, b) => a.strike - b.strike).map((x) => [x.strike, x])).values()
  );

  let butterflyDensity: SurfaceGridData['butterflyDensity'];
  if (!bestExpiry || deduped.length < 5) {
    butterflyDensity = {
      expiry: bestExpiry,
      t: deduped[0]?.t ?? null,
      points: [],
      minDensity: null,
      hasViolation: false,
      reason: 'Insufficient real common-expiry call strikes (requires >= 5)',
    };
  } else {
    const tCommon = deduped[0]!.t;
    const points: Array<{ k: number; strike: number; iv: number; density: number }> = [];
    let minDensity = Infinity;
    let hasViolation = false;

    for (let i = 1; i < deduped.length - 1; i++) {
      const prev = deduped[i - 1]!;
      const curr = deduped[i]!;
      const next = deduped[i + 1]!;
      const spot = curr.forwardPrice ?? curr.strike;

      const cPrev = computeBsmOption(spot, prev.strike, tCommon, prev.iv, 'call', 0).priceUsd;
      const cCurr = computeBsmOption(spot, curr.strike, tCommon, curr.iv, 'call', 0).priceUsd;
      const cNext = computeBsmOption(spot, next.strike, tCommon, next.iv, 'call', 0).priceUsd;

      const dK1 = curr.strike - prev.strike;
      const dK2 = next.strike - curr.strike;
      if (dK1 <= 0 || dK2 <= 0) continue;

      // Uneven-grid discrete second derivative d^2 C / dK^2 (Breeden-Litzenberger approx)
      const secondDeriv =
        (2 * (dK1 * cNext - (dK1 + dK2) * cCurr + dK2 * cPrev)) /
        (dK1 * dK2 * (dK1 + dK2));
      const scaledDensity = secondDeriv * spot;
      if (scaledDensity < minDensity) minDensity = scaledDensity;
      if (scaledDensity < -1e-5) hasViolation = true;

      points.push({
        k: curr.k,
        strike: curr.strike,
        iv: curr.iv,
        density: Number(scaledDensity.toFixed(4)),
      });
    }

    butterflyDensity = {
      expiry: bestExpiry,
      t: tCommon,
      points,
      minDensity: Number.isFinite(minDensity) ? Number(minDensity.toFixed(4)) : null,
      hasViolation,
    };
  }

  // 3. Observation Coverage & Bid-Ask Spread Heatmap (6 k-buckets x 4 maturity buckets)
  const kBinEdges = [-Infinity, -0.25, -0.1, 0, 0.1, 0.25, Infinity];
  const kLabels = ['<-0.25', '-0.25:-0.1', '-0.1:0', '0:+0.1', '+0.1:+0.25', '>+0.25'];
  const tBinEdges = [0, 14 / 365, 60 / 365, 180 / 365, Infinity];
  const tLabels = ['0-14D', '14-60D', '60-180D', '180D+'];

  const coverageBins: SurfaceGridData['coverageBins'] = [];
  for (let ti = 0; ti < tLabels.length; ti++) {
    for (let ki = 0; ki < kLabels.length; ki++) {
      const matched = validObs.filter(
        (o) =>
          o.k >= kBinEdges[ki]! &&
          o.k < kBinEdges[ki + 1]! &&
          o.t >= tBinEdges[ti]! &&
          o.t < tBinEdges[ti + 1]!
      );
      const spreads = matched
        .map((m) => m.spreadBps)
        .filter((s): s is number => s !== undefined && Number.isFinite(s));
      const avgSpreadBps =
        spreads.length > 0
          ? Number((spreads.reduce((a, b) => a + b, 0) / spreads.length).toFixed(1))
          : null;
      const avgIv =
        matched.length > 0
          ? Number(
              (matched.reduce((a, b) => a + b.iv, 0) / matched.length).toFixed(4)
            )
          : null;

      coverageBins.push({
        kLabel: kLabels[ki]!,
        tLabel: tLabels[ti]!,
        kIndex: ki,
        tIndex: ti,
        avgSpreadBps,
        avgIv,
        sampleCount: matched.length,
      });
    }
  }

  return {
    kAxis,
    tAxis,
    sigmaFlat,
    classFlat,
    nx,
    ny,
    observedCount,
    interpolatedCount,
    extrapolatedCount,
    missingCount,
    observedPoints,
    calendarSeries,
    butterflyDensity,
    coverageBins,
  };
}

/** Build Pricing Matrix: real BSM from live Deribit/Binance inputs; neural models marked NOT CONNECTED */
export function buildModelComparisonFromRealOption(
  option: LiveOptionQuote | undefined,
  underlyingSpot: number | undefined,
  rateAssumption = 0
): ModelPricingRow[] {
  const spot = option?.forwardPrice ?? option?.indexPrice ?? underlyingSpot;
  const iv = option?.impliedVolatility;
  const canComputeBsm =
    option !== undefined &&
    spot !== undefined &&
    spot > 0 &&
    iv !== undefined &&
    iv > 0;

  const bsm = canComputeBsm
    ? computeBsmOption(
        spot,
        option.strike,
        option.maturityYears,
        iv,
        option.optionType,
        rateAssumption
      )
    : null;

  return [
    {
      model: 'Black-Scholes (BSM)',
      available: bsm !== null,
      roleNote: `Analytical baseline computed from real ${option?.underlying ?? 'BTC'} forward/spot, strike, expiry, observed Deribit IV, r=${(rateAssumption * 100).toFixed(1)}%`,
      theoreticalPriceUsd: bsm ? Number(bsm.priceUsd.toFixed(2)) : null,
      impliedVol: iv ?? null,
      delta: bsm ? Number(bsm.delta.toFixed(4)) : null,
      gamma: bsm ? Number(bsm.gamma.toFixed(6)) : null,
      theta: bsm ? Number(bsm.theta.toFixed(2)) : null,
      vega: bsm ? Number(bsm.vega.toFixed(2)) : null,
      modelVersion: 'bsm-analytical-live',
      confidence: bsm ? 'Analytical (Real Inputs)' : 'UNAVAILABLE',
      timestamp: option?.timestamp ?? null,
    },
    {
      model: 'Universal LSTM',
      available: false,
      roleNote: 'UNAVAILABLE — PUBLIC DATA SOURCE DOES NOT PROVIDE THIS VALUE (model service not connected)',
      theoreticalPriceUsd: null,
      impliedVol: null,
      delta: null,
      gamma: null,
      theta: null,
      vega: null,
      modelVersion: 'NOT CONNECTED',
      confidence: 'NOT CONNECTED',
      timestamp: null,
    },
    {
      model: 'PINN',
      available: false,
      roleNote: 'UNAVAILABLE — PUBLIC DATA SOURCE DOES NOT PROVIDE THIS VALUE (model service not connected)',
      theoreticalPriceUsd: null,
      impliedVol: null,
      delta: null,
      gamma: null,
      theta: null,
      vega: null,
      modelVersion: 'NOT CONNECTED',
      confidence: 'NOT CONNECTED',
      timestamp: null,
    },
    {
      model: 'HyperIV',
      available: false,
      roleNote: 'UNAVAILABLE — PUBLIC DATA SOURCE DOES NOT PROVIDE THIS VALUE (neural endpoint not connected)',
      theoreticalPriceUsd: null,
      impliedVol: null,
      delta: null,
      gamma: null,
      theta: null,
      vega: null,
      modelVersion: 'NOT CONNECTED',
      confidence: 'NOT CONNECTED',
      timestamp: null,
    },
  ];
}

/**
 * Reprice user-entered hypothetical contracts across (-15%..+15% spot, -30%..+45% vol)
 * using Black-Scholes-Merton. Strictly labeled HYPOTHETICAL POSITION STRESS — NOT ACCOUNT MARGIN.
 */
export function computeHypotheticalStressMatrix(
  contracts: HypotheticalContract[],
  spots: { BTC: number; ETH: number }
): StressMatrix {
  const priceShocks = [-15, -10, -5, -2.5, 0, 2.5, 5, 10, 15];
  const volShocks = [-30, -15, 0, 15, 30, 45];

  const cells: StressCell[] = [];
  let maxLossUsd = Infinity;
  let maxLossPriceShock = 0;
  let maxLossVolShock = 0;

  for (const vShock of volShocks) {
    for (const pShock of priceShocks) {
      let totalPnl = 0;

      for (const c of contracts) {
        const baseSpot = c.underlying === 'BTC' ? spots.BTC : spots.ETH;
        if (baseSpot <= 0) continue;

        const basePrice = computeBsmOption(
          baseSpot,
          c.strike,
          c.maturityYears,
          c.iv,
          c.optionType,
          0
        ).priceUsd;

        const shockedSpot = baseSpot * (1 + pShock / 100);
        const shockedVol = Math.max(0.05, c.iv * (1 + vShock / 100));
        const shockedPrice = computeBsmOption(
          shockedSpot,
          c.strike,
          c.maturityYears,
          shockedVol,
          c.optionType,
          0
        ).priceUsd;

        totalPnl += (shockedPrice - basePrice) * c.quantity;
      }

      const pnlUsd = Number(totalPnl.toFixed(0));
      if (pnlUsd < maxLossUsd) {
        maxLossUsd = pnlUsd;
        maxLossPriceShock = pShock;
        maxLossVolShock = vShock;
      }

      cells.push({
        priceShockPct: pShock,
        volShockPct: vShock,
        pnlUsd,
        isMaxLoss: false,
      });
    }
  }

  for (const cell of cells) {
    if (
      cell.priceShockPct === maxLossPriceShock &&
      cell.volShockPct === maxLossVolShock
    ) {
      cell.isMaxLoss = true;
    }
  }

  return {
    priceShocks,
    volShocks,
    cells,
    maxLossUsd: Number.isFinite(maxLossUsd) ? maxLossUsd : 0,
    maxLossPriceShock,
    maxLossVolShock,
  };
}
