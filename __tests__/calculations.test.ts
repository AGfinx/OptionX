import { describe, expect, it } from 'vitest';
import routesManifest from '@/public/manus-routes.json';
import {
  buildModelComparison,
  buildSurfaceGrid,
  computeStressMatrix,
  deriveCalibrationStatus,
  evaluateActionChecklist,
  reconcilePnlAttribution,
} from '@/lib/calculations';
import {
  BASE_TIMESTAMP,
  INITIAL_NINE_REFERENCES,
  INITIAL_RISK,
  INITIAL_STRADDLES,
  INITIAL_TELEMETRY,
} from '@/lib/mock/seedData';

describe('HyperIV domain calculations & manifest', () => {
  it('defines all 6 routes in public/manus-routes.json', () => {
    const paths = routesManifest.routes.map((r) => r.path);
    expect(paths).toEqual([
      '/',
      '/hyperiv',
      '/ophr',
      '/pricing',
      '/risk',
      '/diagnostics',
    ]);
  });

  it('reconciles PnL attribution components identically to total', () => {
    const pnl = reconcilePnlAttribution({
      deltaVega: 11420,
      realizedGamma: 12840,
      unrealizedGamma: 16960,
      theta: 14820,
      transactionCosts: -2460,
      slippageMisspecification: -1890,
      residual: -290,
    });
    const sum =
      pnl.deltaVega +
      pnl.realizedGamma +
      pnl.unrealizedGamma +
      pnl.theta +
      pnl.transactionCosts +
      pnl.slippageMisspecification +
      pnl.residual;
    expect(pnl.total).toBeCloseTo(sum, 2);
    expect(pnl.volArbitrageAlpha).toBeCloseTo(
      12840 + 16960 + 14820 - 2460 - 1890,
      2
    );
  });

  it('builds stress matrix from -15%..+15% price and -30%..+45% vol and finds ML', () => {
    const stress = computeStressMatrix(INITIAL_STRADDLES, 4_820_000, 142_000);
    expect(stress.priceShocks[0]).toBe(-15);
    expect(stress.priceShocks[stress.priceShocks.length - 1]).toBe(15);
    expect(stress.volShocks[0]).toBe(-30);
    expect(stress.volShocks[stress.volShocks.length - 1]).toBe(45);

    const mlCells = stress.cells.filter((c) => c.isMaxLoss);
    expect(mlCells).toHaveLength(1);
    const minPnl = Math.min(...stress.cells.map((c) => c.pnlUsd));
    expect(stress.maxLossUsd).toBe(minPnl);
  });

  it('derives 9/9, 8/9, STALE, and CALIBRATION BLOCKED states accurately', () => {
    expect(deriveCalibrationStatus(INITIAL_NINE_REFERENCES, false)).toBe('9/9 REFERENCES');
    expect(deriveCalibrationStatus(INITIAL_NINE_REFERENCES, true)).toBe('STALE');

    const oneMissing = INITIAL_NINE_REFERENCES.map((r) =>
      r.index === 1 ? { ...r, status: 'MISSING' as const } : r
    );
    expect(deriveCalibrationStatus(oneMissing, false)).toBe('8/9 REFERENCES');

    const twoMissing = INITIAL_NINE_REFERENCES.map((r) =>
      r.index <= 2 ? { ...r, status: 'REJECTED' as const } : r
    );
    expect(deriveCalibrationStatus(twoMissing, false)).toBe('CALIBRATION BLOCKED');
  });

  it('builds Float32Array surface grid and detects injected butterfly violation', () => {
    const cfg = {
      kMin: -0.35,
      kMax: 0.35,
      tMin: 0.02,
      tMax: 0.85,
      wireframe: true,
      showReferences: true,
      opacity: 0.85,
      interpolation: 'SURFACE_NET' as const,
    };
    const healthy = buildSurfaceGrid(cfg, INITIAL_NINE_REFERENCES, 0, false);
    expect(healthy.sigmaFlat).toBeInstanceOf(Float32Array);
    expect(healthy.sigmaFlat.length).toBe(healthy.nx * healthy.ny);

    const violated = buildSurfaceGrid(cfg, INITIAL_NINE_REFERENCES, 0, true);
    expect(violated.butterflyDensity.some((d) => d.hasViolation)).toBe(true);
  });

  it('compares BSM, Universal LSTM, PINN, and HyperIV models', () => {
    const pos = INITIAL_STRADDLES[0]!;
    const rows = buildModelComparison(pos, BASE_TIMESTAMP);
    expect(rows.map((r) => r.model)).toEqual([
      'Black-Scholes (BSM)',
      'Universal LSTM',
      'PINN',
      'HyperIV',
    ]);
  });

  it('blocks action checklist when system is HALTED', () => {
    const checks = evaluateActionChecklist({
      telemetry: INITIAL_TELEMETRY,
      surfaceStatus: '9/9 REFERENCES',
      surfaceFreshnessMs: 120,
      selectedPosition: INITIAL_STRADDLES[0],
      risk: INITIAL_RISK,
      isHalted: true,
    });
    expect(checks).toHaveLength(6);
    expect(checks.some((c) => c.status === 'BLOCK')).toBe(true);
  });
});
