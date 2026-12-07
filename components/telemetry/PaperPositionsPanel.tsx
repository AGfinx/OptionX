'use client';

import React, { useState } from 'react';
import { formatSignedUsd, formatUsd } from '@/lib/formatters';
import { useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';
import { StatusBadge } from '@/components/primitives/StatusBadge';

type Props = {
  onOpenTicketTab: () => void;
};

export function PaperPositionsPanel({ onOpenTicketTab }: Props) {
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const positions = usePlatformStore((s) => s.positions);
  const setOrderPrefill = usePlatformStore((s) => s.setOrderPrefill);
  const closePaperPosition = usePlatformStore((s) => s.closePaperPosition);
  const [closingSymbol, setClosingSymbol] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  if (operatingMode === 'READ_ONLY') {
    return (
      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-4 text-xs font-mono-num text-[var(--amber-warning)]">
        PORTFOLIO ACCOUNT DATA NOT CONNECTED — Sign in and switch to PAPER_TRADING to track open paper positions.
      </div>
    );
  }

  if (positions.length === 0) {
    return (
      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-4 text-xs text-[var(--text-muted)]">
        No open paper positions. Submit a Market or marketable Limit paper order in the OMS &amp; Paper Ticket tab to open a simulated position.
      </div>
    );
  }

  return (
    <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[var(--text-primary)]">
          Open Paper Positions ({positions.length})
        </span>
        <StatusBadge label="SIMULATED PAPER POSITIONS" tone="warning" compact />
      </div>

      {actionMsg && (
        <div className="rounded border border-[var(--cyan-hyperiv)]/40 bg-[var(--cyan-muted)] px-2.5 py-1 text-[11px] font-mono-num text-[var(--cyan-hyperiv)]">
          {actionMsg}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[11px] font-mono-num">
          <thead>
            <tr className="border-b border-[var(--border)] text-[10px] uppercase text-[var(--text-muted)]">
              <th className="py-1.5 px-2">Symbol</th>
              <th className="py-1.5 px-2">Side</th>
              <th className="py-1.5 px-2 text-right">Qty</th>
              <th className="py-1.5 px-2 text-right">Avg Entry</th>
              <th className="py-1.5 px-2 text-right">Mark</th>
              <th className="py-1.5 px-2 text-right">Market Val</th>
              <th className="py-1.5 px-2 text-right">Unrealized</th>
              <th className="py-1.5 px-2 text-right">Realized</th>
              <th className="py-1.5 px-2 text-right">Δ / Θ / ν (Est.)</th>
              <th className="py-1.5 px-2 text-right">Margin</th>
              <th className="py-1.5 px-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => {
              const side = p.side ?? (p.netQuantity >= 0 ? 'LONG' : 'SHORT');
              const absQty = Math.abs(p.netQuantity);
              return (
                <tr key={p.positionId} className="border-b border-[var(--border-subtle)]">
                  <td className="py-1.5 px-2 text-[var(--cyan-hyperiv)] font-semibold">
                    {p.instrument}
                  </td>
                  <td className="py-1.5 px-2">
                    <StatusBadge
                      label={side}
                      tone={side === 'LONG' ? 'normal' : 'breach'}
                      compact
                    />
                  </td>
                  <td className="py-1.5 px-2 text-right">{absQty}</td>
                  <td className="py-1.5 px-2 text-right">{formatUsd(p.avgEntryPriceUsd)}</td>
                  <td className="py-1.5 px-2 text-right">{formatUsd(p.markPriceUsd)}</td>
                  <td className="py-1.5 px-2 text-right">
                    {formatUsd(p.marketValueUsd ?? p.markPriceUsd * p.netQuantity)}
                  </td>
                  <td
                    className={`py-1.5 px-2 text-right ${
                      p.unrealizedPnlUsd >= 0
                        ? 'text-[var(--green-profit)]'
                        : 'text-[var(--red-risk)]'
                    }`}
                  >
                    {formatSignedUsd(p.unrealizedPnlUsd)}
                  </td>
                  <td
                    className={`py-1.5 px-2 text-right ${
                      p.realizedPnlUsd >= 0
                        ? 'text-[var(--green-profit)]'
                        : 'text-[var(--red-risk)]'
                    }`}
                  >
                    {formatSignedUsd(p.realizedPnlUsd)}
                  </td>
                  <td className="py-1.5 px-2 text-right text-[var(--text-muted)]">
                    {(p.delta * p.netQuantity).toFixed(2)} /{' '}
                    {((p.theta ?? 0) * p.netQuantity).toFixed(1)} /{' '}
                    {((p.vega ?? 0) * p.netQuantity).toFixed(1)}
                  </td>
                  <td className="py-1.5 px-2 text-right">
                    {formatUsd(p.marginImpactUsd ?? 0)}
                  </td>
                  <td className="py-1.5 px-2 space-x-1 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        selectSymbol(p.instrument);
                        setOrderPrefill({
                          instrument: p.instrument,
                          side: p.netQuantity > 0 ? 'SELL' : 'BUY',
                          quantity: absQty,
                          orderType: 'MARKET',
                          reduceOnly: true,
                          strategyTag: 'close-via-ticket',
                        });
                        onOpenTicketTab();
                      }}
                      className="rounded border border-[var(--cyan-hyperiv)]/60 bg-[var(--cyan-muted)] px-1.5 py-0.5 text-[10px] text-[var(--cyan-hyperiv)]"
                    >
                      Close Ticket
                    </button>
                    <button
                      type="button"
                      disabled={closingSymbol === p.instrument}
                      onClick={async () => {
                        setClosingSymbol(p.instrument);
                        const res = await closePaperPosition(p.instrument);
                        setActionMsg(
                          res.error ??
                            `Submitted closing paper order ${res.order?.orderId ?? ''} (${res.order?.status ?? ''})`
                        );
                        setClosingSymbol(null);
                      }}
                      className="rounded border border-[var(--red-risk)] px-1.5 py-0.5 text-[10px] text-[var(--red-risk)] disabled:opacity-50"
                    >
                      {closingSymbol === p.instrument ? 'Closing...' : 'Close Now'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
