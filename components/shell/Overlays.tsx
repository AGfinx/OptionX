'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Award, Bell, Keyboard, X } from 'lucide-react';
import { formatTimestampTime } from '@/lib/formatters';
import {
  getResearchMetricsSummary,
  useCockpitStore,
} from '@/state/useCockpitStore';
import { StatusBadge } from '@/components/primitives/StatusBadge';

export function AlertDrawer() {
  const router = useRouter();
  const open = useCockpitStore((s) => s.alertDrawerOpen);
  const setOpen = useCockpitStore((s) => s.setAlertDrawerOpen);
  const alerts = useCockpitStore((s) => s.alerts);
  const acknowledgeAlert = useCockpitStore((s) => s.acknowledgeAlert);
  const acknowledgeAllAlerts = useCockpitStore((s) => s.acknowledgeAllAlerts);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'ACKNOWLEDGED'>('ALL');

  if (!open) return null;

  const filtered = alerts.filter((a) => {
    if (filter === 'ACTIVE') return !a.acknowledged;
    if (filter === 'ACKNOWLEDGED') return a.acknowledged;
    return true;
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Provider Alerts and Event History Drawer"
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
    >
      <div className="w-full max-w-xl h-full bg-[var(--bg-panel)] border-l border-[var(--border)] flex flex-col">
        <header className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5 bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[var(--amber-warning)]" aria-hidden="true" />
            <h2 className="text-xs font-bold uppercase tracking-wider">
              Provider Alerts &amp; Events ({alerts.filter((a) => !a.acknowledged).length} Active)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={acknowledgeAllAlerts}
              className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 text-[11px] hover:border-[var(--green-profit)]"
            >
              Acknowledge All
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close Alerts Drawer"
              className="rounded p-1 hover:bg-[var(--bg-base)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="px-4 py-2 border-b border-[var(--border-subtle)] flex items-center gap-1.5 text-[11px]">
          {(['ALL', 'ACTIVE', 'ACKNOWLEDGED'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded px-2 py-0.5 border ${
                filter === tab
                  ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)]'
                  : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {filtered.length === 0 ? (
            <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-4 text-center text-xs text-[var(--text-muted)]">
              No feed warnings or reconnect alerts recorded in this session.
            </div>
          ) : (
            filtered.map((alert) => (
              <div
                key={alert.id}
                className={`rounded border p-3 text-xs space-y-1.5 ${
                  alert.acknowledged
                    ? 'border-[var(--border-subtle)] bg-[var(--bg-base)]/60 opacity-80'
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
                    {formatTimestampTime(alert.timestamp)}
                    {alert.freshnessMs !== null ? ` · ${alert.freshnessMs}ms` : ''}
                  </span>
                </div>

                <div className="font-semibold text-[var(--text-primary)]">{alert.title}</div>
                <p className="text-[11px] text-[var(--text-muted)]">{alert.message}</p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] text-[var(--text-muted)]">
                    Source: {alert.source}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (alert.symbol !== 'ALL' && alert.symbol !== 'PORTFOLIO') {
                          selectSymbol(alert.symbol);
                        }
                        setOpen(false);
                        router.push('/diagnostics');
                      }}
                      className="rounded border border-[var(--border)] px-2 py-0.5 text-[11px] hover:border-[var(--cyan-hyperiv)]"
                    >
                      Open Diagnostics
                    </button>
                    {!alert.acknowledged && (
                      <button
                        type="button"
                        onClick={() => acknowledgeAlert(alert.id)}
                        className="rounded border border-[var(--green-profit)]/60 bg-[var(--green-muted)] px-2 py-0.5 text-[11px] text-[var(--green-profit)]"
                      >
                        Acknowledge
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function ShortcutHelpModal() {
  const open = useCockpitStore((s) => s.shortcutHelpOpen);
  const setOpen = useCockpitStore((s) => s.setShortcutHelpOpen);

  if (!open) return null;

  const shortcuts = [
    { key: '/', desc: 'Focus global symbol filter / search' },
    { key: '1 - 6', desc: 'Switch cockpit modules (Dashboard, HyperIV, OPHR, Pricing, Risk, Diagnostics)' },
    { key: 'R', desc: 'Reset HyperIV 3D surface camera & bounds' },
    { key: 'A', desc: 'Open Provider Alerts drawer' },
    { key: 'Esc', desc: 'Close active overlay, modal, or drawer' },
    { key: '?', desc: 'Open keyboard shortcuts reference' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcut-help-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div className="w-full max-w-md rounded border border-[var(--border)] bg-[var(--bg-panel)]">
        <header className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5 bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <h2 id="shortcut-help-title" className="text-xs font-bold uppercase tracking-wider">
              Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Shortcuts Help"
            className="rounded p-1 hover:bg-[var(--bg-base)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="p-4 space-y-2 text-xs">
          {shortcuts.map((s) => (
            <div
              key={s.key}
              className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-1.5"
            >
              <span className="text-[var(--text-primary)]">{s.desc}</span>
              <kbd className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 font-mono-num text-[11px] text-[var(--cyan-hyperiv)] shrink-0">
                {s.key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ResearchMetricsDrawer() {
  const open = useCockpitStore((s) => s.researchMetricsOpen);
  const setOpen = useCockpitStore((s) => s.setResearchMetricsOpen);
  const options = useCockpitStore((s) => s.options);
  const surfaceBuildMs = useCockpitStore((s) => s.surfaceBuildMs);
  const providerHealth = useCockpitStore((s) => s.providerHealth);

  if (!open) return null;

  const metrics = getResearchMetricsSummary({
    options,
    surfaceBuildMs,
    providerHealth,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Model & System Readiness Metrics"
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
    >
      <div className="w-full max-w-2xl h-full bg-[var(--bg-panel)] border-l border-[var(--border)] flex flex-col">
        <header className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5 bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <h2 className="text-xs font-bold uppercase tracking-wider">
              System &amp; Model Availability Status (Public Data Mode)
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Metrics Drawer"
            className="rounded p-1 hover:bg-[var(--bg-base)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="p-4 overflow-y-auto space-y-3 text-xs">
          <div className="rounded border border-[var(--amber-warning)]/40 bg-[var(--amber-muted)] px-3 py-2 text-[11px] text-[var(--text-primary)]">
            <strong>Honest Public-Data Reporting:</strong> Metrics requiring private trading accounts, live execution, or a connected HyperIV/OPHR model server are explicitly marked UNAVAILABLE.
          </div>

          <div className="overflow-x-auto rounded border border-[var(--border)]">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--bg-elevated)] text-[10px] uppercase text-[var(--text-muted)]">
                  <th className="px-2.5 py-2">Metric</th>
                  <th className="px-2.5 py-2">Observed / Status</th>
                  <th className="px-2.5 py-2">Target</th>
                  <th className="px-2.5 py-2">Scope</th>
                  <th className="px-2.5 py-2">State</th>
                </tr>
              </thead>
              <tbody>
                {metrics.map((m) => (
                  <tr
                    key={m.id}
                    className="border-b border-[var(--border-subtle)] hover:bg-[var(--bg-row-hover)]"
                  >
                    <td className="px-2.5 py-2 font-medium text-[var(--text-primary)]">
                      {m.label}
                    </td>
                    <td className="px-2.5 py-2 font-mono-num text-[var(--cyan-hyperiv)]">
                      {m.currentDisplay}
                    </td>
                    <td className="px-2.5 py-2 font-mono-num text-[var(--text-muted)]">
                      {m.targetDisplay}
                    </td>
                    <td className="px-2.5 py-2 text-[var(--text-muted)]">{m.window}</td>
                    <td className="px-2.5 py-2">
                      <StatusBadge
                        label={m.status}
                        tone={
                          m.status === 'PASS'
                            ? 'normal'
                            : m.status === 'WARN'
                              ? 'warning'
                              : 'muted'
                        }
                        compact
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
