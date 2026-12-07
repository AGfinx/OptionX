'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, RotateCcw, Star } from 'lucide-react';
import {
  formatPct,
  formatSignedUsd,
  formatSignedVolPts,
  formatTimestampTime,
  formatUsd,
} from '@/lib/formatters';
import { UNAVAILABLE_PUBLIC_LABEL } from '@/lib/schemas/cockpit';
import { useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';
import { InstrumentWorkbench } from '@/components/telemetry/InstrumentWorkbench';

export function DashboardView() {
  const router = useRouter();
  const [underlyingFilter, setUnderlyingFilter] = useState<'ALL' | 'BTC' | 'ETH'>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'call' | 'put'>('ALL');
  const [watchFilter, setWatchFilter] = useState<'ALL' | 'FAVORITES' | 'RECENTS'>('ALL');

  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const favoriteSymbols = useCockpitStore((s) => s.favoriteSymbols);
  const recentSymbols = useCockpitStore((s) => s.recentSymbols);
  const toggleFavoriteSymbol = useCockpitStore((s) => s.toggleFavoriteSymbol);
  const symbolSearchQuery = useCockpitStore((s) => s.symbolSearchQuery);
  const options = useCockpitStore((s) => s.options);
  const underlyings = useCockpitStore((s) => s.underlyings);
  const rvEstimates = useCockpitStore((s) => s.rvEstimates);
  const providerHealth = useCockpitStore((s) => s.providerHealth);
  const surfaceGrid = useCockpitStore((s) => s.surfaceGrid);
  const surfaceBuildMs = useCockpitStore((s) => s.surfaceBuildMs);
  const alerts = useCockpitStore((s) => s.alerts);
  const acknowledgeAlert = useCockpitStore((s) => s.acknowledgeAlert);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const account = usePlatformStore((s) => s.account);
  const orders = usePlatformStore((s) => s.orders);
  const positions = usePlatformStore((s) => s.positions);
  const lastBackendSyncAt = usePlatformStore((s) => s.lastBackendSyncAt);

  const selectedOption = useMemo(
    () => options.find((o) => o.instrumentName === selectedSymbol) ?? options[0],
    [options, selectedSymbol]
  );

  const filteredOptions = useMemo(() => {
    const q = symbolSearchQuery.trim().toLowerCase();
    return options
      .filter((o) => {
        if (underlyingFilter !== 'ALL' && o.underlying !== underlyingFilter) return false;
        if (typeFilter !== 'ALL' && o.optionType !== typeFilter) return false;
        if (watchFilter === 'FAVORITES' && !favoriteSymbols.includes(o.instrumentName)) {
          return false;
        }
        if (watchFilter === 'RECENTS' && !recentSymbols.includes(o.instrumentName)) {
          return false;
        }
        if (
          q &&
          !o.instrumentName.toLowerCase().includes(q) &&
          !o.expiry.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Keep active liquid / near-ATM quotes near the top
        const aSelected = a.instrumentName === selectedSymbol ? -1 : 0;
        const bSelected = b.instrumentName === selectedSymbol ? -1 : 0;
        if (aSelected !== bSelected) return aSelected - bSelected;
        const volDiff = (b.volumeUsd24h ?? 0) - (a.volumeUsd24h ?? 0);
        if (volDiff !== 0) return volDiff;
        return Math.abs(a.logMoneyness ?? 5) - Math.abs(b.logMoneyness ?? 5);
      })
      .slice(0, 60);
  }, [
    options,
    underlyingFilter,
    typeFilter,
    watchFilter,
    favoriteSymbols,
    recentSymbols,
    symbolSearchQuery,
    selectedSymbol,
  ]);

  const densityRowClass =
    layout.tableDensity === 'compact'
      ? 'py-1 px-2 text-[11px]'
      : layout.tableDensity === 'comfortable'
        ? 'py-2.5 px-3 text-xs'
        : 'py-1.5 px-2.5 text-xs';

  const panelOrder = layout.panelOrder.dashboard;
  const anyCollapsed = panelOrder.some((id) => layout.collapsedPanels[id]);

  const btcSpot = underlyings.BTC?.price ?? underlyings.BTC_CG?.price;
  const ethSpot = underlyings.ETH?.price ?? underlyings.ETH_CG?.price;
  const total24hUsdVol = options.reduce((acc, o) => acc + (o.volumeUsd24h ?? 0), 0);

  const paperActive = operatingMode !== 'READ_ONLY' && Boolean(account);
  const openOrdersCount = orders.filter(
    (o) => o.status === 'ACKNOWLEDGED' || o.status === 'PARTIALLY_FILLED'
  ).length;
  const portfolioGreeks = useMemo(() => {
    return positions.reduce(
      (acc, p) => ({
        delta: acc.delta + p.delta * p.netQuantity,
        gamma: acc.gamma + p.gamma * p.netQuantity,
        theta: acc.theta + (p.theta ?? 0) * p.netQuantity,
        vega: acc.vega + (p.vega ?? 0) * p.netQuantity,
      }),
      { delta: 0, gamma: 0, theta: 0, vega: 0 }
    );
  }, [positions]);

  const renderPanel = (id: string) => {
    switch (id) {
      case 'summary-cards':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="dashboard"
            title={
              paperActive
                ? 'Market Context & Paper Trading Portfolio Summary'
                : 'Public Market Reference & Account Status'
            }
            subtitle={
              paperActive && account
                ? `SIMULATED PAPER ACCOUNT (${account.accountId}) · NO LIVE BROKER EXECUTION`
                : 'Live Public Spot/Options Context · Private Account Data Disconnected'
            }
            critical
            defaultWide
            headerRight={
              paperActive && account ? (
                <div className="flex items-center gap-1.5">
                  <StatusBadge label="PAPER TRADING" tone="warning" compact />
                  <StatusBadge
                    label={`PAPER ${account.status ?? account.reconciliationStatus}`}
                    tone={
                      account.killSwitchActive || account.status === 'KILLED'
                        ? 'halted'
                        : account.reconciliationStatus === 'SYNCED'
                          ? 'normal'
                          : 'breach'
                    }
                    compact
                  />
                </div>
              ) : null
            }
            statusStrip={
              <span className="font-mono-num">
                BTC {btcSpot ? formatUsd(btcSpot) : '--'} · ETH{' '}
                {ethSpot ? formatUsd(ethSpot) : '--'} · {options.length} Active Deribit Contracts
                {paperActive
                  ? ` · Open Orders ${openOrdersCount} · Positions ${positions.length}`
                  : ''}
              </span>
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  BTC Reference Spot (Binance / CG)
                </div>
                <div className="mt-1 text-base font-semibold font-mono-num text-[var(--cyan-hyperiv)]">
                  {btcSpot ? formatUsd(btcSpot) : 'CONNECTING...'}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)] font-mono-num">
                  Derived RV (1h):{' '}
                  {rvEstimates.BTC.rv !== null ? formatPct(rvEstimates.BTC.rv, 1) : 'N/A'}
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  ETH Reference Spot (Binance / CG)
                </div>
                <div className="mt-1 text-base font-semibold font-mono-num text-[var(--cyan-hyperiv)]">
                  {ethSpot ? formatUsd(ethSpot) : 'CONNECTING...'}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)] font-mono-num">
                  Derived RV (1h):{' '}
                  {rvEstimates.ETH.rv !== null ? formatPct(rvEstimates.ETH.rv, 1) : 'N/A'}
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  Active Deribit Options
                </div>
                <div className="mt-1 text-base font-semibold font-mono-num text-[var(--text-primary)]">
                  {options.length}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)] font-mono-num">
                  24h Public Vol: {formatUsd(total24hUsdVol, true)}
                </div>
              </div>

              {paperActive && account ? (
                <>
                  <div className="rounded border border-[var(--cyan-hyperiv)]/40 bg-[var(--bg-base)] p-2.5">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">
                      Paper Account Equity (NLV)
                    </div>
                    <div className="mt-1 text-base font-semibold font-mono-num text-[var(--cyan-hyperiv)]">
                      {formatUsd(account.netLiquidationValueUsd ?? account.cashBalanceUsd)}
                    </div>
                    <div className="mt-0.5 text-[10px] font-mono-num text-[var(--text-muted)]">
                      Real{' '}
                      <span
                        className={
                          (account.realizedPnlUsd ?? 0) >= 0
                            ? 'text-[var(--green-profit)]'
                            : 'text-[var(--red-risk)]'
                        }
                      >
                        {formatSignedUsd(account.realizedPnlUsd ?? 0)}
                      </span>{' '}
                      · Unrl{' '}
                      <span
                        className={
                          (account.unrealizedPnlUsd ?? 0) >= 0
                            ? 'text-[var(--green-profit)]'
                            : 'text-[var(--red-risk)]'
                        }
                      >
                        {formatSignedUsd(account.unrealizedPnlUsd ?? 0)}
                      </span>
                    </div>
                  </div>

                  <div className="rounded border border-[var(--cyan-hyperiv)]/40 bg-[var(--bg-base)] p-2.5">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">
                      Buying Power &amp; Margin (Sim)
                    </div>
                    <div className="mt-1 text-base font-semibold font-mono-num text-[var(--green-profit)]">
                      {formatUsd(account.buyingPowerUsd ?? account.cashBalanceUsd)}
                    </div>
                    <div className="mt-0.5 text-[10px] text-[var(--text-muted)] font-mono-num">
                      Used {formatUsd(account.usedMarginUsd ?? 0)} · Fees {formatUsd(account.todayFeesUsd ?? 0)} · Orders {openOrdersCount}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded border border-[var(--amber-warning)]/40 bg-[var(--bg-base)] p-2.5">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">
                      Portfolio Net Value &amp; PnL
                    </div>
                    <div className="mt-1 text-[11px] font-semibold font-mono-num text-[var(--amber-warning)]">
                      PORTFOLIO ACCOUNT DATA NOT CONNECTED
                    </div>
                    <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                      {UNAVAILABLE_PUBLIC_LABEL}
                    </div>
                  </div>

                  <div className="rounded border border-[var(--amber-warning)]/40 bg-[var(--bg-base)] p-2.5">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">
                      Account Margin &amp; Balances
                    </div>
                    <div className="mt-1 text-[11px] font-semibold font-mono-num text-[var(--amber-warning)]">
                      PORTFOLIO ACCOUNT DATA NOT CONNECTED
                    </div>
                    <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                      No private keys or balances connected
                    </div>
                  </div>
                </>
              )}
            </div>
          </WorkspacePanel>
        );

      case 'greeks-strip':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="dashboard"
            title="Selected Contract Deribit Greeks & Portfolio Status"
            subtitle={
              paperActive
                ? `Public Deribit Ticker Greeks + Paper Portfolio Greeks (Calculated ${lastBackendSyncAt ? formatTimestampTime(lastBackendSyncAt) : 'Live'})`
                : 'Public Deribit Ticker Greeks (Portfolio Account Greeks Unavailable)'
            }
            defaultWide
            statusStrip={
              <span className="font-mono-num">
                {selectedOption?.instrumentName ?? '--'} · Δ{' '}
                {selectedOption?.delta !== undefined ? selectedOption.delta.toFixed(4) : 'N/A'}
                {paperActive
                  ? ` · Port Δ ${portfolioGreeks.delta.toFixed(3)} · ν ${portfolioGreeks.vega.toFixed(1)}`
                  : ''}
              </span>
            }
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 font-mono-num text-xs">
              {[
                {
                  label: 'Contract Delta (Δ)',
                  val:
                    selectedOption?.delta !== undefined
                      ? selectedOption.delta.toFixed(4)
                      : 'UNAVAILABLE',
                },
                {
                  label: 'Contract Gamma (Γ)',
                  val:
                    selectedOption?.gamma !== undefined
                      ? selectedOption.gamma.toFixed(6)
                      : 'UNAVAILABLE',
                },
                {
                  label: 'Contract Theta (Θ)',
                  val:
                    selectedOption?.theta !== undefined
                      ? selectedOption.theta.toFixed(2)
                      : 'UNAVAILABLE',
                },
                {
                  label: 'Contract Vega (ν)',
                  val:
                    selectedOption?.vega !== undefined
                      ? selectedOption.vega.toFixed(2)
                      : 'UNAVAILABLE',
                },
                {
                  label: 'Contract Rho (ρ)',
                  val:
                    selectedOption?.rho !== undefined
                      ? selectedOption.rho.toFixed(2)
                      : 'UNAVAILABLE',
                },
                {
                  label: paperActive ? 'Paper Net Δ / Θ (Est.)' : 'Portfolio Net Greeks',
                  val: paperActive
                    ? `Δ ${portfolioGreeks.delta.toFixed(2)} / Θ ${portfolioGreeks.theta.toFixed(1)}`
                    : 'ACCOUNT NOT CONNECTED',
                },
              ].map((g) => (
                <div
                  key={g.label}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 py-1.5 flex items-center justify-between gap-2"
                >
                  <span className="text-[10px] text-[var(--text-muted)] truncate">{g.label}</span>
                  <span className="font-semibold text-[var(--text-primary)] truncate">
                    {g.val}
                  </span>
                </div>
              ))}
            </div>
          </WorkspacePanel>
        );

      case 'straddles-table':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="dashboard"
            title="Active Deribit Public Options (BTC & ETH)"
            subtitle="Dynamically discovered non-expired contracts · Click row to link modules"
            critical
            defaultWide
            headerRight={
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                {(['ALL', 'FAVORITES', 'RECENTS'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWatchFilter(w)}
                    className={`rounded border px-2 py-0.5 ${
                      watchFilter === w
                        ? 'border-[var(--amber-warning)] bg-[var(--amber-muted)] text-[var(--amber-warning)]'
                        : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)]'
                    }`}
                  >
                    {w}
                  </button>
                ))}
                {(['ALL', 'BTC', 'ETH'] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setUnderlyingFilter(u)}
                    className={`rounded border px-2 py-0.5 ${
                      underlyingFilter === u
                        ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)]'
                        : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)]'
                    }`}
                  >
                    {u}
                  </button>
                ))}
                {(['ALL', 'call', 'put'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTypeFilter(t)}
                    className={`rounded border px-2 py-0.5 uppercase ${
                      typeFilter === t
                        ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)]'
                        : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            }
            statusStrip={
              <span className="font-mono-num">
                {options.length} active Deribit options · Selected: {selectedSymbol}
              </span>
            }
          >
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-[var(--bg-base)]">
                  <tr className="border-b border-[var(--border)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-1.5 px-1.5 w-6" aria-label="Favorite" />
                    <th className="py-1.5 px-2">Instrument</th>
                    <th className="py-1.5 px-2">Expiry</th>
                    <th className="py-1.5 px-2">Type</th>
                    <th className="py-1.5 px-2 text-right">Strike</th>
                    <th className="py-1.5 px-2 text-right">Bid / Ask (Coin)</th>
                    <th className="py-1.5 px-2 text-right">Spread %</th>
                    <th className="py-1.5 px-2 text-right">Mark ($)</th>
                    <th className="py-1.5 px-2 text-right">Deribit IV</th>
                    <th className="py-1.5 px-2 text-right">Derived RV</th>
                    <th className="py-1.5 px-2 text-right">IV/RV Spread</th>
                    <th className="py-1.5 px-2 text-right">Delta</th>
                    <th className="py-1.5 px-2 text-right">OI</th>
                    <th className="py-1.5 px-2 text-right">24h Vol</th>
                    <th className="py-1.5 px-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOptions.map((opt) => {
                    const isSelected = opt.instrumentName === selectedSymbol;
                    const isFav = favoriteSymbols.includes(opt.instrumentName);
                    const rvVal = rvEstimates[opt.underlying]?.rv ?? null;
                    const spread =
                      opt.impliedVolatility !== undefined && rvVal !== null
                        ? opt.impliedVolatility - rvVal
                        : null;
                    const spreadPct =
                      opt.bid !== undefined && opt.ask !== undefined && opt.mark && opt.mark > 0
                        ? ((opt.ask - opt.bid) / opt.mark) * 100
                        : null;
                    return (
                      <tr
                        key={opt.instrumentName}
                        onClick={() => selectSymbol(opt.instrumentName)}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            selectSymbol(opt.instrumentName);
                          }
                        }}
                        aria-selected={isSelected}
                        className={`cursor-pointer border-b border-[var(--border-subtle)] transition-colors ${
                          isSelected
                            ? 'bg-[var(--bg-row-selected)] border-l-2 border-l-[var(--cyan-hyperiv)]'
                            : 'hover:bg-[var(--bg-row-hover)]'
                        }`}
                      >
                        <td className="py-1 px-1.5">
                          <button
                            type="button"
                            aria-label={`Toggle favorite ${opt.instrumentName}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavoriteSymbol(opt.instrumentName);
                            }}
                            className={
                              isFav
                                ? 'text-[var(--amber-warning)]'
                                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }
                          >
                            <Star className={`h-3 w-3 ${isFav ? 'fill-current' : ''}`} />
                          </button>
                        </td>
                        <td
                          className={`${densityRowClass} font-mono-num font-semibold text-[var(--cyan-hyperiv)]`}
                        >
                          {opt.instrumentName}
                        </td>
                        <td className={`${densityRowClass} font-mono-num`}>{opt.expiry}</td>
                        <td className={`${densityRowClass} font-mono-num uppercase`}>
                          <span
                            className={
                              opt.optionType === 'call'
                                ? 'text-[var(--green-profit)]'
                                : 'text-[var(--amber-warning)]'
                            }
                          >
                            {opt.optionType}
                          </span>
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {opt.strike.toLocaleString()}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {opt.bid !== undefined ? opt.bid.toFixed(4) : '--'} /{' '}
                          {opt.ask !== undefined ? opt.ask.toFixed(4) : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right text-[var(--text-muted)]`}>
                          {spreadPct !== null ? `${spreadPct.toFixed(2)}%` : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {opt.markUsd !== undefined ? formatUsd(opt.markUsd) : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {opt.impliedVolatility !== undefined
                            ? formatPct(opt.impliedVolatility, 1)
                            : '--'}
                        </td>
                        <td
                          className={`${densityRowClass} font-mono-num text-right text-[var(--text-muted)]`}
                        >
                          {rvVal !== null ? formatPct(rvVal, 1) : '--'}
                        </td>
                        <td
                          className={`${densityRowClass} font-mono-num text-right font-medium ${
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
                          {opt.delta !== undefined ? opt.delta.toFixed(3) : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {opt.openInterest !== undefined ? opt.openInterest.toFixed(1) : '--'}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>
                          {opt.volume24h !== undefined ? opt.volume24h.toFixed(1) : '--'}
                        </td>
                        <td className={densityRowClass}>
                          <StatusBadge
                            label={opt.freshness.state.toUpperCase()}
                            tone={opt.freshness.state === 'connected' ? 'normal' : 'warning'}
                            compact
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </WorkspacePanel>
        );

      case 'instrument-workbench':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="dashboard"
            title="Selected Instrument Context Workbench"
            subtitle={`Linked to ${selectedSymbol || 'None'}`}
            defaultWide
          >
            <InstrumentWorkbench />
          </WorkspacePanel>
        );

      case 'agent-signals':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="dashboard"
            title="Derived Analytics & Model Endpoint Status"
            subtitle="Public Feed Analytics vs Disconnected AI Endpoints"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    OP-Agent Volatility Timing
                  </span>
                  <StatusBadge label="UNAVAILABLE" tone="muted" compact />
                </div>
                <div className="text-[11px] text-[var(--amber-warning)] font-mono-num">
                  {UNAVAILABLE_PUBLIC_LABEL}
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    HR-Agent Dynamic Hedging
                  </span>
                  <StatusBadge label="UNAVAILABLE" tone="muted" compact />
                </div>
                <div className="text-[11px] text-[var(--amber-warning)] font-mono-num">
                  {UNAVAILABLE_PUBLIC_LABEL}
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    Market Surface Status
                  </span>
                  <StatusBadge label="OBSERVED / INTERPOLATED MARKET IV" tone="cyan" compact />
                </div>
                <div className="font-mono-num text-[var(--text-primary)]">
                  {surfaceGrid.observedPoints.length} valid {surfaceGrid.observedPoints.length === 1 ? 'observation' : 'observations'} · Build{' '}
                  {surfaceBuildMs !== null ? `${surfaceBuildMs} ms` : '--'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Neural HyperIV endpoint not connected
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    Derived Realized Volatility
                  </span>
                  <StatusBadge
                    label={rvEstimates.BTC.status}
                    tone={rvEstimates.BTC.status === 'READY' ? 'normal' : 'warning'}
                    compact
                  />
                </div>
                <div className="font-mono-num text-[var(--text-primary)]">
                  BTC {rvEstimates.BTC.rv !== null ? formatPct(rvEstimates.BTC.rv, 2) : 'N/A'} · ETH{' '}
                  {rvEstimates.ETH.rv !== null ? formatPct(rvEstimates.ETH.rv, 2) : 'N/A'}
                </div>
                <div className="text-[10px] text-[var(--text-muted)] font-mono-num">
                  {rvEstimates.BTC.source} · {rvEstimates.BTC.samplingInterval} · {rvEstimates.BTC.sampleCount} samples
                </div>
              </div>
            </div>
          </WorkspacePanel>
        );

      case 'dashboard-alerts':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="dashboard"
            title="Live Provider & Validation Alerts"
            subtitle={`Deribit: ${providerHealth.deribit.state.toUpperCase()} · Binance: ${providerHealth.binance.state.toUpperCase()}`}
          >
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {alerts.length === 0 ? (
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-3 text-xs text-[var(--text-muted)]">
                  No provider errors, stale feeds, or schema rejections recorded.
                </div>
              ) : (
                alerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`rounded border p-2 text-xs flex flex-col gap-1 ${
                      alert.acknowledged
                        ? 'border-[var(--border-subtle)] bg-[var(--bg-base)]/50 opacity-75'
                        : 'border-[var(--border)] bg-[var(--bg-base)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge
                          label={alert.stateLabel}
                          tone={
                            alert.stateLabel === 'HALTED'
                              ? 'halted'
                              : alert.stateLabel === 'BREACH'
                                ? 'breach'
                                : alert.stateLabel === 'DEGRADED'
                                  ? 'warning'
                                  : 'normal'
                          }
                          compact
                        />
                        <span className="font-mono-num text-[11px] text-[var(--cyan-hyperiv)]">
                          {alert.symbol}
                        </span>
                      </div>
                      <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
                        {formatTimestampTime(alert.timestamp)}
                      </span>
                    </div>
                    <div className="font-medium text-[var(--text-primary)]">{alert.title}</div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[var(--text-muted)]">{alert.source}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => router.push('/diagnostics')}
                          className="text-[var(--cyan-hyperiv)] hover:underline"
                        >
                          Diagnostics
                        </button>
                        {!alert.acknowledged && (
                          <button
                            type="button"
                            onClick={() => acknowledgeAlert(alert.id)}
                            className="inline-flex items-center gap-0.5 text-[var(--green-profit)] hover:underline"
                          >
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>Ack</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </WorkspacePanel>
        );

      default:
        return null;
    }
  };

  return (
    <DataStateGate moduleTitle="Dashboard / Trading Cockpit">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Trading Cockpit — Live Public Crypto Options &amp; Volatility Monitor
            </h1>
            <p className="text-[11px] text-[var(--text-muted)]">
              {paperActive
                ? 'PAPER TRADING MODE · SIMULATED ORDERS & FILLS ONLY · NO LIVE BROKER EXECUTION · Live Deribit & Binance Public Feeds'
                : 'LIVE PUBLIC MARKET DATA — READ ONLY · NO LIVE ORDER EXECUTION · Deribit Options & Binance Spot Feeds'}
            </p>
          </div>
          {anyCollapsed && (
            <button
              type="button"
              onClick={() => restoreAllPanels('dashboard')}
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
