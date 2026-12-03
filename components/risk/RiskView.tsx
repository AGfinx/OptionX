'use client';

import React, { useMemo, useState } from 'react';
import { RotateCcw, ShieldAlert } from 'lucide-react';
import { computeStressMatrix } from '@/lib/calculations';
import {
  formatPct,
  formatSignedUsd,
  formatTimestampTime,
  formatUsd,
} from '@/lib/formatters';
import type { StressCell } from '@/lib/schemas/cockpit';
import { useCockpitStore } from '@/state/useCockpitStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';

export function RiskView() {
  const straddles = useCockpitStore((s) => s.straddles);
  const risk = useCockpitStore((s) => s.risk);
  const isHalted = useCockpitStore((s) => s.isHalted);
  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const simulateDrawdownBreach = useCockpitStore((s) => s.simulateDrawdownBreach);
  const clearSimulatedBreach = useCockpitStore((s) => s.clearSimulatedBreach);
  const openSimulatedAction = useCockpitStore((s) => s.openSimulatedAction);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const stress = useMemo(
    () =>
      computeStressMatrix(
        straddles,
        risk.portfolioNetValue,
        risk.contingencyMargin
      ),
    [straddles, risk.portfolioNetValue, risk.contingencyMargin]
  );

  const [inspectedCell, setInspectedCell] = useState<StressCell | null>(null);

  const activeCell =
    inspectedCell ??
    stress.cells.find((c) => c.isMaxLoss) ??
    stress.cells[0] ??
    null;

  const panelOrder = layout.panelOrder.risk;
  const anyCollapsed = panelOrder.some((id) => layout.collapsedPanels[id]);

  const cbTone = isHalted
    ? 'halted'
    : risk.thresholdState === 'breach'
      ? 'breach'
      : risk.thresholdState === 'warning'
        ? 'warning'
        : 'normal';

  const cbLabel = isHalted
    ? 'HALTED'
    : risk.thresholdState === 'breach'
      ? 'BREACH'
      : risk.thresholdState === 'warning'
        ? 'DEGRADED'
        : 'NORMAL';

  const renderPanel = (id: string) => {
    switch (id) {
      case 'margin-formulas':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="risk"
            title="Margin Methodology & Strict Limits"
            subtitle="ML = min(L(X, sigma)) · Strict 50% Cash Cap"
            critical
            statusStrip={
              <span className="font-mono-num">
                ML {formatUsd(stress.maxLossUsd)} · Maint {formatUsd(risk.maintenanceMargin)} · Cash Ratio {formatPct(risk.cashMarginRatio, 1)}
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="rounded border border-[var(--cyan-hyperiv)]/40 bg-[var(--bg-base)] p-3 font-mono-num space-y-1">
                <div className="text-[var(--cyan-hyperiv)] font-semibold">
                  ML = min(L(X, sigma)) across all scenarios
                </div>
                <div className="text-[var(--text-primary)] font-semibold">
                  Maintenance Margin = |ML| + Contingency
                </div>
                <div className="text-[11px] text-[var(--text-muted)] pt-1">
                  = |{formatUsd(stress.maxLossUsd)}| + {formatUsd(risk.contingencyMargin)} ={' '}
                  <strong className="text-[var(--text-primary)]">
                    {formatUsd(Math.abs(stress.maxLossUsd) + risk.contingencyMargin)}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono-num">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Maximum Loss (ML)
                  </div>
                  <div className="text-[var(--red-risk)] font-semibold mt-0.5">
                    {formatUsd(stress.maxLossUsd)}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    Spot {stress.maxLossPriceShock > 0 ? '+' : ''}
                    {stress.maxLossPriceShock}% / Vol {stress.maxLossVolShock > 0 ? '+' : ''}
                    {stress.maxLossVolShock}%
                  </div>
                </div>

                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Contingency Margin
                  </div>
                  <div className="text-[var(--amber-warning)] font-semibold mt-0.5">
                    {formatUsd(risk.contingencyMargin)}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    Net-short &amp; tail buffer
                  </div>
                </div>

                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Cash-Margin Ratio
                  </div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      risk.cashMarginRatio >= 0.5
                        ? 'text-[var(--red-risk)]'
                        : 'text-[var(--cyan-hyperiv)]'
                    }`}
                  >
                    {formatPct(risk.cashMarginRatio, 2)}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    Strict threshold: 50.0%
                  </div>
                </div>

                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    De-Leveraging Threshold
                  </div>
                  <div className="mt-0.5">{formatPct(risk.deleverageThreshold, 1)}</div>
                </div>

                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Max Drawdown Limit
                  </div>
                  <div className="mt-0.5">{formatPct(risk.maxDrawdownLimit, 2)}</div>
                </div>

                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Current Drawdown
                  </div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      risk.drawdown >= 0.05
                        ? 'text-[var(--red-risk)]'
                        : 'text-[var(--green-profit)]'
                    }`}
                  >
                    {formatPct(risk.drawdown, 2)} / 5.00%
                  </div>
                </div>
              </div>
            </div>
          </WorkspacePanel>
        );

      case 'circuit-breaker-card':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="risk"
            title="Drawdown Circuit Breaker & Controls"
            subtitle="5% Breach Trigger Threshold · Manual & Automated Envelope"
            critical
            statusStrip={
              <span className="font-mono-num">
                Breaker: {cbLabel} · Drawdown {formatPct(risk.drawdown, 2)} / 5.00%
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--bg-base)] p-3">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    Circuit-Breaker State
                  </div>
                  <StatusBadge label={cbLabel} tone={cbTone} />
                </div>
                <div className="font-mono-num text-right">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    Last Updated
                  </div>
                  <div>{formatTimestampTime(risk.lastUpdated)}</div>
                </div>
              </div>

              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2.5 space-y-1">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  Trigger Reason / Status Detail
                </div>
                <div className="font-mono-num text-[var(--text-primary)]">
                  {risk.triggerReason}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={simulateDrawdownBreach}
                  className="rounded border border-[var(--red-risk)]/60 bg-[var(--red-muted)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--red-risk)]"
                >
                  Simulate 5% Drawdown Breach
                </button>
                <button
                  type="button"
                  onClick={clearSimulatedBreach}
                  className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-2.5 py-1.5 text-[11px] hover:border-[var(--green-profit)]"
                >
                  Reset Drawdown Simulation
                </button>
                <button
                  type="button"
                  onClick={() => openSimulatedAction('SIMULATE_HEDGE', selectedSymbol)}
                  className="rounded border border-[var(--cyan-hyperiv)]/50 bg-[var(--cyan-muted)] px-2.5 py-1.5 text-[11px] text-[var(--cyan-hyperiv)]"
                >
                  Prepare Sim Hedge ({selectedSymbol})
                </button>
              </div>
            </div>
          </WorkspacePanel>
        );

      case 'stress-matrix':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="risk"
            title="2D Portfolio Stress Matrix (Spot -15%..+15% × Vol -30%..+45%)"
            subtitle="Click any scenario cell to inspect stressed PnL and margin impact"
            critical
            defaultWide
            headerRight={
              activeCell && (
                <div className="font-mono-num text-[11px] flex items-center gap-2">
                  <span className="text-[var(--text-muted)]">Selected Scenario:</span>
                  <span className="text-[var(--cyan-hyperiv)]">
                    Spot {activeCell.priceShockPct > 0 ? '+' : ''}
                    {activeCell.priceShockPct}% / Vol {activeCell.volShockPct > 0 ? '+' : ''}
                    {activeCell.volShockPct}%
                  </span>
                  <span
                    className={
                      activeCell.pnlUsd >= 0
                        ? 'text-[var(--green-profit)]'
                        : 'text-[var(--red-risk)]'
                    }
                  >
                    PnL {formatSignedUsd(activeCell.pnlUsd, true)}
                  </span>
                  <span>Margin {formatUsd(activeCell.marginImpactUsd, true)}</span>
                </div>
              )
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-center font-mono-num text-[11px]">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--bg-base)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-1.5 px-2 text-left">Vol \ Spot</th>
                    {stress.priceShocks.map((p) => (
                      <th key={p} className="py-1.5 px-2">
                        {p > 0 ? `+${p}%` : `${p}%`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {stress.volShocks.map((v) => (
                    <tr key={v} className="border-b border-[var(--border-subtle)]">
                      <td className="py-1.5 px-2 text-left font-semibold bg-[var(--bg-base)] text-[var(--text-muted)]">
                        {v > 0 ? `+${v}%` : `${v}%`}
                      </td>
                      {stress.priceShocks.map((p) => {
                        const cell = stress.cells.find(
                          (c) => c.priceShockPct === p && c.volShockPct === v
                        );
                        if (!cell) return <td key={p} />;
                        const isSelected =
                          activeCell?.priceShockPct === p && activeCell?.volShockPct === v;
                        const bgClass = cell.isMaxLoss
                          ? 'bg-[var(--red-risk)]/35 border border-[var(--red-risk)] text-white font-bold'
                          : cell.pnlUsd >= 0
                            ? 'bg-[var(--green-muted)] text-[var(--green-profit)]'
                            : cell.pnlUsd < -250_000
                              ? 'bg-[var(--red-muted)] text-[var(--red-risk)]'
                              : 'bg-[var(--amber-muted)] text-[var(--amber-warning)]';

                        return (
                          <td key={p} className="p-0.5">
                            <button
                              type="button"
                              onClick={() => setInspectedCell(cell)}
                              title={`Spot ${p}% / Vol ${v}% | PnL ${formatUsd(cell.pnlUsd)} | Margin ${formatUsd(cell.marginImpactUsd)}`}
                              className={`w-full rounded px-1.5 py-1.5 ${bgClass} ${
                                isSelected ? 'ring-2 ring-[var(--cyan-hyperiv)]' : ''
                              }`}
                            >
                              <div>{formatSignedUsd(cell.pnlUsd, true)}</div>
                              {cell.isMaxLoss && (
                                <div className="text-[9px] uppercase tracking-wider">ML</div>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </WorkspacePanel>
        );

      default:
        return null;
    }
  };

  return (
    <DataStateGate moduleTitle="Portfolio Margin and Risk Management">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <div>
              <h1 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                Portfolio Margin &amp; Tail-Risk Management
              </h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                Stress scenarios (-15%..+15% spot, -30%..+45% vol) · Strict 50% cash threshold &amp; 5% drawdown circuit breaker
              </p>
            </div>
          </div>
          {anyCollapsed && (
            <button
              type="button"
              onClick={() => restoreAllPanels('risk')}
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
