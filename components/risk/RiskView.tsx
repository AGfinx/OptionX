'use client';

import React, { useMemo, useState } from 'react';
import { Plus, RefreshCw, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import { computeHypotheticalStressMatrix } from '@/lib/calculations';
import {
  formatPct,
  formatSignedUsd,
  formatTimestampTime,
  formatUsd,
} from '@/lib/formatters';
import {
  UNAVAILABLE_PUBLIC_LABEL,
  type StressCell,
} from '@/lib/schemas/cockpit';
import { useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';

export function RiskView() {
  const options = useCockpitStore((s) => s.options);
  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const underlyings = useCockpitStore((s) => s.underlyings);
  const hypotheticalContracts = useCockpitStore((s) => s.hypotheticalContracts);
  const addHypotheticalContract = useCockpitStore((s) => s.addHypotheticalContract);
  const removeHypotheticalContract = useCockpitStore(
    (s) => s.removeHypotheticalContract
  );
  const updateHypotheticalQuantity = useCockpitStore(
    (s) => s.updateHypotheticalQuantity
  );
  const setKillSwitchDialogOpen = useCockpitStore((s) => s.setKillSwitchDialogOpen);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const session = usePlatformStore((s) => s.session);
  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const account = usePlatformStore((s) => s.account);
  const positions = usePlatformStore((s) => s.positions);
  const riskLimits = usePlatformStore((s) => s.riskLimits);
  const reconciliationReports = usePlatformStore((s) => s.reconciliationReports);
  const runReconciliation = usePlatformStore((s) => s.runReconciliation);
  const resolveReconciliation = usePlatformStore((s) => s.resolveReconciliation);
  const flattenPaperAccount = usePlatformStore((s) => s.flattenPaperAccount);
  const resetPaperAccount = usePlatformStore((s) => s.resetPaperAccount);

  const [qtyInput, setQtyInput] = useState<number>(-1);
  const [inspectedCell, setInspectedCell] = useState<StressCell | null>(null);
  const [confirmFlattenChecked, setConfirmFlattenChecked] = useState(false);
  const [flattening, setFlattening] = useState(false);
  const [flattenSummary, setFlattenSummary] = useState<string | null>(null);
  const [resetSummary, setResetSummary] = useState<string | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.instrumentName === selectedSymbol) ?? options[0],
    [options, selectedSymbol]
  );

  const btcSpot = underlyings.BTC?.price ?? underlyings.BTC_CG?.price ?? 0;
  const ethSpot = underlyings.ETH?.price ?? underlyings.ETH_CG?.price ?? 0;

  const stress = useMemo(
    () =>
      computeHypotheticalStressMatrix(hypotheticalContracts, {
        BTC: btcSpot,
        ETH: ethSpot,
      }),
    [hypotheticalContracts, btcSpot, ethSpot]
  );

  const activeCell =
    inspectedCell ??
    stress.cells.find((c) => c.isMaxLoss) ??
    stress.cells[0] ??
    null;

  const panelOrder = layout.panelOrder.risk;
  const anyCollapsed = panelOrder.some((id) => layout.collapsedPanels[id]);

  const handleAddSelected = () => {
    if (!selectedOption) return;
    addHypotheticalContract({
      instrumentName: selectedOption.instrumentName,
      underlying: selectedOption.underlying,
      optionType: selectedOption.optionType,
      strike: selectedOption.strike,
      maturityYears: selectedOption.maturityYears,
      quantity: qtyInput,
      iv: selectedOption.impliedVolatility ?? 0.6,
    });
  };

  const renderPanel = (id: string) => {
    switch (id) {
      case 'margin-formulas':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="risk"
            title="Account Margin, Limits & Reconciliation"
            subtitle={
              operatingMode === 'READ_ONLY' || !account
                ? 'Private Account Disconnected in READ_ONLY Mode'
                : `Server-Enforced Limits (${account.accountType})`
            }
            critical
            statusStrip={
              <span className="font-mono-num">
                {operatingMode === 'READ_ONLY' || !account
                  ? 'PORTFOLIO ACCOUNT DATA NOT CONNECTED'
                  : `${account.accountType} Cash ${formatUsd(account.cashBalanceUsd)} · ${account.reconciliationStatus}`}
              </span>
            }
          >
            {operatingMode === 'READ_ONLY' || !account ? (
              <div className="space-y-3 text-xs">
                <div className="rounded border border-[var(--amber-warning)]/60 bg-[var(--amber-muted)] p-3 space-y-1">
                  <div className="font-mono-num font-bold text-[var(--amber-warning)]">
                    PORTFOLIO ACCOUNT DATA NOT CONNECTED
                  </div>
                  <div className="text-[11px] text-[var(--text-primary)]">
                    {UNAVAILABLE_PUBLIC_LABEL}. Sign in and switch to PAPER_TRADING to inspect paper account balances, positions, server-side 50% cash-margin &amp; 5% drawdown limits, and reconciliation.
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs font-mono-num">
                {(() => {
                  const cashRatio =
                    account.cashBalanceUsd > 0
                      ? account.maintenanceMarginUsd / account.cashBalanceUsd
                      : 0;
                  const maxCashRatio = riskLimits?.maxCashMarginRatio ?? 0.5;
                  const nlv =
                    account.netLiquidationValueUsd ??
                    account.initialEquityUsd + account.dailyPnlUsd;
                  const ddPct =
                    account.peakEquityUsd > 0
                      ? Math.max(0, (account.peakEquityUsd - nlv) / account.peakEquityUsd)
                      : 0;
                  const maxDdPct = riskLimits?.maxDrawdownPct ?? 0.05;
                  const isEmergency =
                    operatingMode === 'HALTED' ||
                    Boolean(account.killSwitchActive) ||
                    account.status === 'KILLED';
                  const isBlocking =
                    isEmergency ||
                    account.reconciliationStatus === 'RECONCILIATION_REQUIRED' ||
                    cashRatio > maxCashRatio ||
                    ddPct >= maxDdPct;
                  const isWarning =
                    !isBlocking &&
                    (cashRatio >= maxCashRatio * 0.8 || ddPct >= maxDdPct * 0.8);
                  const canResetDevOrAdmin =
                    process.env.NODE_ENV !== 'production' ||
                    session?.role === 'PLATFORM_ADMIN' ||
                    session?.role === 'OPERATIONS_ADMIN';
                  const sortedExposures = [...positions].sort(
                    (a, b) =>
                      Math.abs(b.marketValueUsd ?? b.markPriceUsd * b.netQuantity) -
                      Math.abs(a.marketValueUsd ?? a.markPriceUsd * a.netQuantity)
                  );

                  return (
                    <>
                      {/* Severity State Strip: Informational Warning / Blocking Risk / Emergency */}
                      {isEmergency ? (
                        <div className="rounded border-2 border-[var(--red-risk)] bg-[var(--red-muted)] p-2.5 text-[var(--red-risk)]">
                          <div className="font-bold uppercase">
                            EMERGENCY ACCOUNT STATE: KILL SWITCH ACTIVE / SYSTEM HALTED
                          </div>
                          <div className="text-[11px] text-[var(--text-primary)]">
                            Activated:{' '}
                            {account.killSwitchActivatedAt
                              ? formatTimestampTime(account.killSwitchActivatedAt)
                              : 'Active'}{' '}
                            · Actor: {account.killSwitchActorId ?? session?.userId ?? 'System'} · Reason:{' '}
                            {account.killSwitchReason ?? 'Emergency halt engaged'}
                          </div>
                        </div>
                      ) : isBlocking ? (
                        <div className="rounded border border-[var(--red-risk)] bg-[var(--red-muted)] p-2 text-[var(--red-risk)]">
                          ORDER-BLOCKING RISK ERROR: Margin, drawdown, or reconciliation threshold requires resolution before new paper orders can execute.
                        </div>
                      ) : isWarning ? (
                        <div className="rounded border border-[var(--amber-warning)] bg-[var(--amber-muted)] p-2 text-[var(--amber-warning)]">
                          INFORMATIONAL WARNING: Margin or drawdown utilization exceeds 80% of configured risk budget.
                        </div>
                      ) : null}

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                          <div className="text-[10px] text-[var(--text-muted)] uppercase">
                            Buying Power ({account.accountType})
                          </div>
                          <div className="font-semibold text-[var(--green-profit)]">
                            {formatUsd(account.buyingPowerUsd ?? account.cashBalanceUsd)}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Cash {formatUsd(account.cashBalanceUsd)}
                          </div>
                        </div>
                        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                          <div className="text-[10px] text-[var(--text-muted)] uppercase">
                            Initial / Maint Margin
                          </div>
                          <div>
                            {formatUsd(account.usedMarginUsd ?? 0)} /{' '}
                            {formatUsd(account.maintenanceMarginUsd)}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Util {(cashRatio * 100).toFixed(1)}% (Cap {(maxCashRatio * 100).toFixed(0)}%)
                          </div>
                        </div>
                        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                          <div className="text-[10px] text-[var(--text-muted)] uppercase">
                            Drawdown / Daily Loss
                          </div>
                          <div>
                            {(ddPct * 100).toFixed(2)}% / Cap {(maxDdPct * 100).toFixed(1)}%
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Daily PnL {formatSignedUsd(account.dailyPnlUsd)}
                          </div>
                        </div>
                        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                          <div className="text-[10px] text-[var(--text-muted)] uppercase">
                            Reconciliation / Status
                          </div>
                          <StatusBadge
                            label={account.status ?? account.reconciliationStatus}
                            tone={
                              isEmergency
                                ? 'halted'
                                : account.reconciliationStatus === 'SYNCED'
                                  ? 'normal'
                                  : 'breach'
                            }
                            compact
                          />
                        </div>
                      </div>

                      {/* Paper P&L Summary Strip */}
                      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2 space-y-1">
                        <div className="text-[10px] uppercase text-[var(--text-muted)]">
                          Paper Account P&L Summary
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div>
                            <div className="text-[10px] text-[var(--text-muted)] uppercase">Realized</div>
                            <div className={`font-mono-num text-[11px] ${(account.realizedPnlUsd ?? 0) >= 0 ? 'text-[var(--green-profit)]' : 'text-[var(--red-risk)]'}`}>
                              {formatSignedUsd(account.realizedPnlUsd ?? 0)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[var(--text-muted)] uppercase">Unrealized</div>
                            <div className={`font-mono-num text-[11px] ${(account.unrealizedPnlUsd ?? 0) >= 0 ? 'text-[var(--green-profit)]' : 'text-[var(--red-risk)]'}`}>
                              {formatSignedUsd(account.unrealizedPnlUsd ?? 0)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[var(--text-muted)] uppercase">Daily</div>
                            <div className={`font-mono-num text-[11px] ${account.dailyPnlUsd >= 0 ? 'text-[var(--green-profit)]' : 'text-[var(--red-risk)]'}`}>
                              {formatSignedUsd(account.dailyPnlUsd)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[var(--text-muted)] uppercase">Total</div>
                            <div className={`font-mono-num text-[11px] font-bold ${(account.realizedPnlUsd ?? 0) + (account.unrealizedPnlUsd ?? 0) >= 0 ? 'text-[var(--green-profit)]' : 'text-[var(--red-risk)]'}`}>
                              {formatSignedUsd((account.realizedPnlUsd ?? 0) + (account.unrealizedPnlUsd ?? 0))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Position Concentration / Largest Exposures */}
                      {sortedExposures.length > 0 && (
                        <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2 space-y-1">
                          <div className="text-[10px] uppercase text-[var(--text-muted)]">
                            Largest Paper Exposures &amp; Concentration
                          </div>
                          {sortedExposures.slice(0, 4).map((pos) => (
                            <div
                              key={pos.positionId}
                              className="flex items-center justify-between text-[11px]"
                            >
                              <span className="text-[var(--cyan-hyperiv)]">
                                {pos.instrument} ({pos.netQuantity})
                              </span>
                              <span>
                                MV {formatUsd(pos.marketValueUsd ?? pos.markPriceUsd * pos.netQuantity)} · Margin{' '}
                                {formatUsd(pos.marginImpactUsd ?? 0)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Protected Paper Controls: Kill Switch + Explicit Flatten + Dev/Admin Reset */}
                      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase text-[var(--text-primary)]">
                            Paper Account Emergency &amp; Flatten Controls
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setKillSwitchDialogOpen(true)}
                              className="rounded border border-[var(--red-risk)] bg-[var(--red-muted)] px-2.5 py-1 text-[11px] text-[var(--red-risk)]"
                            >
                              Paper Kill Switch
                            </button>
                            <button
                              type="button"
                              onClick={() => void runReconciliation(account.accountId)}
                              className="inline-flex items-center gap-1 rounded border border-[var(--cyan-hyperiv)]/50 bg-[var(--cyan-muted)] px-2.5 py-1 text-[11px] text-[var(--cyan-hyperiv)]"
                            >
                              <RefreshCw className="h-3 w-3" aria-hidden="true" />
                              <span>Run Reconciliation</span>
                            </button>
                            {canResetDevOrAdmin && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await resetPaperAccount();
                                  setResetSummary(
                                    res.ok
                                      ? 'Paper account reset to initial simulated cash balance.'
                                      : res.error ?? 'Reset denied'
                                  );
                                }}
                                className="rounded border border-[var(--border)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] hover:border-[var(--amber-warning)]"
                              >
                                Reset Paper Account
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
                          <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={confirmFlattenChecked}
                              onChange={(e) => setConfirmFlattenChecked(e.target.checked)}
                              className="accent-[var(--red-risk)]"
                            />
                            <span>
                              Confirm cancelling all open paper orders &amp; closing all paper positions
                            </span>
                          </label>
                          <button
                            type="button"
                            disabled={!confirmFlattenChecked || flattening}
                            onClick={async () => {
                              setFlattening(true);
                              const res = await flattenPaperAccount('Risk panel manual flatten');
                              setFlattenSummary(
                                res.verifiedFlat
                                  ? `Account verified FLAT (${res.cancelledOrderIds.length} cancelled, ${res.closingOrderIds.length} closed in ${res.durationMs}ms).`
                                  : `Flatten partial failure: ${res.failures.map((f) => `${f.target}: ${f.error}`).join('; ')}`
                              );
                              setConfirmFlattenChecked(false);
                              setFlattening(false);
                            }}
                            className="rounded border border-[var(--red-risk)] bg-[var(--red-muted)] px-3 py-1 text-[11px] font-semibold text-[var(--red-risk)] disabled:opacity-40"
                          >
                            {flattening ? 'Flattening...' : 'Flatten Paper Account'}
                          </button>
                        </div>

                        {flattenSummary && (
                          <div className="rounded border border-[var(--cyan-hyperiv)]/40 bg-[var(--bg-panel)] px-2.5 py-1 text-[11px]">
                            {flattenSummary}
                          </div>
                        )}
                        {resetSummary && (
                          <div className="rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2.5 py-1 text-[11px]">
                            {resetSummary}
                          </div>
                        )}
                      </div>
                    </>
                  );
                })()}

                {reconciliationReports.length > 0 && (
                  <div className="space-y-1 max-h-28 overflow-y-auto">
                    {reconciliationReports.slice(0, 3).map((r) => (
                      <div
                        key={r.reportId}
                        className="flex items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2 py-1 text-[10px]"
                      >
                        <span>
                          {r.reportId}: {r.status} ({r.differences.length} diffs)
                        </span>
                        {r.status === 'RECONCILIATION_REQUIRED' && (
                          <button
                            type="button"
                            onClick={() =>
                              void resolveReconciliation(
                                r.reportId,
                                'Operator manually verified venue state'
                              )
                            }
                            className="text-[var(--cyan-hyperiv)] hover:underline"
                          >
                            Resolve Manually
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </WorkspacePanel>
        );

      case 'circuit-breaker-card':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="risk"
            title="Hypothetical Position Builder (User-Entered Only)"
            subtitle="HYPOTHETICAL POSITION STRESS — NOT ACCOUNT MARGIN"
            critical
            statusStrip={
              <span className="font-mono-num">
                {hypotheticalContracts.length} Hypothetical Contracts · Max Loss{' '}
                {formatUsd(stress.maxLossUsd)}
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <StatusBadge
                label="HYPOTHETICAL POSITION STRESS — NOT ACCOUNT MARGIN"
                tone="cyan"
                compact
              />

              {selectedOption && (
                <div className="flex flex-wrap items-center gap-2 rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                  <span className="font-mono-num text-[var(--cyan-hyperiv)]">
                    {selectedOption.instrumentName}
                  </span>
                  <span className="font-mono-num text-[var(--text-muted)]">
                    IV{' '}
                    {selectedOption.impliedVolatility !== undefined
                      ? formatPct(selectedOption.impliedVolatility, 1)
                      : 'N/A'}
                  </span>
                  <label className="flex items-center gap-1 font-mono-num ml-auto">
                    <span className="text-[10px] text-[var(--text-muted)]">Qty:</span>
                    <input
                      type="number"
                      step={0.5}
                      value={qtyInput}
                      onChange={(e) => setQtyInput(Number(e.target.value))}
                      aria-label="Hypothetical contract quantity"
                      className="w-16 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-xs font-mono-num"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleAddSelected}
                    className="inline-flex items-center gap-1 rounded border border-[var(--cyan-hyperiv)]/60 bg-[var(--cyan-muted)] px-2 py-1 text-[11px] text-[var(--cyan-hyperiv)]"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Add Hypothetical Leg</span>
                  </button>
                </div>
              )}

              {hypotheticalContracts.length === 0 ? (
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-3 text-[11px] text-[var(--text-muted)]">
                  No hypothetical contracts entered. Select an active Deribit contract above and click &ldquo;Add Hypothetical Leg&rdquo; to evaluate BSM scenario PnL.
                </div>
              ) : (
                <div className="space-y-1 max-h-40 overflow-y-auto font-mono-num text-[11px]">
                  {hypotheticalContracts.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 py-1.5"
                    >
                      <span>
                        <strong className="text-[var(--cyan-hyperiv)]">{c.instrumentName}</strong>{' '}
                        (IV {formatPct(c.iv, 1)})
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step={0.5}
                          value={c.quantity}
                          aria-label={`Quantity for ${c.instrumentName}`}
                          onChange={(e) =>
                            updateHypotheticalQuantity(c.id, Number(e.target.value))
                          }
                          className="w-16 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-1 py-0.5 text-right"
                        />
                        <button
                          type="button"
                          onClick={() => removeHypotheticalContract(c.id)}
                          aria-label={`Remove ${c.instrumentName}`}
                          className="text-[var(--red-risk)] hover:opacity-80"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </WorkspacePanel>
        );

      case 'stress-matrix':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="risk"
            title="HYPOTHETICAL POSITION STRESS — NOT ACCOUNT MARGIN (Spot -15%..+15% × Vol -30%..+45%)"
            subtitle="BSM Repricing over User-Entered Hypothetical Legs Using Live Spot & Deribit IV"
            critical
            defaultWide
            headerRight={
              activeCell && hypotheticalContracts.length > 0 ? (
                <div className="font-mono-num text-[11px] flex items-center gap-2">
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
                    Hyp. PnL {formatSignedUsd(activeCell.pnlUsd, true)}
                  </span>
                </div>
              ) : null
            }
          >
            {hypotheticalContracts.length === 0 ? (
              <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-6 text-center text-xs text-[var(--text-muted)]">
                Add one or more hypothetical contracts above to calculate BSM scenario stress.
              </div>
            ) : (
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
                              : 'bg-[var(--amber-muted)] text-[var(--amber-warning)]';

                          return (
                            <td key={p} className="p-0.5">
                              <button
                                type="button"
                                onClick={() => setInspectedCell(cell)}
                                className={`w-full rounded px-1.5 py-1.5 ${bgClass} ${
                                  isSelected ? 'ring-2 ring-[var(--cyan-hyperiv)]' : ''
                                }`}
                              >
                                <div>{formatSignedUsd(cell.pnlUsd, true)}</div>
                                {cell.isMaxLoss && (
                                  <div className="text-[9px] uppercase">MIN</div>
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
            )}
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
                Risk, Reconciliation &amp; Hypothetical Stress Workbench
              </h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                Server-enforced 5% drawdown &amp; 50% cash-margin thresholds · Hypothetical BSM stress using live spot &amp; Deribit IV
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
