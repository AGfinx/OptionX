'use client';

import dynamic from 'next/dynamic';
import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { formatPct, formatTimestampTime } from '@/lib/formatters';
import type { InterpolationMode, ReferenceStatus } from '@/lib/schemas/cockpit';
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
        Loading HyperIV WebGL Surface...
      </div>
    ),
  }
);

export function HyperIvStudioView() {
  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const straddles = useCockpitStore((s) => s.straddles);
  const references = useCockpitStore((s) => s.references);
  const surfaceConfig = useCockpitStore((s) => s.surfaceConfig);
  const surfaceStatus = useCockpitStore((s) => s.surfaceStatus);
  const surfaceFreshnessMs = useCockpitStore((s) => s.surfaceFreshnessMs);
  const surfaceCpuMs = useCockpitStore((s) => s.surfaceCpuMs);
  const surfaceModelVersion = useCockpitStore((s) => s.surfaceModelVersion);
  const surfaceCalibrationTimestamp = useCockpitStore((s) => s.surfaceCalibrationTimestamp);
  const surfaceGrid = useCockpitStore((s) => s.surfaceGrid);
  const surfaceResetNonce = useCockpitStore((s) => s.surfaceResetNonce);
  const injectButterflyViolation = useCockpitStore((s) => s.injectButterflyViolation);

  const updateSurfaceConfig = useCockpitStore((s) => s.updateSurfaceConfig);
  const resetSurfaceView = useCockpitStore((s) => s.resetSurfaceView);
  const setReferenceStatus = useCockpitStore((s) => s.setReferenceStatus);
  const restoreAllReferences = useCockpitStore((s) => s.restoreAllReferences);
  const toggleButterflyViolation = useCockpitStore((s) => s.toggleButterflyViolation);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const selectedPosition = straddles.find((s) => s.symbol === selectedSymbol) ?? straddles[0];
  const presentCount = references.filter((r) => r.status === 'PRESENT').length;

  const statusTone =
    surfaceStatus === '9/9 REFERENCES'
      ? 'normal'
      : surfaceStatus === 'CALIBRATION BLOCKED'
        ? 'breach'
        : 'warning';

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
            title="HyperIV 3D Implied Volatility Surface"
            subtitle="Set Embedding (9 Refs) + Surface Network (<2 ms CPU target)"
            critical
            defaultWide
            headerRight={
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <StatusBadge label={surfaceStatus} tone={statusTone} compact />
                <button
                  type="button"
                  onClick={toggleButterflyViolation}
                  className={`rounded border px-2 py-0.5 ${
                    injectButterflyViolation
                      ? 'border-[var(--red-risk)] bg-[var(--red-muted)] text-[var(--red-risk)]'
                      : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)]'
                  }`}
                >
                  {injectButterflyViolation ? 'Clear Arb Anomaly' : 'Inject Butterfly Anomaly'}
                </button>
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
                {surfaceStatus} · CPU {surfaceCpuMs.toFixed(2)} ms · {surfaceModelVersion}
              </span>
            }
          >
            <div className="space-y-3">
              {/* Calibration Metadata Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded border border-[var(--border)] bg-[var(--bg-base)] p-2 text-xs font-mono-num">
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Model Version</div>
                  <div className="text-[var(--cyan-hyperiv)]">{surfaceModelVersion}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Calibrated At</div>
                  <div>{formatTimestampTime(surfaceCalibrationTimestamp)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Data Freshness</div>
                  <div>{surfaceFreshnessMs} ms</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">CPU Surface Latency</div>
                  <div className="text-[var(--green-profit)]">
                    {surfaceCpuMs.toFixed(2)} ms (target &lt;2 ms)
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Calibration State</div>
                  <StatusBadge label={surfaceStatus} tone={statusTone} compact />
                </div>
              </div>

              <ThreeSurfaceCanvas
                grid={surfaceGrid}
                config={surfaceConfig}
                references={references}
                selectedPosition={selectedPosition}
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
                    min={-0.6}
                    max={-0.15}
                    step={0.05}
                    value={surfaceConfig.kMin}
                    onChange={(e) =>
                      updateSurfaceConfig({ kMin: Number(e.target.value) })
                    }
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
                    max={0.6}
                    step={0.05}
                    value={surfaceConfig.kMax}
                    onChange={(e) =>
                      updateSurfaceConfig({ kMax: Number(e.target.value) })
                    }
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
                    onChange={(e) =>
                      updateSurfaceConfig({ tMin: Number(e.target.value) })
                    }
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
                    onChange={(e) =>
                      updateSurfaceConfig({ tMax: Number(e.target.value) })
                    }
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
                    onChange={(e) =>
                      updateSurfaceConfig({ opacity: Number(e.target.value) })
                    }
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
                    <option value="SURFACE_NET">Surface Network</option>
                    <option value="BILINEAR">Bilinear Baseline</option>
                    <option value="CUBIC_SPLINE">Cubic Spline</option>
                  </select>
                </label>

                <div className="flex flex-col justify-center gap-1.5">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={surfaceConfig.wireframe}
                      onChange={(e) =>
                        updateSurfaceConfig({ wireframe: e.target.checked })
                      }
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
                    <span>9-Ref Markers</span>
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
            title="9-Reference Set Embedding Network"
            subtitle={`Permutation-Invariant Encoder (${presentCount}/9 Present)`}
            defaultWide
            headerRight={
              <button
                type="button"
                onClick={restoreAllReferences}
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[11px] hover:border-[var(--green-profit)]"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Restore 9/9 References</span>
              </button>
            }
          >
            {surfaceStatus === 'CALIBRATION BLOCKED' && (
              <div
                role="alert"
                className="mb-2 flex items-center gap-2 rounded border border-[var(--red-risk)]/60 bg-[var(--red-muted)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <AlertTriangle className="h-4 w-4 text-[var(--red-risk)]" aria-hidden="true" />
                <span>
                  <strong>CALIBRATION BLOCKED:</strong> Fewer than 8/9 reference contracts are present. Action checklists will block simulated trading actions.
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--bg-base)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-1.5 px-2">#</th>
                    <th className="py-1.5 px-2">Reference Contract</th>
                    <th className="py-1.5 px-2 text-right">k = log(K/F)</th>
                    <th className="py-1.5 px-2 text-right">Maturity</th>
                    <th className="py-1.5 px-2 text-right">IV</th>
                    <th className="py-1.5 px-2 text-right">Set Weight</th>
                    <th className="py-1.5 px-2 text-right">Age</th>
                    <th className="py-1.5 px-2">Status</th>
                    <th className="py-1.5 px-2">Sim Status Toggle</th>
                  </tr>
                </thead>
                <tbody>
                  {references.map((ref) => {
                    const isLinked = ref.symbol === selectedSymbol;
                    return (
                      <tr
                        key={ref.index}
                        onClick={() => {
                          if (straddles.some((s) => s.symbol === ref.symbol)) {
                            selectSymbol(ref.symbol);
                          }
                        }}
                        className={`border-b border-[var(--border-subtle)] cursor-pointer ${
                          isLinked
                            ? 'bg-[var(--bg-row-selected)] border-l-2 border-l-[var(--cyan-hyperiv)]'
                            : 'hover:bg-[var(--bg-row-hover)]'
                        }`}
                      >
                        <td className="py-1.5 px-2 font-mono-num text-[var(--text-muted)]">
                          R{ref.index}
                        </td>
                        <td className="py-1.5 px-2 font-mono-num font-semibold text-[var(--cyan-hyperiv)]">
                          {ref.symbol}
                        </td>
                        <td className="py-1.5 px-2 font-mono-num text-right">
                          {ref.logMoneyness >= 0 ? '+' : ''}
                          {ref.logMoneyness.toFixed(3)}
                        </td>
                        <td className="py-1.5 px-2 font-mono-num text-right">
                          {ref.maturityDays}D
                        </td>
                        <td className="py-1.5 px-2 font-mono-num text-right">
                          {formatPct(ref.iv, 1)}
                        </td>
                        <td className="py-1.5 px-2 font-mono-num text-right">
                          {ref.embeddingWeight.toFixed(3)}
                        </td>
                        <td className="py-1.5 px-2 font-mono-num text-right">
                          {ref.ageMs} ms
                        </td>
                        <td className="py-1.5 px-2">
                          <StatusBadge
                            label={ref.status}
                            tone={
                              ref.status === 'PRESENT'
                                ? 'normal'
                                : ref.status === 'STALE'
                                  ? 'warning'
                                  : 'breach'
                            }
                            compact
                          />
                        </td>
                        <td
                          className="py-1.5 px-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <select
                            value={ref.status}
                            aria-label={`Simulate status for reference ${ref.symbol}`}
                            onChange={(e) =>
                              setReferenceStatus(ref.index, e.target.value as ReferenceStatus)
                            }
                            className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-1.5 py-0.5 text-[11px] font-mono-num"
                          >
                            <option value="PRESENT">PRESENT</option>
                            <option value="STALE">STALE</option>
                            <option value="MISSING">MISSING</option>
                            <option value="REJECTED">REJECTED</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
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
            title="No-Arbitrage & Residual Verification"
            subtitle="Calendar Spread, Butterfly Density, and MAE Heatmap"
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
              HyperIV Volatility Surface Studio
            </h1>
            <p className="text-[11px] text-[var(--text-muted)]">
              Permutation-invariant 9-reference Set Embedding + compact Surface Network · Active contract:{' '}
              <span className="font-mono-num text-[var(--cyan-hyperiv)]">{selectedSymbol}</span>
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
