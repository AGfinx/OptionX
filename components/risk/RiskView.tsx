'use client';

import React, { useMemo, useState } from 'react';
import { Plus, RefreshCw, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import { computeHypotheticalStressMatrix } from '@/lib/calculations';
import { formatPct, formatSignedUsd, formatUsd } from '@/lib/formatters';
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
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const account = usePlatformStore((s) => s.account);
  const positions = usePlatformStore((s) => s.positions);
  const riskLimits = usePlatformStore((s) => s.riskLimits);
  const reconciliationReports = usePlatformStore((s) => s.reconciliationReports);
  const runReconciliation = usePlatformStore((s) => s.runReconciliation);
  const resolveReconciliation = usePlatformStore((s) => s.resolveReconciliation);

  const [qtyInput, setQtyInput] = useState<number>(-1);
  const [inspectedCell, setInspectedCell] = useState<StressCell | null>(null);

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
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">
                      {account.accountType} Cash
                    </div>
                    <div className="font-semibold text-[var(--cyan-hyperiv)]">
                      {formatUsd(account.cashBalanceUsd)}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">
                      Maint Margin / Cap
                    </div>
                    <div>
                      {formatUsd(account.maintenanceMarginUsd)} /{' '}
                      {riskLimits ? `${(riskLimits.maxCashMarginRatio * 100).toFixed(0)}%` : '50%'}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">
                      Server Drawdown Cap
                    </div>
                    <div>
                      {riskLimits ? `${(riskLimits.maxDrawdownPct * 100).toFixed(1)}%` : '5.0%'}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">
                      Reconciliation
                    </div>
                    <StatusBadge
                      label={account.reconciliationStatus}
                      tone={account.reconciliationStatus === 'SYNCED' ? 'normal' : 'breach'}
                      compact
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Positions: {positions.length} · Venue: {account.venue}
                  </span>
                  <button
                    type="button"
                    onClick={() => void runReconciliation(account.accountId)}
                    className="inline-flex items-center gap-1 rounded border border-[var(--cyan-hyperiv)]/50 bg-[var(--cyan-muted)] px-2.5 py-1 text-[11px] text-[var(--cyan-hyperiv)]"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    <span>Run Account Reconciliation</span>
                  </button>
                </div>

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
