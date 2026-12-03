'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, RotateCcw } from 'lucide-react';
import {
  formatNumber,
  formatPct,
  formatSignedPct,
  formatSignedUsd,
  formatSignedVolPts,
  formatTimestampTime,
  formatUsd,
} from '@/lib/formatters';
import { useCockpitStore } from '@/state/useCockpitStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';
import { InstrumentWorkbench } from '@/components/telemetry/InstrumentWorkbench';

export function DashboardView() {
  const router = useRouter();
  const [underlyingFilter, setUnderlyingFilter] = useState<'ALL' | 'BTC' | 'ETH'>('ALL');

  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const symbolSearchQuery = useCockpitStore((s) => s.symbolSearchQuery);
  const straddles = useCockpitStore((s) => s.straddles);
  const risk = useCockpitStore((s) => s.risk);
  const opAgent = useCockpitStore((s) => s.opAgent);
  const hrAgent = useCockpitStore((s) => s.hrAgent);
  const surfaceStatus = useCockpitStore((s) => s.surfaceStatus);
  const surfaceCpuMs = useCockpitStore((s) => s.surfaceCpuMs);
  const alerts = useCockpitStore((s) => s.alerts);
  const acknowledgeAlert = useCockpitStore((s) => s.acknowledgeAlert);
  const triggerSimulatedDislocationAlert = useCockpitStore(
    (s) => s.triggerSimulatedDislocationAlert
  );
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const filteredStraddles = useMemo(() => {
    const q = symbolSearchQuery.trim().toLowerCase();
    return straddles.filter((s) => {
      if (underlyingFilter !== 'ALL' && s.underlying !== underlyingFilter) return false;
      if (q && !s.symbol.toLowerCase().includes(q) && !s.expiry.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [straddles, underlyingFilter, symbolSearchQuery]);

  const greeksTotals = useMemo(() => {
    return straddles.reduce(
      (acc, p) => ({
        delta: acc.delta + p.delta,
        gamma: acc.gamma + p.gamma,
        theta: acc.theta + p.theta,
        vega: acc.vega + p.vega,
        vanna: acc.vanna + p.vanna,
        volga: acc.volga + p.volga,
      }),
      { delta: 0, gamma: 0, theta: 0, vega: 0, vanna: 0, volga: 0 }
    );
  }, [straddles]);

  const densityRowClass =
    layout.tableDensity === 'compact'
      ? 'py-1 px-2 text-[11px]'
      : layout.tableDensity === 'comfortable'
        ? 'py-2.5 px-3 text-xs'
        : 'py-1.5 px-2.5 text-xs';

  const panelOrder = layout.panelOrder.dashboard;
  const anyCollapsed = panelOrder.some((id) => layout.collapsedPanels[id]);

  const renderPanel = (id: string) => {
    switch (id) {
      case 'summary-cards':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="dashboard"
            title="Portfolio Risk & PnL Summary"
            subtitle="Simulated Margin & Cash Envelope"
            critical
            defaultWide
            statusStrip={
              <span className="font-mono-num">
                Net {formatUsd(risk.portfolioNetValue, true)} · Daily{' '}
                {formatSignedUsd(risk.dailyPnl)} · Cash Margin{' '}
                {formatPct(risk.cashMarginRatio, 1)} / 50%
              </span>
            }
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  Portfolio Net Value
                </div>
                <div className="mt-1 text-base font-semibold font-mono-num text-[var(--text-primary)]">
                  {formatUsd(risk.portfolioNetValue)}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)] font-mono-num">
                  Cash Avail {formatUsd(risk.cashAvailable, true)}
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  Daily PnL (Sim)
                </div>
                <div
                  className={`mt-1 text-base font-semibold font-mono-num ${
                    risk.dailyPnl >= 0 ? 'text-[var(--green-profit)]' : 'text-[var(--red-risk)]'
                  }`}
                >
                  {formatSignedUsd(risk.dailyPnl)}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)] font-mono-num">
                  Drawdown {formatPct(risk.drawdown, 2)} / 5.00%
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  Unrealized Gamma PnL
                </div>
                <div
                  className={`mt-1 text-base font-semibold font-mono-num ${
                    risk.unrealizedGammaPnl >= 0
                      ? 'text-[var(--green-profit)]'
                      : 'text-[var(--red-risk)]'
                  }`}
                >
                  {formatSignedUsd(risk.unrealizedGammaPnl)}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)] font-mono-num">
                  Realized {formatSignedUsd(risk.realizedGammaPnl)}
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  Maintenance Margin
                </div>
                <div className="mt-1 text-base font-semibold font-mono-num text-[var(--text-primary)]">
                  {formatUsd(risk.maintenanceMargin)}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)] font-mono-num">
                  |ML| + {formatUsd(risk.contingencyMargin, true)} Contingency
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    Cash-Margin Ratio
                  </span>
                  <StatusBadge
                    label={risk.cashMarginRatio >= 0.5 ? 'BREACH' : 'BELOW 50%'}
                    tone={risk.cashMarginRatio >= 0.5 ? 'breach' : 'normal'}
                    compact
                  />
                </div>
                <div className="mt-1 text-base font-semibold font-mono-num text-[var(--cyan-hyperiv)]">
                  {formatPct(risk.cashMarginRatio, 2)}
                </div>
                <div className="mt-1 h-1.5 w-full rounded bg-[var(--bg-elevated)] overflow-hidden">
                  <div
                    className={`h-full ${
                      risk.cashMarginRatio >= 0.5
                        ? 'bg-[var(--red-risk)]'
                        : 'bg-[var(--cyan-hyperiv)]'
                    }`}
                    style={{ width: `${Math.min(100, (risk.cashMarginRatio / 0.5) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </WorkspacePanel>
        );

      case 'greeks-strip':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="dashboard"
            title="Portfolio Greeks Strip"
            subtitle="Aggregated Net Straddle & Hedge Exposure"
            defaultWide
            statusStrip={
              <span className="font-mono-num">
                Δ {greeksTotals.delta.toFixed(3)} · Γ {greeksTotals.gamma.toFixed(5)} · Θ{' '}
                {formatSignedUsd(greeksTotals.theta)} · ν {formatNumber(greeksTotals.vega, 0)}
              </span>
            }
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 font-mono-num text-xs">
              {[
                { label: 'Net Delta (Δ)', val: greeksTotals.delta.toFixed(4) },
                { label: 'Net Gamma (Γ)', val: greeksTotals.gamma.toFixed(5) },
                { label: 'Daily Theta (Θ)', val: formatSignedUsd(greeksTotals.theta) },
                { label: 'Net Vega (ν)', val: formatNumber(greeksTotals.vega, 0) },
                { label: 'Vanna', val: greeksTotals.vanna.toFixed(2) },
                { label: 'Volga', val: greeksTotals.volga.toFixed(2) },
              ].map((g) => (
                <div
                  key={g.label}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 py-1.5 flex items-center justify-between"
                >
                  <span className="text-[11px] text-[var(--text-muted)]">{g.label}</span>
                  <span className="font-semibold text-[var(--text-primary)]">{g.val}</span>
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
            title="Active Simulated Straddles"
            subtitle="Click a row to link all modules"
            critical
            defaultWide
            headerRight={
              <div className="flex items-center gap-1 text-[11px]">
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
              </div>
            }
            statusStrip={
              <span className="font-mono-num">
                {straddles.length} positions · Selected: {selectedSymbol}
              </span>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--bg-base)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-1.5 px-2">Symbol</th>
                    <th className="py-1.5 px-2">Expiry</th>
                    <th className="py-1.5 px-2">Side</th>
                    <th className="py-1.5 px-2 text-right">Qty</th>
                    <th className="py-1.5 px-2 text-right">IV</th>
                    <th className="py-1.5 px-2 text-right">RV</th>
                    <th className="py-1.5 px-2 text-right">IV/RV Spread</th>
                    <th className="py-1.5 px-2 text-right">Delta</th>
                    <th className="py-1.5 px-2 text-right">Gamma</th>
                    <th className="py-1.5 px-2 text-right">Theta</th>
                    <th className="py-1.5 px-2 text-right">Vega</th>
                    <th className="py-1.5 px-2 text-right">Liq</th>
                    <th className="py-1.5 px-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStraddles.map((pos) => {
                    const isSelected = pos.symbol === selectedSymbol;
                    return (
                      <tr
                        key={pos.symbol}
                        onClick={() => selectSymbol(pos.symbol)}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            selectSymbol(pos.symbol);
                          }
                        }}
                        aria-selected={isSelected}
                        className={`cursor-pointer border-b border-[var(--border-subtle)] transition-colors ${
                          isSelected
                            ? 'bg-[var(--bg-row-selected)] border-l-2 border-l-[var(--cyan-hyperiv)]'
                            : 'hover:bg-[var(--bg-row-hover)]'
                        }`}
                      >
                        <td className={`${densityRowClass} font-mono-num font-semibold text-[var(--cyan-hyperiv)]`}>
                          {pos.symbol}
                          {pos.isReference && (
                            <span className="ml-1.5 text-[9px] rounded border border-[var(--cyan-hyperiv)]/40 px-1 text-[var(--cyan-hyperiv)]">
                              REF
                            </span>
                          )}
                        </td>
                        <td className={`${densityRowClass} font-mono-num`}>{pos.expiry}</td>
                        <td className={`${densityRowClass} font-mono-num`}>
                          <span
                            className={
                              pos.side === 'SHORT_STRADDLE'
                                ? 'text-[var(--amber-warning)]'
                                : 'text-[var(--cyan-hyperiv)]'
                            }
                          >
                            {pos.side === 'SHORT_STRADDLE' ? 'SHORT' : 'LONG'}
                          </span>
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>{pos.quantity}</td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>{formatPct(pos.iv, 1)}</td>
                        <td className={`${densityRowClass} font-mono-num text-right text-[var(--text-muted)]`}>
                          {formatPct(pos.rv, 1)}
                        </td>
                        <td
                          className={`${densityRowClass} font-mono-num text-right font-medium ${
                            pos.ivRvSpread >= 0
                              ? 'text-[var(--green-profit)]'
                              : 'text-[var(--amber-warning)]'
                          }`}
                        >
                          {formatSignedVolPts(pos.ivRvSpread)}
                        </td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>{pos.delta.toFixed(3)}</td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>{pos.gamma.toFixed(5)}</td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>{formatSignedUsd(pos.theta)}</td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>{formatNumber(pos.vega, 0)}</td>
                        <td className={`${densityRowClass} font-mono-num text-right`}>{pos.liquidityScore}</td>
                        <td className={densityRowClass}>
                          <StatusBadge
                            label={pos.status}
                            tone={
                              pos.status === 'ACTIVE'
                                ? 'normal'
                                : pos.status === 'HEDGING'
                                  ? 'cyan'
                                  : pos.status === 'DEGRADED'
                                    ? 'warning'
                                    : 'muted'
                            }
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
            subtitle={`Linked to ${selectedSymbol}`}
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
            title="AI Engine & Calibration Signal Cards"
            subtitle="OP-Agent, HR-Agent, HyperIV, Confidence"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    OP-Agent (n=12 TD)
                  </span>
                  <StatusBadge label={opAgent.signalLabel} tone="warning" compact />
                </div>
                <div className="font-mono-num text-[var(--text-primary)]">
                  Regime: {opAgent.regime}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                  IV/RV {formatSignedPct(opAgent.currentIvRvSpread)} · {opAgent.policyVersion}
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    HR-Agent (1-step TD)
                  </span>
                  <StatusBadge label={hrAgent.activePolicy} tone="cyan" compact />
                </div>
                <div className="font-mono-num text-[var(--text-primary)]">
                  Δ {hrAgent.currentDelta.toFixed(3)} → {hrAgent.targetDelta.toFixed(2)} ({hrAgent.candidateModelCount} models)
                </div>
                <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                  λ={hrAgent.riskAversionLambda} · N_hr={hrAgent.routingIntervalMs}ms
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    HyperIV Calibration
                  </span>
                  <StatusBadge
                    label={surfaceStatus}
                    tone={surfaceStatus === '9/9 REFERENCES' ? 'normal' : 'warning'}
                    compact
                  />
                </div>
                <div className="font-mono-num text-[var(--text-primary)]">
                  CPU Gen: {surfaceCpuMs.toFixed(2)} ms (&lt;2 ms target)
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Set-Embedding 9-Ref Encoder active
                </div>
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    Model Confidence
                  </span>
                  <StatusBadge label="R² 0.934" tone="normal" compact />
                </div>
                <div className="font-mono-num text-[var(--text-primary)]">
                  OP Conf {formatPct(opAgent.confidence, 0)} · MAE 1.18v
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Calendar &amp; Butterfly checks verified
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
            title="Live Alerts Feed"
            subtitle="Alert-First Scanning & Drill-Down"
            headerRight={
              <button
                type="button"
                onClick={() => triggerSimulatedDislocationAlert(selectedSymbol)}
                className="rounded border border-[var(--amber-warning)]/50 bg-[var(--amber-muted)] px-2 py-0.5 text-[10px] text-[var(--amber-warning)]"
              >
                + Sim Dislocation Alert
              </button>
            }
          >
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {alerts.map((alert) => (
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
                      {formatTimestampTime(alert.timestamp)} · {alert.freshnessMs}ms
                    </span>
                  </div>
                  <div className="font-medium text-[var(--text-primary)]">{alert.title}</div>
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                    <span className="text-[var(--text-muted)]">{alert.source}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (alert.symbol !== 'ALL' && alert.symbol !== 'PORTFOLIO') {
                            selectSymbol(alert.symbol);
                          }
                          router.push('/hyperiv');
                        }}
                        className="text-[var(--cyan-hyperiv)] hover:underline"
                      >
                        Surface
                      </button>
                      <button
                        type="button"
                        onClick={() => router.push('/risk')}
                        className="text-[var(--amber-warning)] hover:underline"
                      >
                        Stress
                      </button>
                      {!alert.acknowledged ? (
                        <button
                          type="button"
                          onClick={() => acknowledgeAlert(alert.id)}
                          className="inline-flex items-center gap-0.5 text-[var(--green-profit)] hover:underline"
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Ack</span>
                        </button>
                      ) : (
                        <span className="text-[10px] text-[var(--text-muted)]">ACKED</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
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
              Trading Cockpit — Multi-Asset Volatility Arbitrage Overview
            </h1>
            <p className="text-[11px] text-[var(--text-muted)]">
              Simulated 24/7 BTC &amp; ETH options book · Selecting any instrument propagates across all modules.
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
