'use client';

import React from 'react';
import { AlertTriangle, Database, RefreshCw, WifiOff } from 'lucide-react';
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
  const setDataViewState = useCockpitStore((s) => s.setDataViewState);

  if (dataViewState === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded border border-[var(--border)] bg-[var(--bg-panel)] p-4"
      >
        <div className="flex items-center justify-between mb-3">
          <StatusBadge label="LOADING STREAM" tone="cyan" />
          <span className="text-xs text-[var(--text-muted)] font-mono-num">
            Hydrating {moduleTitle} (Simulated)...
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
          No Active Simulated Positions or Snapshots in {moduleTitle}
        </div>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Simulated empty-state mode active. Restore seeded mock feed to resume telemetry.
        </p>
        <button
          type="button"
          onClick={() => setDataViewState('ready')}
          className="mt-3 inline-flex items-center gap-1.5 rounded border border-[var(--cyan-hyperiv)]/50 bg-[var(--cyan-muted)] px-3 py-1.5 text-xs text-[var(--cyan-hyperiv)] hover:bg-[var(--cyan-hyperiv)]/20"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Restore Simulated Data</span>
        </button>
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
          <StatusBadge label="STREAM ERROR" tone="breach" />
          <button
            type="button"
            onClick={() => setDataViewState('ready')}
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs hover:border-[var(--cyan-hyperiv)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reconnect Mock Stream</span>
          </button>
        </div>
        <div className="mt-2 flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
          <AlertTriangle className="h-4 w-4 text-[var(--red-risk)]" aria-hidden="true" />
          <span>Simulated provider error injected for {moduleTitle}</span>
        </div>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Schema validation or mock RPC snapshot failed (ERR_SIM_PROVIDER_TIMEOUT). No live orders impacted.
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
              label={dataViewState === 'disconnected' ? 'DISCONNECTED' : 'STALE DATA'}
              tone={dataViewState === 'disconnected' ? 'breach' : 'warning'}
              compact
            />
            <span className="font-mono-num">
              {dataViewState === 'disconnected'
                ? 'Simulated market feeds disconnected. Action checklists blocked.'
                : 'Feed freshness exceeded 2,500 ms SLA (4,850 ms). Displaying last cached snapshot.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDataViewState('ready')}
            className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[11px] hover:border-[var(--cyan-hyperiv)]"
          >
            Restore Feed
          </button>
        </div>
      )}
      {children}
    </div>
  );
}
