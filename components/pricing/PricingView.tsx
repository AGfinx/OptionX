'use client';

import React, { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { RotateCcw, Scale } from 'lucide-react';
import { buildModelComparisonFromRealOption } from '@/lib/calculations';
import {
  formatNumber,
  formatPct,
  formatSignedVolPts,
  formatTimestampTime,
  formatUsd,
} from '@/lib/formatters';
import { useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';

export function PricingView() {
  const router = useRouter();
  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const options = useCockpitStore((s) => s.options);
  const underlyings = useCockpitStore((s) => s.underlyings);
  const rvEstimates = useCockpitStore((s) => s.rvEstimates);
  const riskFreeRate = useCockpitStore((s) => s.riskFreeRateAssumption);
  const setRiskFreeRate = useCockpitStore((s) => s.setRiskFreeRateAssumption);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);
  const setOrderPrefill = usePlatformStore((s) => s.setOrderPrefill);

  const selectedOption = useMemo(
    () => options.find((o) => o.instrumentName === selectedSymbol) ?? options[0],
    [options, selectedSymbol]
  );

  const spotForSelected =
    selectedOption?.underlying === 'ETH'
      ? underlyings.ETH?.price ?? underlyings.ETH_CG?.price
      : underlyings.BTC?.price ?? underlyings.BTC_CG?.price;

  const modelRows = useMemo(
    () =>
      buildModelComparisonFromRealOption(
        selectedOption,
        spotForSelected,
        riskFreeRate
      ),
    [selectedOption, spotForSelected, riskFreeRate]
  );

  const screenerRows = useMemo(() => {
    return options
      .filter((o) => o.impliedVolatility !== undefined)
      .map((o) => {
        const rv = rvEstimates[o.underlying]?.rv ?? null;
        const spread =
          o.impliedVolatility !== undefined && rv !== null
            ? o.impliedVolatility - rv
            : null;
        return { option: o, rv, spread };
      })
      .sort((a, b) => Math.abs(b.spread ?? 0) - Math.abs(a.spread ?? 0))
      .slice(0, 35);
  }, [options, rvEstimates]);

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
            title={`Pricing Matrix — ${selectedOption?.instrumentName ?? 'No Contract Selected'}`}
            subtitle="Real BSM Analytical Baseline vs Disconnected Neural Models"
            defaultWide
            headerRight={
              <label className="flex items-center gap-1.5 text-[11px] font-mono-num">
                <span className="text-[var(--text-muted)]">Rate r:</span>
                <select
                  aria-label="Risk-free rate assumption"
                  value={riskFreeRate}
                  onChange={(e) => setRiskFreeRate(Number(e.target.value))}
                  className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-1.5 py-0.5 text-[11px]"
                >
                  <option value={0}>0.0% (Deribit Inverse)</option>
                  <option value={0.04}>4.0%</option>
                  <option value={0.05}>5.0%</option>
                </select>
              </label>
            }
          >
            <div className="space-y-2.5">
              {selectedOption && (
                <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-3 py-2 text-[11px] font-mono-num flex flex-wrap items-center justify-between gap-2">
                  <span>
                    BSM Inputs: Spot/Fwd{' '}
                    <strong>
                      {formatUsd(
                        selectedOption.forwardPrice ?? spotForSelected ?? 0
                      )}
                    </strong>{' '}
                    · Strike <strong>{selectedOption.strike.toLocaleString()}</strong> · T{' '}
                    <strong>{selectedOption.maturityYears.toFixed(4)}y</strong> · Observed IV{' '}
                    <strong>
                      {selectedOption.impliedVolatility !== undefined
                        ? formatPct(selectedOption.impliedVolatility, 2)
                        : 'N/A'}
                    </strong>{' '}
                    · r={(riskFreeRate * 100).toFixed(1)}%
                  </span>
                  <span>
                    Deribit Mark ($):{' '}
                    <strong className="text-[var(--cyan-hyperiv)]">
                      {selectedOption.markUsd !== undefined
                        ? formatUsd(selectedOption.markUsd)
                        : 'N/A'}
                    </strong>
                  </span>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--bg-base)] text-[10px] uppercase text-[var(--text-muted)]">
                      <th className="py-1.5 px-2">Model</th>
                      <th className="py-1.5 px-2 text-right">Theo Price ($)</th>
                      <th className="py-1.5 px-2 text-right">IV</th>
                      <th className="py-1.5 px-2 text-right">Delta</th>
                      <th className="py-1.5 px-2 text-right">Gamma</th>
                      <th className="py-1.5 px-2 text-right">Theta</th>
                      <th className="py-1.5 px-2 text-right">Vega</th>
                      <th className="py-1.5 px-2">Status / Version</th>
                      <th className="py-1.5 px-2 text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {modelRows.map((row) => (
                      <tr
                        key={row.model}
                        className={`border-b border-[var(--border-subtle)] ${
                          row.available
                            ? 'bg-[var(--bg-row-selected)]'
                            : 'opacity-75 hover:bg-[var(--bg-row-hover)]'
                        }`}
                      >
                        <td className={densityRowClass}>
                          <div
                            className={`font-semibold ${
                              row.available
                                ? 'text-[var(--cyan-hyperiv)]'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {row.model}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            {row.roleNote}
                          </div>
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right font-semibold`}>
                          {row.theoreticalPriceUsd !== null
                            ? formatUsd(row.theoreticalPriceUsd)
                            : 'NOT CONNECTED'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {row.impliedVol !== null ? formatPct(row.impliedVol, 2) : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {row.delta !== null ? row.delta.toFixed(4) : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {row.gamma !== null ? row.gamma.toFixed(6) : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {row.theta !== null ? formatNumber(row.theta, 2) : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {row.vega !== null ? formatNumber(row.vega, 2) : '--'}
                        </td>
                        <td className={densityRowClass}>
                          <StatusBadge
                            label={row.available ? row.modelVersion : 'NOT CONNECTED'}
                            tone={row.available ? 'normal' : 'muted'}
                            compact
                          />
                        </td>
                        <td
                          className={`${densityRowClass} font-mono-num text-right text-[var(--text-muted)]`}
                        >
                          {row.timestamp ? formatTimestampTime(row.timestamp) : '--'}
                        </td>
                      </tr>
                    ))}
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
            title="Public IV / Derived RV Screener (Read-Only)"
            subtitle="Ranked by real |Deribit IV - Derived RV| · Win Rate, Edge & Margin Impact Unavailable"
            critical
            defaultWide
          >
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-[var(--bg-base)]">
                  <tr className="border-b border-[var(--border)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-1.5 px-2">Contract</th>
                    <th className="py-1.5 px-2 text-right">Deribit IV</th>
                    <th className="py-1.5 px-2 text-right">Derived RV</th>
                    <th className="py-1.5 px-2 text-right">IV/RV Spread</th>
                    <th className="py-1.5 px-2 text-right">Bid/Ask Spread</th>
                    <th className="py-1.5 px-2 text-right">OI</th>
                    <th className="py-1.5 px-2 text-right">24h Vol</th>
                    <th className="py-1.5 px-2">Confidence / Win Rate / P-L</th>
                    <th className="py-1.5 px-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {screenerRows.map(({ option, rv, spread }) => {
                    const isSelected = option.instrumentName === selectedSymbol;
                    return (
                      <tr
                        key={option.instrumentName}
                        onClick={() => selectSymbol(option.instrumentName)}
                        className={`cursor-pointer border-b border-[var(--border-subtle)] ${
                          isSelected
                            ? 'bg-[var(--bg-row-selected)] border-l-2 border-l-[var(--cyan-hyperiv)]'
                            : 'hover:bg-[var(--bg-row-hover)]'
                        }`}
                      >
                        <td
                          className={`${densityRowClass} font-mono-num font-semibold text-[var(--cyan-hyperiv)]`}
                        >
                          {option.instrumentName}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {option.impliedVolatility !== undefined
                            ? formatPct(option.impliedVolatility, 1)
                            : '--'}
                        </td>
                        <td
                          className={`${densityRowClass} font-mono-num text-right text-[var(--text-muted)]`}
                        >
                          {rv !== null ? formatPct(rv, 1) : 'N/A'}
                        </td>
                        <td
                          className={`${densityRowClass} font-mono-num text-right font-semibold ${
                            spread === null
                              ? 'text-[var(--text-muted)]'
                              : spread >= 0
                                ? 'text-[var(--green-profit)]'
                                : 'text-[var(--amber-warning)]'
                          }`}
                        >
                          {spread !== null ? formatSignedVolPts(spread) : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {option.bidAskSpreadBps !== undefined
                            ? `${option.bidAskSpreadBps} bps`
                            : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {option.openInterest !== undefined
                            ? option.openInterest.toFixed(1)
                            : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {option.volume24h !== undefined ? option.volume24h.toFixed(1) : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-[var(--text-muted)]`}>
                          UNAVAILABLE (NO MODEL/EXEC)
                        </td>
                        <td
                          className={`${densityRowClass} space-x-1 whitespace-nowrap`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              selectSymbol(option.instrumentName);
                              setOrderPrefill({
                                instrument: option.instrumentName,
                                side: (spread ?? 0) >= 0 ? 'SELL' : 'BUY',
                                quantity: 1,
                                orderType: 'LIMIT',
                                strategyTag: 'pricing-screener',
                              });
                              router.push('/');
                            }}
                            className="rounded border border-[var(--cyan-hyperiv)]/50 px-1.5 py-0.5 text-[10px] text-[var(--cyan-hyperiv)]"
                          >
                            Paper Trade
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              selectSymbol(option.instrumentName);
                              router.push('/hyperiv');
                            }}
                            className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] hover:border-[var(--cyan-hyperiv)]"
                          >
                            Surface
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              selectSymbol(option.instrumentName);
                              router.push('/risk');
                            }}
                            className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] hover:border-[var(--amber-warning)]"
                          >
                            Hyp. Stress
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
                Pricing &amp; IV/RV Screener — Live Public Inputs
              </h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                LIVE PUBLIC MARKET DATA — READ ONLY · Real BSM analytical pricing vs disconnected neural models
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
