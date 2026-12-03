import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import routesManifest from '@/public/manus-routes.json';
import {
  buildMarketSurfaceGrid,
  buildModelComparisonFromRealOption,
  computeBsmOption,
  computeHypotheticalStressMatrix,
  computeRealizedVolatilityFromCloses,
} from '@/lib/calculations';
import {
  mergeDeribitTicker,
  normalizeOptionFromSummary,
} from '@/lib/providers/deribitProvider';
import {
  BinanceBookTickerSchema,
  CoinGeckoSimplePriceSchema,
  DeribitTickerPayloadSchema,
} from '@/lib/providers/schemas';
import type { LiveOptionQuote } from '@/lib/schemas/cockpit';

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Real public data integration, math & no-mock guards', () => {
  it('maintains all 6 routes in public/manus-routes.json', () => {
    expect(routesManifest.routes.map((r) => r.path)).toEqual([
      '/',
      '/hyperiv',
      '/ophr',
      '/pricing',
      '/risk',
      '/diagnostics',
    ]);
  });

  it('contains zero Math.random() calls or mock provider imports in production code', () => {
    const root = process.cwd();
    const prodDirs = ['app', 'components', 'lib', 'state'].map((d) =>
      path.join(root, d)
    );
    const files = prodDirs.flatMap((d) => walkFiles(d));
    expect(files.length).toBeGreaterThan(10);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `Math.random found in ${file}`).not.toMatch(/Math\.random\s*\(/);
      expect(content, `mockProvider ref found in ${file}`).not.toMatch(/mockProvider|seedData/);
    }
  });

  it('validates and rejects malformed Deribit, Binance, and CoinGecko payloads', () => {
    const badDeribit = DeribitTickerPayloadSchema.safeParse({ instrument_name: '' });
    expect(badDeribit.success).toBe(false);

    const badBinance = BinanceBookTickerSchema.safeParse({ s: 'BTCUSDT', b: 123 });
    expect(badBinance.success).toBe(false);

    const goodCg = CoinGeckoSimplePriceSchema.safeParse({
      bitcoin: { usd: 53000, usd_24h_vol: 1000, usd_24h_change: -2.1 },
    });
    expect(goodCg.success).toBe(true);
  });

  it('normalizes Deribit instrument + summary + ticker updates accurately', () => {
    const futureExpiry = Date.now() + 30 * 24 * 3600 * 1000;
    const base = normalizeOptionFromSummary(
      {
        instrument_name: 'BTC-30D-55000-C',
        base_currency: 'BTC',
        quote_currency: 'BTC',
        kind: 'option',
        option_type: 'call',
        strike: 55000,
        expiration_timestamp: futureExpiry,
        is_active: true,
      },
      {
        instrument_name: 'BTC-30D-55000-C',
        bid_price: 0.041,
        ask_price: 0.043,
        mark_price: 0.042,
        mark_iv: 64.5,
        underlying_price: 53000,
        open_interest: 250,
        volume: 14,
      },
      new Date().toISOString(),
      'connected'
    );

    expect(base.impliedVolatility).toBeCloseTo(0.645, 4);
    expect(base.markUsd).toBeCloseTo(0.042 * 53000, 1);

    const updated = mergeDeribitTicker(
      base,
      {
        instrument_name: 'BTC-30D-55000-C',
        timestamp: Date.now(),
        mark_iv: 65.2,
        greeks: { delta: 0.44, gamma: 0.00004, theta: -42.1, vega: 61.5 },
      },
      new Date().toISOString(),
      'connected'
    );
    expect(updated.impliedVolatility).toBeCloseTo(0.652, 4);
    expect(updated.delta).toBeCloseTo(0.44, 4);
  });

  it('computes realized volatility from real closes and flags insufficient samples', () => {
    const insufficient = computeRealizedVolatilityFromCloses(
      [52000, 52100, 52050],
      '1h',
      'BTC',
      'Binance Spot Klines'
    );
    expect(insufficient.status).toBe('INSUFFICIENT_SAMPLES');
    expect(insufficient.rv).toBeNull();

    const closes = [
      52000, 52250, 52100, 52400, 52600, 52350, 52800, 52950, 52700, 53050, 53100, 52900,
    ];
    const ready = computeRealizedVolatilityFromCloses(
      closes,
      '1h',
      'BTC',
      'Binance Spot Klines'
    );
    expect(ready.status).toBe('READY');
    expect(ready.rv).not.toBeNull();
    expect(ready.sampleCount).toBe(11);
    expect(ready.annualizationMethod).toContain('8760');
  });

  it('builds real market surface with observed/interpolated/extrapolated/missing classes and calendar checks', () => {
    const now = new Date().toISOString();
    const makeOpt = (
      name: string,
      strike: number,
      tYears: number,
      iv: number
    ): LiveOptionQuote => ({
      source: 'deribit',
      instrumentName: name,
      underlying: 'BTC',
      optionType: 'call',
      strike,
      expiry: tYears < 0.1 ? 'EXP1' : 'EXP2',
      expirationTimestamp: Date.now() + tYears * 365 * 24 * 3600 * 1000,
      maturityYears: tYears,
      forwardPrice: 53000,
      logMoneyness: Math.log(strike / 53000),
      impliedVolatility: iv,
      timestamp: now,
      freshness: {
        source: 'deribit',
        receivedAt: now,
        ageMs: 0,
        staleAfterMs: 10000,
        state: 'connected',
      },
    });

    const opts = [
      makeOpt('BTC-E1-48K-C', 48000, 0.05, 0.68),
      makeOpt('BTC-E1-50K-C', 50000, 0.05, 0.64),
      makeOpt('BTC-E1-53K-C', 53000, 0.05, 0.61),
      makeOpt('BTC-E1-56K-C', 56000, 0.05, 0.63),
      makeOpt('BTC-E1-60K-C', 60000, 0.05, 0.67),
      makeOpt('BTC-E2-53K-C', 53000, 0.25, 0.59),
    ];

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
      opts
    );

    expect(grid.observedCount).toBeGreaterThan(0);
    expect(grid.interpolatedCount + grid.extrapolatedCount).toBeGreaterThan(0);
    expect(grid.calendarSeries.length).toBeGreaterThanOrEqual(1);
    expect(grid.butterflyDensity.points.length).toBe(3); // 5 strikes -> 3 interior points
  });

  it('computes real BSM and hypothetical stress while marking neural models NOT CONNECTED', () => {
    const bsm = computeBsmOption(53000, 53000, 0.1, 0.6, 'call', 0);
    expect(bsm.priceUsd).toBeGreaterThan(3000);
    expect(bsm.delta).toBeCloseTo(0.538, 2);

    const now = new Date().toISOString();
    const opt: LiveOptionQuote = {
      source: 'deribit',
      instrumentName: 'BTC-TEST-53K-C',
      underlying: 'BTC',
      optionType: 'call',
      strike: 53000,
      expiry: 'TEST',
      expirationTimestamp: Date.now() + 36.5 * 24 * 3600 * 1000,
      maturityYears: 0.1,
      forwardPrice: 53000,
      impliedVolatility: 0.6,
      timestamp: now,
      freshness: {
        source: 'deribit',
        receivedAt: now,
        ageMs: 0,
        staleAfterMs: 10000,
        state: 'connected',
      },
    };
    const rows = buildModelComparisonFromRealOption(opt, 53000, 0);
    expect(rows[0]?.available).toBe(true);
    expect(rows[1]?.available).toBe(false);
    expect(rows[2]?.available).toBe(false);
    expect(rows[3]?.available).toBe(false);

    const stress = computeHypotheticalStressMatrix(
      [
        {
          id: 'h1',
          instrumentName: 'BTC-TEST-53K-C',
          underlying: 'BTC',
          optionType: 'call',
          strike: 53000,
          maturityYears: 0.1,
          quantity: -1,
          iv: 0.6,
        },
      ],
      { BTC: 53000, ETH: 1550 }
    );
    expect(stress.cells.some((c) => c.isMaxLoss)).toBe(true);
    expect(stress.maxLossUsd).toBeLessThan(0);
  });
});
