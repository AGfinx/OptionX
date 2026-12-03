'use client';

import React from 'react';
import { Bot, GitCommitHorizontal, RotateCcw } from 'lucide-react';
import {
  formatNumber,
  formatPct,
  formatSignedUsd,
  formatSignedVolPts,
  formatTimestampTime,
  formatUsd,
} from '@/lib/formatters';
import type { HrAgentState } from '@/lib/schemas/cockpit';
import { useCockpitStore } from '@/state/useCockpitStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';

export function OphrView() {
  const opAgent = useCockpitStore((s) => s.opAgent);
  const hrAgent = useCockpitStore((s) => s.hrAgent);
  const pnl = useCockpitStore((s) => s.pnlAttribution);
  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const setHrPolicy = useCockpitStore((s) => s.setHrPolicy);
  const setHrRiskAversion = useCockpitStore((s) => s.setHrRiskAversion);
  const openSimulatedAction = useCockpitStore((s) => s.openSimulatedAction);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const waterfallItems = [
    { label: 'Delta / Vega', value: pnl.deltaVega, category: 'Directional / Vega' },
    { label: 'Realized Gamma', value: pnl.realizedGamma, category: 'Vol-Arb Alpha' },
    { label: 'Unrealized Gamma', value: pnl.unrealizedGamma, category: 'Vol-Arb Alpha' },
    { label: 'Theta', value: pnl.theta, category: 'Vol-Arb Alpha' },
    { label: 'Transaction Costs', value: pnl.transactionCosts, category: 'Friction' },
    { label: 'Slippage / Model Misspec.', value: pnl.slippageMisspecification, category: 'Friction' },
    { label: 'Residual', value: pnl.residual, category: 'Unexplained' },
  ];

  const reconciledCheck = Number(
    waterfallItems.reduce((acc, item) => acc + item.value, 0).toFixed(2)
  );
  const maxAbsBar = Math.max(1, ...waterfallItems.map((i) => Math.abs(i.value)), Math.abs(pnl.total));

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
            title="OP-Agent (Option-Position Volatility Timing)"
            subtitle="n=12 n-step TD Learning Context"
            critical
            statusStrip={
              <span className="font-mono-num">
                {opAgent.signalLabel} · Spread {formatSignedVolPts(opAgent.currentIvRvSpread)} · {opAgent.policyVersion}
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="rounded border border-[var(--cyan-hyperiv)]/40 bg-[var(--cyan-muted)] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--cyan-hyperiv)]">
                  Learning Context: n=12 n-step TD learning
                </span>
                <span className="font-mono-num text-[11px] text-[var(--text-primary)]">
                  Policy {opAgent.policyVersion}
                </span>
              </div>

              {/* Action State Tri-Pill (-1, 0, +1) */}
              <div className="grid grid-cols-3 gap-2 font-mono-num">
                {[
                  { val: 1, label: 'Long Gamma +1' },
                  { val: 0, label: 'Neutral 0' },
                  { val: -1, label: 'Short Gamma -1' },
                ].map((opt) => {
                  const active = opAgent.signal === opt.val;
                  return (
                    <div
                      key={opt.val}
                      className={`rounded border px-2 py-2 text-center ${
                        active
                          ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)] font-bold'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-base)] text-[var(--text-muted)]'
                      }`}
                    >
                      {opt.label}
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono-num">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">IV/RV Spread</div>
                  <div className="text-[var(--green-profit)] font-semibold">
                    {formatSignedVolPts(opAgent.currentIvRvSpread)}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Predicted RV</div>
                  <div>{formatPct(opAgent.predictedRv, 1)}</div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Confidence</div>
                  <div>{formatPct(opAgent.confidence, 0)}</div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Regime</div>
                  <div className="text-[var(--amber-warning)]">{opAgent.regime}</div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Holding Time</div>
                  <div>{opAgent.holdingTimeHours.toFixed(1)} hrs</div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Realized Contrib</div>
                  <div className="text-[var(--green-profit)]">
                    {formatSignedUsd(opAgent.realizedContributionUsd)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] uppercase text-[var(--text-muted)]">
                  Target Instruments:
                </span>
                {opAgent.targetInstruments.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => selectSymbol(sym)}
                    className={`rounded border px-2 py-0.5 font-mono-num text-[11px] ${
                      sym === selectedSymbol
                        ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)]'
                        : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-primary)]'
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto rounded border border-[var(--border)]">
                <table className="w-full border-collapse text-left text-[11px] font-mono-num">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--bg-base)] text-[10px] uppercase text-[var(--text-muted)]">
                      <th className="py-1.5 px-2">ID</th>
                      <th className="py-1.5 px-2">Symbol</th>
                      <th className="py-1.5 px-2">Sig</th>
                      <th className="py-1.5 px-2 text-right">Spread</th>
                      <th className="py-1.5 px-2 text-right">Hold</th>
                      <th className="py-1.5 px-2 text-right">Contrib</th>
                      <th className="py-1.5 px-2">Mode</th>
                    </tr>
                  </thead>
                  <tbody>
                    {opAgent.tradeHistory.map((t) => (
                      <tr key={t.id} className="border-b border-[var(--border-subtle)]">
                        <td className="py-1.5 px-2 text-[var(--text-muted)]">{t.id}</td>
                        <td className="py-1.5 px-2 text-[var(--cyan-hyperiv)]">{t.symbol}</td>
                        <td className="py-1.5 px-2">{t.signal > 0 ? '+1' : t.signal}</td>
                        <td className="py-1.5 px-2 text-right">
                          {formatSignedVolPts(t.entrySpread)}
                        </td>
                        <td className="py-1.5 px-2 text-right">{t.holdingHours}h</td>
                        <td className="py-1.5 px-2 text-right text-[var(--green-profit)]">
                          {formatSignedUsd(t.realizedContributionUsd)}
                        </td>
                        <td className="py-1.5 px-2">
                          <StatusBadge label={t.status} tone="muted" compact />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
            subtitle="1-step TD Learning Context · 30 Candidate Ensemble"
            critical
            headerRight={
              <button
                type="button"
                onClick={() => openSimulatedAction('SIMULATE_HEDGE', selectedSymbol)}
                className="rounded border border-[var(--cyan-hyperiv)]/50 bg-[var(--cyan-muted)] px-2 py-0.5 text-[11px] text-[var(--cyan-hyperiv)]"
              >
                Simulate Hedge
              </button>
            }
            statusStrip={
              <span className="font-mono-num">
                {hrAgent.activePolicy} · 30 Models · Δ {hrAgent.currentDelta.toFixed(3)} · λ={hrAgent.riskAversionLambda}
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="rounded border border-[var(--cyan-hyperiv)]/40 bg-[var(--cyan-muted)] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--cyan-hyperiv)]">
                  Learning Context: 1-step TD learning
                </span>
                <span className="font-mono-num text-[11px] text-[var(--text-primary)]">
                  Candidate Models: {hrAgent.candidateModelCount} · N_hr={hrAgent.routingIntervalMs} ms
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono-num">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Active Policy</div>
                  <select
                    aria-label="HR-Agent Active Hedging Policy"
                    value={hrAgent.activePolicy}
                    onChange={(e) =>
                      setHrPolicy(e.target.value as HrAgentState['activePolicy'])
                    }
                    className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[11px] text-[var(--cyan-hyperiv)]"
                  >
                    <option value="Price-based">Price-based</option>
                    <option value="Delta-based">Delta-based</option>
                    <option value="Deep Hedger">Deep Hedger</option>
                  </select>
                </div>

                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Current / Target Delta
                  </div>
                  <div className="mt-1 text-[var(--text-primary)] font-semibold">
                    {hrAgent.currentDelta.toFixed(3)} → {hrAgent.targetDelta.toFixed(2)}
                  </div>
                </div>

                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">Last Decision</div>
                  <div className="mt-1">{formatTimestampTime(hrAgent.lastDecisionTimestamp)}</div>
                </div>
              </div>

              {/* Risk-aversion coefficient lambda (800 conservative .. 0.1 aggressive) */}
              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--text-muted)] uppercase">
                    Risk-Aversion Coefficient (λ):{' '}
                    <strong className="font-mono-num text-[var(--cyan-hyperiv)]">
                      {hrAgent.riskAversionLambda}
                    </strong>
                  </span>
                  <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
                    Conservative 800 ← → Aggressive 0.1
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="HR-Agent Risk Aversion Lambda"
                  min={0.1}
                  max={800}
                  step={0.1}
                  value={hrAgent.riskAversionLambda}
                  onChange={(e) => setHrRiskAversion(Number(e.target.value))}
                  className="w-full accent-[var(--cyan-hyperiv)]"
                />
              </div>

              {/* Perpetual-Futures Hedge Executions */}
              <div className="overflow-x-auto rounded border border-[var(--border)]">
                <table className="w-full border-collapse text-left text-[11px] font-mono-num">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--bg-base)] text-[10px] uppercase text-[var(--text-muted)]">
                      <th className="py-1.5 px-2">Hedge ID</th>
                      <th className="py-1.5 px-2">Instrument</th>
                      <th className="py-1.5 px-2">Perp</th>
                      <th className="py-1.5 px-2 text-right">Qty</th>
                      <th className="py-1.5 px-2 text-right">Price</th>
                      <th className="py-1.5 px-2 text-right">Slip</th>
                      <th className="py-1.5 px-2">Policy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hrAgent.hedgeExecutions.map((h) => (
                      <tr key={h.id} className="border-b border-[var(--border-subtle)]">
                        <td className="py-1.5 px-2 text-[var(--text-muted)]">{h.id}</td>
                        <td className="py-1.5 px-2 text-[var(--cyan-hyperiv)]">{h.instrument}</td>
                        <td className="py-1.5 px-2">{h.perpSymbol}</td>
                        <td className="py-1.5 px-2 text-right">
                          {h.hedgeQty >= 0 ? '+' : ''}
                          {h.hedgeQty.toFixed(3)}
                        </td>
                        <td className="py-1.5 px-2 text-right">{formatNumber(h.execPrice, 1)}</td>
                        <td className="py-1.5 px-2 text-right">{h.slippageBps.toFixed(1)} bps</td>
                        <td className="py-1.5 px-2">
                          <StatusBadge label={`SIM · ${h.policy}`} tone="cyan" compact />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
            title="Reconciled PnL Attribution Waterfall"
            subtitle="Separating Volatility-Arbitrage Alpha from Unhedged Directional Exposure"
            defaultWide
            headerRight={
              <StatusBadge
                label={
                  Math.abs(reconciledCheck - pnl.total) < 0.01
                    ? 'RECONCILED'
                    : 'MISMATCH'
                }
                tone={Math.abs(reconciledCheck - pnl.total) < 0.01 ? 'normal' : 'breach'}
                compact
              />
            }
          >
            <div className="space-y-3">
              {/* Alpha vs Directional Split */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono-num text-xs">
                <div className="rounded border border-[var(--green-profit)]/40 bg-[var(--green-muted)] p-2.5">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    Volatility-Arbitrage Alpha (Net Gamma + Theta - Costs)
                  </div>
                  <div className="text-base font-bold text-[var(--green-profit)] mt-0.5">
                    {formatSignedUsd(pnl.volArbitrageAlpha)}
                  </div>
                </div>
                <div className="rounded border border-[var(--amber-warning)]/40 bg-[var(--amber-muted)] p-2.5">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    Unhedged Directional Exposure (Delta/Vega + Residual)
                  </div>
                  <div className="text-base font-bold text-[var(--amber-warning)] mt-0.5">
                    {formatSignedUsd(pnl.unhedgedDirectionalExposure)}
                  </div>
                </div>
                <div className="rounded border border-[var(--cyan-hyperiv)]/40 bg-[var(--cyan-muted)] p-2.5">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    Reconciled Total PnL
                  </div>
                  <div className="text-base font-bold text-[var(--cyan-hyperiv)] mt-0.5">
                    {formatSignedUsd(pnl.total)}
                  </div>
                </div>
              </div>

              {/* Horizontal Waterfall Bars */}
              <div className="space-y-1.5 rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 font-mono-num text-xs">
                {waterfallItems.map((item) => {
                  const pct = (Math.abs(item.value) / maxAbsBar) * 100;
                  const positive = item.value >= 0;
                  return (
                    <div
                      key={item.label}
                      className="grid grid-cols-12 items-center gap-2 py-0.5"
                    >
                      <div className="col-span-4 sm:col-span-3 text-[var(--text-primary)] truncate">
                        {item.label}
                      </div>
                      <div className="col-span-2 hidden sm:block text-[10px] text-[var(--text-muted)]">
                        {item.category}
                      </div>
                      <div className="col-span-5 sm:col-span-5 h-3.5 rounded bg-[var(--bg-elevated)] overflow-hidden flex items-center">
                        <div
                          className={`h-full ${
                            positive ? 'bg-[var(--green-profit)]' : 'bg-[var(--red-risk)]'
                          }`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                      <div
                        className={`col-span-3 sm:col-span-2 text-right font-semibold ${
                          positive ? 'text-[var(--green-profit)]' : 'text-[var(--red-risk)]'
                        }`}
                      >
                        {formatSignedUsd(item.value)}
                      </div>
                    </div>
                  );
                })}
                <div className="pt-2 mt-1 border-t border-[var(--border)] flex items-center justify-between font-semibold">
                  <span className="flex items-center gap-1.5 text-[var(--text-primary)]">
                    <GitCommitHorizontal className="h-3.5 w-3.5 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
                    <span>Total Reconciled Sum</span>
                  </span>
                  <span className="text-[var(--cyan-hyperiv)]">{formatUsd(pnl.total)}</span>
                </div>
              </div>
            </div>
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
                OPHR Multi-Agent Trading Engine
              </h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                Co-adaptive OP-Agent (n=12 n-step TD) &amp; HR-Agent (1-step TD, 30 candidates) · Simulation only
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
