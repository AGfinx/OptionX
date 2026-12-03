'use client';

import dynamic from 'next/dynamic';
import React from 'react';
import { RotateCcw } from 'lucide-react';
import { formatPct, formatTimestampTime } from '@/lib/formatters';
import {
  UNAVAILABLE_PUBLIC_LABEL,
  type InterpolationMode,
} from '@/lib/schemas/cockpit';
import { useCockpitStore } from '@/state/useCockpitStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';
import { VerificationPanels } from '@/components/surfaces/VerificationPanels';

const ThreeSurfaceCanvas = dynamic(
  () => import('@/components/surfaces/ThreeSurfaceCanvas'),
  {
    ssr: false,
    loading: () => (
      <div className="h-[340px] rounded border border-[var(--border)] bg-[var(--bg-base)] flex items-center justify-center text-xs font-mono-num text-[var(--text-muted)]">
        Loading Market IV Surface WebGL Canvas...
      </div>
    ),
  }
);

export function HyperIvStudioView() {
  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const options = useCockpitStore((s) => s.options);
  const surfaceConfig = useCockpitStore((s) => s.surfaceConfig);
  const surfaceBuildMs = useCockpitStore((s) => s.surfaceBuildMs);
  const surfaceUpdatedAt = useCockpitStore((s) => s.surfaceUpdatedAt);
  const surfaceGrid = useCockpitStore((s) => s.surfaceGrid);
  const surfaceResetNonce = useCockpitStore((s) => s.surfaceResetNonce);
  const providerHealth = useCockpitStore((s) => s.providerHealth);

  const updateSurfaceConfig = useCockpitStore((s) => s.updateSurfaceConfig);
  const resetSurfaceView = useCockpitStore((s) => s.resetSurfaceView);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const selectedOption = options.find((o) => o.instrumentName === selectedSymbol) ?? options[0];
  const validObs = options.filter(
    (o) =>
      o.underlying === surfaceConfig.underlyingFilter &&
      o.impliedVolatility !== undefined &&
      o.logMoneyness !== undefined
  );

  const panelOrder = layout.panelOrder.hyperiv;
  const anyCollapsed = panelOrder.some((id) => layout.collapsedPanels[id]);

  const renderPanel = (id: string) => {
    switch (id) {
      case 'surface-3d':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="hyperiv"
            title="Market Implied Volatility Surface (Deribit Public Quotes)"
            subtitle="OBSERVED / INTERPOLATED MARKET IV · Neural HyperIV Model Not Connected"
            critical
            defaultWide
            headerRight={
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <StatusBadge label="OBSERVED / INTERPOLATED MARKET IV" tone="cyan" compact />
                <div className="flex items-center gap-1">
                  {(['BTC', 'ETH'] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => updateSurfaceConfig({ underlyingFilter: u })}
                      className={`rounded border px-2 py-0.5 font-mono-num ${
                        surfaceConfig.underlyingFilter === u
                          ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)]'
                          : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)]'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={resetSurfaceView}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[var(--cyan-hyperiv)] hover:border-[var(--cyan-hyperiv)]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Reset View (R)</span>
                </button>
              </div>
            }
            statusStrip={
              <span className="font-mono-num">
                OBSERVED / INTERPOLATED MARKET IV · {validObs.length} {surfaceConfig.underlyingFilter} quotes
              </span>
            }
          >
            <div className="space-y-3">
              {/* Honest Metadata Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded border border-[var(--border)] bg-[var(--bg-base)] p-2 text-xs font-mono-num">
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Surface Mode</div>
                  <div className="text-[var(--cyan-hyperiv)]">OBSERVED / INTERPOLATED</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Last Updated</div>
                  <div>{surfaceUpdatedAt ? formatTimestampTime(surfaceUpdatedAt) : '--'}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Deribit Age</div>
                  <div>
                    {providerHealth.deribit.ageMs !== null
                      ? `${providerHealth.deribit.ageMs} ms`
                      : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Grid Build Time</div>
                  <div>{surfaceBuildMs !== null ? `${surfaceBuildMs} ms` : '--'}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Cell Coverage</div>
                  <div className="text-[11px]">
                    Obs {surfaceGrid.observedCount} · Int {surfaceGrid.interpolatedCount} · Ext{' '}
                    {surfaceGrid.extrapolatedCount} · Miss {surfaceGrid.missingCount}
                  </div>
                </div>
              </div>

              <ThreeSurfaceCanvas
                grid={surfaceGrid}
                config={surfaceConfig}
                selectedOption={selectedOption}
                resetNonce={surfaceResetNonce}
              />

              {/* Surface Controls */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 text-[11px]">
                <label className="space-y-1">
                  <span className="block text-[10px] uppercase text-[var(--text-muted)]">
                    k Min ({surfaceConfig.kMin.toFixed(2)})
                  </span>
                  <input
                    type="range"
                    min={-0.8}
                    max={-0.15}
                    step={0.05}
                    value={surfaceConfig.kMin}
                    onChange={(e) => updateSurfaceConfig({ kMin: Number(e.target.value) })}
                    className="w-full accent-[var(--cyan-hyperiv)]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] uppercase text-[var(--text-muted)]">
                    k Max ({surfaceConfig.kMax.toFixed(2)})
                  </span>
                  <input
                    type="range"
                    min={0.15}
                    max={0.8}
                    step={0.05}
                    value={surfaceConfig.kMax}
                    onChange={(e) => updateSurfaceConfig({ kMax: Number(e.target.value) })}
                    className="w-full accent-[var(--cyan-hyperiv)]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] uppercase text-[var(--text-muted)]">
                    t Min ({surfaceConfig.tMin.toFixed(2)}y)
                  </span>
                  <input
                    type="range"
                    min={0.01}
                    max={0.15}
                    step={0.01}
                    value={surfaceConfig.tMin}
                    onChange={(e) => updateSurfaceConfig({ tMin: Number(e.target.value) })}
                    className="w-full accent-[var(--cyan-hyperiv)]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] uppercase text-[var(--text-muted)]">
                    t Max ({surfaceConfig.tMax.toFixed(2)}y)
                  </span>
                  <input
                    type="range"
                    min={0.35}
                    max={1.5}
                    step={0.05}
                    value={surfaceConfig.tMax}
                    onChange={(e) => updateSurfaceConfig({ tMax: Number(e.target.value) })}
                    className="w-full accent-[var(--cyan-hyperiv)]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] uppercase text-[var(--text-muted)]">
                    Opacity ({Math.round(surfaceConfig.opacity * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.25}
                    max={1}
                    step={0.05}
                    value={surfaceConfig.opacity}
                    onChange={(e) => updateSurfaceConfig({ opacity: Number(e.target.value) })}
                    className="w-full accent-[var(--cyan-hyperiv)]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] uppercase text-[var(--text-muted)]">
                    Interpolation
                  </span>
                  <select
                    value={surfaceConfig.interpolation}
                    onChange={(e) =>
                      updateSurfaceConfig({
                        interpolation: e.target.value as InterpolationMode,
                      })
                    }
                    className="w-full rounded border border-[var(--border)] bg-[var(--bg-panel)] px-1.5 py-1 text-[11px] font-mono-num"
                  >
                    <option value="BILINEAR">Inverse-Dist / Bilinear</option>
                    <option value="NEAREST">Nearest Observed</option>
                  </select>
                </label>

                <div className="flex flex-col justify-center gap-1.5">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={surfaceConfig.wireframe}
                      onChange={(e) => updateSurfaceConfig({ wireframe: e.target.checked })}
                      className="accent-[var(--cyan-hyperiv)]"
                    />
                    <span>Wireframe</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={surfaceConfig.showReferences}
                      onChange={(e) =>
                        updateSurfaceConfig({ showReferences: e.target.checked })
                      }
                      className="accent-[var(--cyan-hyperiv)]"
                    />
                    <span>Observed Markers</span>
                  </label>
                </div>
              </div>
            </div>
          </WorkspacePanel>
        );

      case 'reference-set':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="hyperiv"
            title={`Observed Deribit Surface Quotes (${validObs.length} Valid ${surfaceConfig.underlyingFilter} Observations)`}
            subtitle="9-Reference Neural Calibration: UNAVAILABLE (No HyperIV Model Endpoint Connected)"
            defaultWide
            headerRight={
              <StatusBadge label="9-REF CALIBRATION UNAVAILABLE" tone="muted" compact />
            }
          >
            <div className="mb-2 rounded border border-[var(--amber-warning)]/40 bg-[var(--amber-muted)] px-3 py-1.5 text-xs text-[var(--text-primary)]">
              <strong>Neural Set-Embedding Calibration:</strong> {UNAVAILABLE_PUBLIC_LABEL}. Below are real live Deribit {surfaceConfig.underlyingFilter} option observations driving the surface grid.
            </div>
            <div className="overflow-x-auto max-h-64 overflow-y-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-[var(--bg-base)]">
                  <tr className="border-b border-[var(--border)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-1.5 px-2">Contract</th>
                    <th className="py-1.5 px-2">Type</th>
                    <th className="py-1.5 px-2 text-right">k = log(K/F)</th>
                    <th className="py-1.5 px-2 text-right">Maturity (y)</th>
                    <th className="py-1.5 px-2 text-right">Mark IV</th>
                    <th className="py-1.5 px-2 text-right">Bid/Ask Spread</th>
                    <th className="py-1.5 px-2">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {validObs.slice(0, 40).map((obs) => (
                    <tr
                      key={obs.instrumentName}
                      onClick={() => selectSymbol(obs.instrumentName)}
                      className={`border-b border-[var(--border-subtle)] cursor-pointer ${
                        obs.instrumentName === selectedSymbol
                          ? 'bg-[var(--bg-row-selected)] border-l-2 border-l-[var(--cyan-hyperiv)]'
                          : 'hover:bg-[var(--bg-row-hover)]'
                      }`}
                    >
                      <td className="py-1.5 px-2 font-mono-num font-semibold text-[var(--cyan-hyperiv)]">
                        {obs.instrumentName}
                      </td>
                      <td className="py-1.5 px-2 font-mono-num uppercase">{obs.optionType}</td>
                      <td className="py-1.5 px-2 font-mono-num text-right">
                        {obs.logMoneyness !== undefined
                          ? `${obs.logMoneyness >= 0 ? '+' : ''}${obs.logMoneyness.toFixed(3)}`
                          : '--'}
                      </td>
                      <td className="py-1.5 px-2 font-mono-num text-right">
                        {obs.maturityYears.toFixed(3)}y
                      </td>
                      <td className="py-1.5 px-2 font-mono-num text-right">
                        {obs.impliedVolatility !== undefined
                          ? formatPct(obs.impliedVolatility, 1)
                          : '--'}
                      </td>
                      <td className="py-1.5 px-2 font-mono-num text-right">
                        {obs.bidAskSpreadBps !== undefined ? `${obs.bidAskSpreadBps} bps` : '--'}
                      </td>
                      <td className="py-1.5 px-2">
                        <StatusBadge label="DERIBIT OBSERVED" tone="normal" compact />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </WorkspacePanel>
        );

      case 'surface-verification':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="hyperiv"
            title="Approximate Market-Surface Checks & Coverage"
            subtitle="Computed strictly from real Deribit observations"
            defaultWide
          >
            <VerificationPanels grid={surfaceGrid} />
          </WorkspacePanel>
        );

      default:
        return null;
    }
  };

  return (
    <DataStateGate moduleTitle="HyperIV Volatility Surface Studio">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Volatility Surface Studio — Observed &amp; Interpolated Market IV
            </h1>
            <p className="text-[11px] text-[var(--text-muted)]">
              LIVE PUBLIC MARKET DATA — READ ONLY · Active contract:{' '}
              <span className="font-mono-num text-[var(--cyan-hyperiv)]">
                {selectedSymbol || '--'}
              </span>
            </p>
          </div>
          {anyCollapsed && (
            <button
              type="button"
              onClick={() => restoreAllPanels('hyperiv')}
              className="inline-flex items-center gap-1 rounded border border-[var(--cyan-hyperiv)]/50 bg-[var(--cyan-muted)] px-2.5 py-1 text-[11px] text-[var(--cyan-hyperiv)]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Restore Collapsed Panels</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {panelOrder.map((id) => renderPanel(id))}
        </div>
      </div>
    </DataStateGate>
  );
}
