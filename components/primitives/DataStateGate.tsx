'use client';

import React from 'react';
import { AlertTriangle, Database, WifiOff } from 'lucide-react';
import { useCockpitStore } from '@/state/useCockpitStore';
import { StatusBadge } from '@/components/primitives/StatusBadge';

export function DataStateGate({
  moduleTitle,
  children,
}: {
  moduleTitle: string;
  children: React.ReactNode;
}) {
  const dataViewState = useCockpitStore((s) => s.dataViewState);
  const providerHealth = useCockpitStore((s) => s.providerHealth);

  return (
    <div className="space-y-2">
      {dataViewState === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--cyan-hyperiv)]/40 bg-[var(--cyan-muted)] px-3 py-1.5 text-xs"
        >
          <StatusBadge label="CONNECTING PUBLIC FEEDS" tone="cyan" compact />
          <span className="text-[11px] text-[var(--text-muted)] font-mono-num">
            Loading live Deribit &amp; Binance snapshots for {moduleTitle}...
          </span>
        </div>
      )}

      {dataViewState === 'empty' && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs"
        >
          <div className="flex items-center gap-2">
            <Database className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            <span className="text-[11px] text-[var(--text-muted)]">
              No active contracts returned yet for {moduleTitle}; waiting for Deribit / Paper Market snapshot.
            </span>
          </div>
        </div>
      )}

      {dataViewState === 'error' && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--red-risk)]/60 bg-[var(--red-muted)] px-3 py-1.5 text-xs"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-[var(--red-risk)]" aria-hidden="true" />
            <StatusBadge label="PUBLIC FEED ERROR" tone="breach" compact />
            <span className="font-mono-num text-[11px] text-[var(--text-primary)]">
              Deribit: {providerHealth.deribit.lastError ?? 'Unavailable'} | Binance:{' '}
              {providerHealth.binance.lastError ?? 'Unavailable'}
            </span>
          </div>
        </div>
      )}

      {(dataViewState === 'stale' || dataViewState === 'disconnected') && (
        <div
          role="status"
          aria-live="polite"
          className={`flex flex-wrap items-center justify-between gap-2 rounded border px-3 py-1.5 text-xs ${
            dataViewState === 'disconnected'
              ? 'border-[var(--red-risk)]/60 bg-[var(--red-muted)] text-[var(--text-primary)]'
              : 'border-[var(--amber-warning)]/60 bg-[var(--amber-muted)] text-[var(--text-primary)]'
          }`}
        >
          <div className="flex items-center gap-2">
            {dataViewState === 'disconnected' ? (
              <WifiOff className="h-3.5 w-3.5 text-[var(--red-risk)]" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 text-[var(--amber-warning)]" aria-hidden="true" />
            )}
            <StatusBadge
              label={dataViewState === 'disconnected' ? 'DISCONNECTED' : 'STALE'}
              tone={dataViewState === 'disconnected' ? 'breach' : 'warning'}
              compact
            />
            <span className="font-mono-num">
              {dataViewState === 'disconnected'
                ? 'Public WebSocket feeds disconnected. Attempting exponential backoff reconnect.'
                : `Feed freshness exceeded threshold (Deribit age: ${providerHealth.deribit.ageMs ?? '--'} ms, Binance age: ${providerHealth.binance.ageMs ?? '--'} ms). Displaying last received quote with STALE status.`}
            </span>
          </div>
        </div>
      )}
      {children}
    </div>
  );
}
