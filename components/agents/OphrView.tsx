'use client';

import React from 'react';
import { Bot, RotateCcw } from 'lucide-react';
import {
  formatPct,
  formatSignedUsd,
  formatSignedVolPts,
  formatTimestampTime,
  formatUsd,
} from '@/lib/formatters';
import { UNAVAILABLE_PUBLIC_LABEL } from '@/lib/schemas/cockpit';
import type { StrategyState } from '@/server/types/domain';
import { useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';

export function OphrView() {
  const options = useCockpitStore((s) => s.options);
  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const rvEstimates = useCockpitStore((s) => s.rvEstimates);
  const publicTrades = useCockpitStore((s) => s.publicTrades);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const account = usePlatformStore((s) => s.account);
  const fills = usePlatformStore((s) => s.fills);
  const strategies = usePlatformStore((s) => s.strategies);
  const authenticated = usePlatformStore((s) => s.authenticated);
  const lastApiError = usePlatformStore((s) => s.lastApiError);
  const updateStrategyState = usePlatformStore((s) => s.updateStrategyState);
  const setAuthModalOpen = usePlatformStore((s) => s.setAuthModalOpen);

  const selectedOption =
    options.find((o) => o.instrumentName === selectedSymbol) ?? options[0];
  const underlying = selectedOption?.underlying ?? 'BTC';
  const rvEst = rvEstimates[underlying];
  const ivRvSpread =
    selectedOption?.impliedVolatility !== undefined && rvEst.rv !== null
      ? selectedOption.impliedVolatility - rvEst.rv
      : null;

  const panelOrder = layout.panelOrder.ophr;
  const anyCollapsed = panelOrder.some((id) => layout.collapsedPanels[id]);

  const renderPanel = (id: string) => {
    switch (id) {
      case 'op-agent':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="ophr"
            title="OP-Agent & Server Strategy Governance"
            subtitle="Public Market IV/RV Inputs · Server-Controlled Strategy States"
            critical
            statusStrip={
              <span className="font-mono-num">
                Public IV/RV: {ivRvSpread !== null ? formatSignedVolPts(ivRvSpread) : '--'} ·{' '}
                {strategies.length} Server Strategies
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="rounded border border-[var(--amber-warning)]/50 bg-[var(--amber-muted)] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--amber-warning)] font-mono-num">
                  OP-Agent Live Signal: {UNAVAILABLE_PUBLIC_LABEL}
                </span>
                <StatusBadge label="MODEL NOT CONNECTED" tone="muted" compact />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono-num">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Selected Deribit IV
                  </div>
                  <div className="text-[var(--cyan-hyperiv)] font-semibold">
                    {selectedOption?.impliedVolatility !== undefined
                      ? formatPct(selectedOption.impliedVolatility, 2)
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Derived {underlying} RV ({rvEst.samplingInterval})
                  </div>
                  <div>{rvEst.rv !== null ? formatPct(rvEst.rv, 2) : 'INSUFFICIENT'}</div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Real IV / RV Spread
                  </div>
                  <div
                    className={
                      ivRvSpread === null
                        ? 'text-[var(--text-muted)]'
                        : ivRvSpread >= 0
                          ? 'text-[var(--green-profit)] font-semibold'
                          : 'text-[var(--amber-warning)] font-semibold'
                    }
                  >
                    {ivRvSpread !== null ? formatSignedVolPts(ivRvSpread) : 'UNAVAILABLE'}
                  </div>
                </div>
              </div>

              {!authenticated && (
                <div className="flex items-center justify-between rounded border border-[var(--border)] bg-[var(--bg-base)] px-2.5 py-2 text-[11px]">
                  <span className="text-[var(--text-muted)]">
                    Sign in to manage server strategy execution permissions.
                  </span>
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="rounded border border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] px-2.5 py-1 text-[var(--cyan-hyperiv)]"
                  >
                    Sign In
                  </button>
                </div>
              )}

              {authenticated && strategies.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] uppercase text-[var(--text-muted)] font-semibold">
                    Server Strategy Controls (RBAC-Enforced)
                  </div>
                  {lastApiError && (
                    <div className="text-[11px] font-mono-num text-[var(--red-risk)]">
                      {lastApiError}
                    </div>
                  )}
                  {strategies.map((s) => (
                    <div
                      key={s.strategyId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 py-1.5 font-mono-num"
                    >
                      <div>
                        <div className="font-semibold text-[var(--text-primary)]">{s.name}</div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {s.modelArtifactVersion} · Budget ${s.riskBudgetUsd.toLocaleString()}
                          {s.circuitBreakerReason ? ` · ${s.circuitBreakerReason}` : ''}
                        </div>
                      </div>
                      <select
                        aria-label={`State for ${s.name}`}
                        value={s.state}
                        onChange={(e) =>
                          void updateStrategyState(
                            s.strategyId,
                            e.target.value as StrategyState
                          )
                        }
                        className="rounded border border-[var(--border)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[11px] text-[var(--cyan-hyperiv)]"
                      >
                        <option value="DISABLED">DISABLED</option>
                        <option value="RESEARCH_ONLY">RESEARCH_ONLY</option>
                        <option value="PAPER_ENABLED">PAPER_ENABLED</option>
                        <option value="LIVE_PENDING_APPROVAL">LIVE_PENDING_APPROVAL</option>
                        <option value="LIVE_ENABLED">LIVE_ENABLED</option>
                        <option value="PAUSED">PAUSED</option>
                        <option value="HALTED">HALTED</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </WorkspacePanel>
        );

      case 'hr-agent':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="ophr"
            title="HR-Agent (Dynamic Delta Hedging & Routing)"
            subtitle="Read-Only Public Trades Shown · Execution Engine Not Connected"
            critical
            statusStrip={
              <span className="font-mono-num">
                HR-Agent: UNAVAILABLE · Public Trades: {publicTrades.length}
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="rounded border border-[var(--amber-warning)]/50 bg-[var(--amber-muted)] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--amber-warning)] font-mono-num">
                  {UNAVAILABLE_PUBLIC_LABEL}
                </span>
                <StatusBadge label="MODEL NOT CONNECTED" tone="muted" compact />
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)] font-semibold">
                  Recent Public Trades (Deribit &amp; Binance) — Not Account Fills
                </div>
                {publicTrades.length === 0 ? (
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Waiting for live public market trades...
                  </div>
                ) : (
                  <div className="max-h-40 overflow-y-auto space-y-1 font-mono-num text-[11px]">
                    {publicTrades.slice(0, 8).map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-1"
                      >
                        <span>
                          [{t.source.toUpperCase()}] {t.instrumentName} {t.direction.toUpperCase()}{' '}
                          {t.amount} @ {t.price}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {formatTimestampTime(t.timestamp)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </WorkspacePanel>
        );

      case 'pnl-attribution':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="ophr"
            title="Portfolio PnL Attribution Waterfall"
            subtitle={
              operatingMode !== 'READ_ONLY' && account
                ? `Simulated ${account.accountType} Equity & Fill Attribution`
                : 'Requires Private Account Positions & Execution History'
            }
            defaultWide
            headerRight={
              operatingMode !== 'READ_ONLY' && account ? (
                <StatusBadge label="PAPER PNL LEDGER" tone="warning" compact />
              ) : (
                <StatusBadge label="ACCOUNT NOT CONNECTED" tone="muted" compact />
              )
            }
          >
            {operatingMode === 'READ_ONLY' || !account ? (
              <div className="rounded border border-[var(--amber-warning)]/50 bg-[var(--bg-base)] p-4 space-y-2 text-xs">
                <div className="font-mono-num font-semibold text-[var(--amber-warning)]">
                  PORTFOLIO ACCOUNT DATA NOT CONNECTED — {UNAVAILABLE_PUBLIC_LABEL}
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  PnL attribution waterfall requires live or paper filled positions. Switch to PAPER_TRADING mode and submit paper orders to accumulate paper fills.
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-xs font-mono-num">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Starting Cash</div>
                    <div>{formatUsd(account.startingCashUsd ?? account.initialEquityUsd)}</div>
                  </div>
                  <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Realized PnL</div>
                    <div className={(account.realizedPnlUsd ?? 0) >= 0 ? 'text-[var(--green-profit)]' : 'text-[var(--red-risk)]'}>
                      {formatSignedUsd(account.realizedPnlUsd ?? 0)}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Unrealized PnL</div>
                    <div className={(account.unrealizedPnlUsd ?? 0) >= 0 ? 'text-[var(--green-profit)]' : 'text-[var(--red-risk)]'}>
                      {formatSignedUsd(account.unrealizedPnlUsd ?? 0)}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Today&apos;s Fees</div>
                    <div className="text-[var(--amber-warning)]">-{formatUsd(account.todayFeesUsd ?? 0)}</div>
                  </div>
                  <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">Net Liq Value</div>
                    <div className="text-[var(--cyan-hyperiv)] font-semibold">
                      {formatUsd(account.netLiquidationValueUsd ?? account.cashBalanceUsd)}
                    </div>
                  </div>
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Recorded Paper Fills: {fills.length}
                </div>
              </div>
            )}
          </WorkspacePanel>
        );

      default:
        return null;
    }
  };

  return (
    <DataStateGate moduleTitle="OPHR Multi-Agent Trading Engine">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <div>
              <h1 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                OPHR Multi-Agent Engine &amp; Strategy Governance
              </h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                Real IV/RV inputs displayed · Server-side strategy state &amp; circuit breaker controls
              </p>
            </div>
          </div>
          {anyCollapsed && (
            <button
              type="button"
              onClick={() => restoreAllPanels('ophr')}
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
