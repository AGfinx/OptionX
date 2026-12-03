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

  if (dataViewState === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded border border-[var(--border)] bg-[var(--bg-panel)] p-4"
      >
        <div className="flex items-center justify-between mb-3">
          <StatusBadge label="CONNECTING PUBLIC FEEDS" tone="cyan" />
          <span className="text-xs text-[var(--text-muted)] font-mono-num">
            Loading live Deribit &amp; Binance snapshots for {moduleTitle}...
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 animate-pulse">
          <div className="h-24 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]" />
          <div className="h-24 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]" />
          <div className="h-24 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]" />
        </div>
      </div>
    );
  }

  if (dataViewState === 'empty') {
    return (
      <div className="rounded border border-[var(--border)] bg-[var(--bg-panel)] p-6 text-center">
        <Database className="h-6 w-6 text-[var(--text-muted)] mx-auto mb-2" aria-hidden="true" />
        <div className="text-sm font-semibold text-[var(--text-primary)]">
          No Active Options Returned by Deribit Public API in {moduleTitle}
        </div>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Waiting for active non-expired BTC/ETH option contracts from Deribit.
        </p>
      </div>
    );
  }

  if (dataViewState === 'error') {
    return (
      <div
        role="alert"
        className="rounded border border-[var(--red-risk)]/60 bg-[var(--bg-panel)] p-5"
      >
        <div className="flex items-center justify-between">
          <StatusBadge label="PUBLIC FEED ERROR" tone="breach" />
        </div>
        <div className="mt-2 flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
          <AlertTriangle className="h-4 w-4 text-[var(--red-risk)]" aria-hidden="true" />
          <span>Unable to load live public feeds for {moduleTitle}</span>
        </div>
        <p className="mt-1 text-xs text-[var(--text-muted)] font-mono-num">
          Deribit: {providerHealth.deribit.lastError ?? 'Unavailable'} | Binance:{' '}
          {providerHealth.binance.lastError ?? 'Unavailable'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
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
