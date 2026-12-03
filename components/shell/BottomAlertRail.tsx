'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Check, ExternalLink } from 'lucide-react';
import { formatTimestampTime } from '@/lib/formatters';
import { useCockpitStore } from '@/state/useCockpitStore';
import { StatusBadge } from '@/components/primitives/StatusBadge';

export function BottomAlertRail() {
  const router = useRouter();
  const alerts = useCockpitStore((s) => s.alerts);
  const isHalted = useCockpitStore((s) => s.isHalted);
  const acknowledgeAlert = useCockpitStore((s) => s.acknowledgeAlert);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const setAlertDrawerOpen = useCockpitStore((s) => s.setAlertDrawerOpen);

  const activeAlerts = alerts.filter((a) => !a.acknowledged);
  const topAlert = activeAlerts[0] ?? alerts[0];

  const toneFor = (label: string) =>
    label === 'HALTED'
      ? 'halted'
      : label === 'BREACH'
        ? 'breach'
        : label === 'DEGRADED'
          ? 'warning'
          : 'normal';

  return (
    <footer
      aria-label="Bottom Alert Rail"
      className={`border-t px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
        isHalted
          ? 'border-[var(--red-risk)] bg-[var(--red-muted)]'
          : 'border-[var(--border)] bg-[var(--bg-panel)]'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={() => setAlertDrawerOpen(true)}
          className="inline-flex items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[11px] hover:border-[var(--cyan-hyperiv)]"
        >
          <Bell className="h-3 w-3 text-[var(--amber-warning)]" aria-hidden="true" />
          <span>Alerts (A)</span>
          <span className="font-mono-num rounded bg-[var(--amber-muted)] px-1 text-[10px] text-[var(--amber-warning)]">
            {activeAlerts.length} active
          </span>
        </button>

        {topAlert && (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <StatusBadge
              label={topAlert.stateLabel}
              tone={toneFor(topAlert.stateLabel)}
              compact
            />
            <span className="font-mono-num text-[11px] text-[var(--cyan-hyperiv)]">
              {topAlert.symbol}
            </span>
            <span className="text-[11px] text-[var(--text-primary)] truncate max-w-md">
              {topAlert.title}
            </span>
            <span className="text-[10px] font-mono-num text-[var(--text-muted)]">
              {formatTimestampTime(topAlert.timestamp)} · {topAlert.freshnessMs}ms
            </span>
          </div>
        )}
      </div>

      {topAlert && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (topAlert.symbol !== 'ALL' && topAlert.symbol !== 'PORTFOLIO') {
                selectSymbol(topAlert.symbol);
              }
              router.push('/hyperiv');
            }}
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)]"
          >
            <span>Inspect Surface</span>
            <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (topAlert.symbol !== 'ALL' && topAlert.symbol !== 'PORTFOLIO') {
                selectSymbol(topAlert.symbol);
              }
              router.push('/');
            }}
            className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)]"
          >
            View Position
          </button>

          <button
            type="button"
            onClick={() => {
              if (topAlert.symbol !== 'ALL' && topAlert.symbol !== 'PORTFOLIO') {
                selectSymbol(topAlert.symbol);
              }
              router.push('/risk');
            }}
            className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)]"
          >
            Open Stress Test
          </button>

          {!topAlert.acknowledged && (
            <button
              type="button"
              onClick={() => acknowledgeAlert(topAlert.id)}
              className="inline-flex items-center gap-1 rounded border border-[var(--green-profit)]/50 bg-[var(--green-muted)] px-2 py-0.5 text-[11px] text-[var(--green-profit)] hover:bg-[var(--green-profit)]/25"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>Acknowledge</span>
            </button>
          )}
        </div>
      )}
    </footer>
  );
}
