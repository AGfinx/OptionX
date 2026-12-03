'use client';

import React, { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { RotateCcw, Scale } from 'lucide-react';
import { buildModelComparison } from '@/lib/calculations';
import {
  formatNumber,
  formatPct,
  formatSignedVolPts,
  formatTimestampTime,
  formatUsd,
} from '@/lib/formatters';
import { useCockpitStore } from '@/state/useCockpitStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';

export function PricingView() {
  const router = useRouter();
  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const straddles = useCockpitStore((s) => s.straddles);
  const opportunities = useCockpitStore((s) => s.opportunities);
  const surfaceCalibrationTimestamp = useCockpitStore((s) => s.surfaceCalibrationTimestamp);
  const openSimulatedAction = useCockpitStore((s) => s.openSimulatedAction);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const selectedPosition = useMemo(
    () => straddles.find((s) => s.symbol === selectedSymbol) ?? straddles[0],
    [straddles, selectedSymbol]
  );

  const modelRows = useMemo(
    () =>
      selectedPosition
        ? buildModelComparison(selectedPosition, surfaceCalibrationTimestamp)
        : [],
    [selectedPosition, surfaceCalibrationTimestamp]
  );

  const densityRowClass =
    layout.tableDensity === 'compact'
      ? 'py-1.5 px-2 text-[11px]'
      : layout.tableDensity === 'comfortable'
        ? 'py-2.5 px-3 text-xs'
        : 'py-2 px-2.5 text-xs';

  const panelOrder = layout.panelOrder.pricing;
  const anyCollapsed = panelOrder.some((id) => layout.collapsedPanels[id]);

  const renderPanel = (id: string) => {
    switch (id) {
      case 'pricing-matrix':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="pricing"
            title={`Multi-Model Pricing Matrix — ${selectedSymbol}`}
            subtitle="Black-Scholes (Baseline) vs Universal LSTM vs PINN vs HyperIV"
            defaultWide
            statusStrip={
              <span className="font-mono-num">
                {selectedSymbol} · 4 Models Compared · HyperIV Conf 94%
              </span>
            }
          >
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 py-1.5">
                  <strong className="text-[var(--text-primary)]">Black-Scholes (BSM):</strong>{' '}
                  <span className="text-[var(--text-muted)]">
                    Analytical baseline only — not ground truth for fat-tailed crypto options.
                  </span>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 py-1.5">
                  <strong className="text-[var(--text-primary)]">Universal LSTM:</strong>{' '}
                  <span className="text-[var(--text-muted)]">
                    Captures intraday temporal volatility clustering &amp; sequence dependencies.
                  </span>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 py-1.5">
                  <strong className="text-[var(--cyan-hyperiv)]">PINN &amp; HyperIV:</strong>{' '}
                  <span className="text-[var(--text-muted)]">
                    PINN enforces static no-arbitrage PDE; HyperIV delivers &lt;2 ms 9-ref surface pricing.
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--bg-base)] text-[10px] uppercase text-[var(--text-muted)]">
                      <th className="py-1.5 px-2">Model</th>
                      <th className="py-1.5 px-2 text-right">Theo Price</th>
                      <th className="py-1.5 px-2 text-right">Model IV</th>
                      <th className="py-1.5 px-2 text-right">Delta</th>
                      <th className="py-1.5 px-2 text-right">Gamma</th>
                      <th className="py-1.5 px-2 text-right">Theta</th>
                      <th className="py-1.5 px-2 text-right">Vega</th>
                      <th className="py-1.5 px-2">Version</th>
                      <th className="py-1.5 px-2 text-right">Confidence</th>
                      <th className="py-1.5 px-2 text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {modelRows.map((row) => {
                      const isHyper = row.model === 'HyperIV';
                      return (
                        <tr
                          key={row.model}
                          className={`border-b border-[var(--border-subtle)] ${
                            isHyper ? 'bg-[var(--bg-row-selected)]' : 'hover:bg-[var(--bg-row-hover)]'
                          }`}
                        >
                          <td className={densityRowClass}>
                            <div
                              className={`font-semibold ${
                                isHyper ? 'text-[var(--cyan-hyperiv)]' : 'text-[var(--text-primary)]'
                              }`}
                            >
                              {row.model}
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)]">{row.roleNote}</div>
                          </td>
                          <td className={`${densityRowClass} font-mono-num text-right font-semibold`}>
                            {formatUsd(row.theoreticalPriceUsd)}
                          </td>
                          <td className={`${densityRowClass} font-mono-num text-right`}>
                            {formatPct(row.impliedVol, 2)}
                          </td>
                          <td className={`${densityRowClass} font-mono-num text-right`}>
                            {row.delta.toFixed(4)}
                          </td>
                          <td className={`${densityRowClass} font-mono-num text-right`}>
                            {row.gamma.toFixed(6)}
                          </td>
                          <td className={`${densityRowClass} font-mono-num text-right`}>
                            {formatNumber(row.theta, 2)}
                          </td>
                          <td className={`${densityRowClass} font-mono-num text-right`}>
                            {formatNumber(row.vega, 2)}
                          </td>
                          <td className={`${densityRowClass} font-mono-num text-[var(--text-muted)]`}>
                            {row.modelVersion}
                          </td>
                          <td className={`${densityRowClass} font-mono-num text-right`}>
                            <StatusBadge
                              label={formatPct(row.confidence, 0)}
                              tone={row.confidence >= 0.85 ? 'normal' : 'cyan'}
                              compact
                            />
                          </td>
                          <td className={`${densityRowClass} font-mono-num text-right text-[var(--text-muted)]`}>
                            {formatTimestampTime(row.timestamp)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </WorkspacePanel>
        );

      case 'opportunity-screener':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="pricing"
            title="IV / RV Dislocation Opportunity Screener"
            subtitle="All rows strictly SIMULATED / RESEARCH ONLY — click row to link context"
            critical
            defaultWide
            statusStrip={
              <span className="font-mono-num">
                {opportunities.length} Screened Opportunities (SIMULATED / RESEARCH ONLY)
              </span>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--bg-base)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-1.5 px-2">Contract</th>
                    <th className="py-1.5 px-2 text-right">IV</th>
                    <th className="py-1.5 px-2 text-right">Pred RV</th>
                    <th className="py-1.5 px-2 text-right">Discrepancy</th>
                    <th className="py-1.5 px-2">Dir</th>
                    <th className="py-1.5 px-2 text-right">Conf</th>
                    <th className="py-1.5 px-2 text-right">Edge</th>
                    <th className="py-1.5 px-2 text-right">Win Rate</th>
                    <th className="py-1.5 px-2 text-right">P/L Ratio</th>
                    <th className="py-1.5 px-2 text-right">Liq</th>
                    <th className="py-1.5 px-2 text-right">Tx+Slip</th>
                    <th className="py-1.5 px-2 text-right">Margin Impact</th>
                    <th className="py-1.5 px-2">Label</th>
                    <th className="py-1.5 px-2">Sim Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {opportunities.map((opp) => {
                    const isSelected = opp.contract === selectedSymbol;
                    return (
                      <tr
                        key={opp.id}
                        onClick={() => selectSymbol(opp.contract)}
                        className={`cursor-pointer border-b border-[var(--border-subtle)] ${
                          isSelected
                            ? 'bg-[var(--bg-row-selected)] border-l-2 border-l-[var(--cyan-hyperiv)]'
                            : 'hover:bg-[var(--bg-row-hover)]'
                        }`}
                      >
                        <td className={`${densityRowClass} font-mono-num font-semibold text-[var(--cyan-hyperiv)]`}>
                          {opp.contract}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {formatPct(opp.iv, 1)}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right text-[var(--text-muted)]`}>
                          {formatPct(opp.predictedRv, 1)}
                        </td>
                        <td
                          className={`${densityRowClass} font-mono-num text-right font-semibold ${
                            opp.discrepancy >= 0
                              ? 'text-[var(--green-profit)]'
                              : 'text-[var(--amber-warning)]'
                          }`}
                        >
                          {formatSignedVolPts(opp.discrepancy)}
                        </td>
                        <td className={densityRowClass}>
                          <StatusBadge
                            label={opp.direction}
                            tone={opp.direction === 'SHORT VOL' ? 'warning' : 'cyan'}
                            compact
                          />
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {formatPct(opp.confidence, 0)}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right text-[var(--green-profit)]`}>
                          +{opp.expectedEdgeBps} bps
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {formatPct(opp.winRate, 0)}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {opp.profitLossRatio.toFixed(2)}x
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {opp.liquidityScore}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right text-[var(--text-muted)]`}>
                          {(opp.transactionCostBps + opp.slippageBps).toFixed(1)} bps
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {formatUsd(opp.marginImpactUsd, true)}
                        </td>
                        <td className={densityRowClass}>
                          <StatusBadge label={opp.simulationTag} tone="cyan" compact />
                        </td>
                        <td
                          className={`${densityRowClass} space-x-1 whitespace-nowrap`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              selectSymbol(opp.contract);
                              openSimulatedAction('SIMULATE_HEDGE', opp.contract);
                            }}
                            className="rounded border border-[var(--cyan-hyperiv)]/50 px-1.5 py-0.5 text-[10px] text-[var(--cyan-hyperiv)]"
                          >
                            Sim Hedge
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              selectSymbol(opp.contract);
                              router.push('/risk');
                            }}
                            className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] hover:border-[var(--amber-warning)]"
                          >
                            Stress
                          </button>
                        </td>
                      </tr>
                    );
                  })}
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
    <DataStateGate moduleTitle="Pricing and Arbitrage Analytics">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <div>
              <h1 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                Pricing &amp; Volatility-Arbitrage Analytics
              </h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                Multi-model valuation (BSM baseline vs LSTM vs PINN vs HyperIV) &amp; research-only dislocation screener
              </p>
            </div>
          </div>
          {anyCollapsed && (
            <button
              type="button"
              onClick={() => restoreAllPanels('pricing')}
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
