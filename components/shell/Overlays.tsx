'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Award,
  Bell,
  CheckCircle2,
  Keyboard,
  OctagonX,
  ShieldCheck,
  X,
} from 'lucide-react';
import { evaluateActionChecklist } from '@/lib/calculations';
import { formatTimestampTime, formatVolPts } from '@/lib/formatters';
import { useCockpitStore } from '@/state/useCockpitStore';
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
      aria-label="Alerts and Audit History Drawer"
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
    >
      <div className="w-full max-w-xl h-full bg-[var(--bg-panel)] border-l border-[var(--border)] flex flex-col">
        <header className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5 bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[var(--amber-warning)]" aria-hidden="true" />
            <h2 className="text-xs font-bold uppercase tracking-wider">
              Alerts &amp; Audit History ({alerts.filter((a) => !a.acknowledged).length} Active)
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
          {filtered.map((alert) => (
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
                  <span className="text-[10px] uppercase text-[var(--text-muted)]">
                    [{alert.module}]
                  </span>
                </div>
                <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
                  {formatTimestampTime(alert.timestamp)} · {alert.freshnessMs}ms
                </span>
              </div>

              <div className="font-semibold text-[var(--text-primary)]">{alert.title}</div>
              <p className="text-[11px] text-[var(--text-muted)]">{alert.message}</p>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[10px] text-[var(--text-muted)]">
                  Source: {alert.source}
                  {alert.acknowledgedAt && ` · Acked at ${formatTimestampTime(alert.acknowledgedAt)}`}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (alert.symbol !== 'ALL' && alert.symbol !== 'PORTFOLIO') {
                        selectSymbol(alert.symbol);
                      }
                      setOpen(false);
                      router.push('/hyperiv');
                    }}
                    className="rounded border border-[var(--border)] px-2 py-0.5 text-[11px] hover:border-[var(--cyan-hyperiv)]"
                  >
                    Inspect Surface
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (alert.symbol !== 'ALL' && alert.symbol !== 'PORTFOLIO') {
                        selectSymbol(alert.symbol);
                      }
                      setOpen(false);
                      router.push('/');
                    }}
                    className="rounded border border-[var(--border)] px-2 py-0.5 text-[11px] hover:border-[var(--cyan-hyperiv)]"
                  >
                    View Position
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (alert.symbol !== 'ALL' && alert.symbol !== 'PORTFOLIO') {
                        selectSymbol(alert.symbol);
                      }
                      setOpen(false);
                      router.push('/risk');
                    }}
                    className="rounded border border-[var(--border)] px-2 py-0.5 text-[11px] hover:border-[var(--cyan-hyperiv)]"
                  >
                    Open Stress Test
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
          ))}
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
    { key: 'R', desc: 'Reset HyperIV 3D surface camera & bounds or active chart view' },
    { key: 'A', desc: 'Open Alerts & Audit History drawer' },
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
          <p className="text-[11px] text-[var(--text-muted)] pt-1">
            Safety Rule: Destructive or halt controls (such as Master Kill Switch) are never bound to unconfirmed keys.
          </p>
        </div>
      </div>
    </div>
  );
}

export function ResearchMetricsDrawer() {
  const open = useCockpitStore((s) => s.researchMetricsOpen);
  const setOpen = useCockpitStore((s) => s.setResearchMetricsOpen);
  const metrics = useCockpitStore((s) => s.researchMetrics);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PRD Model-Acceptance & Research Metrics"
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
    >
      <div className="w-full max-w-2xl h-full bg-[var(--bg-panel)] border-l border-[var(--border)] flex flex-col">
        <header className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2.5 bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <h2 className="text-xs font-bold uppercase tracking-wider">
              PRD Model-Acceptance &amp; Research Metrics (Simulated)
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Research Metrics Drawer"
            className="rounded p-1 hover:bg-[var(--bg-base)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="p-4 overflow-y-auto space-y-3 text-xs">
          <div className="rounded border border-[var(--cyan-hyperiv)]/40 bg-[var(--cyan-muted)] px-3 py-2 text-[11px] text-[var(--text-primary)]">
            <strong>Research-Only Acceptance Benchmark:</strong> Tracks simulated rolling model accuracy, CPU inference budgets, and risk thresholds against PRD targets.
          </div>

          <div className="overflow-x-auto rounded border border-[var(--border)]">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--bg-elevated)] text-[10px] uppercase text-[var(--text-muted)]">
                  <th className="px-2.5 py-2">Metric</th>
                  <th className="px-2.5 py-2">Simulated Value</th>
                  <th className="px-2.5 py-2">Target</th>
                  <th className="px-2.5 py-2">Window</th>
                  <th className="px-2.5 py-2">Status</th>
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
                        tone={m.status === 'PASS' ? 'normal' : m.status === 'WARN' ? 'warning' : 'breach'}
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

export function ActionChecklistModal() {
  const modal = useCockpitStore((s) => s.actionModal);
  const close = useCockpitStore((s) => s.closeSimulatedAction);
  const confirm = useCockpitStore((s) => s.confirmSimulatedAction);
  const telemetry = useCockpitStore((s) => s.telemetry);
  const surfaceStatus = useCockpitStore((s) => s.surfaceStatus);
  const surfaceFreshnessMs = useCockpitStore((s) => s.surfaceFreshnessMs);
  const straddles = useCockpitStore((s) => s.straddles);
  const risk = useCockpitStore((s) => s.risk);
  const isHalted = useCockpitStore((s) => s.isHalted);

  const [note, setNote] = useState('');

  if (!modal.open) return null;

  const position = straddles.find((s) => s.symbol === modal.symbol) ?? straddles[0];
  const checklist = evaluateActionChecklist({
    telemetry,
    surfaceStatus,
    surfaceFreshnessMs,
    selectedPosition: position,
    risk,
    isHalted,
  });

  const hasBlock = checklist.some((item) => item.status === 'BLOCK');

  const actionTitleMap = {
    INSPECT_SPREAD: 'Inspect IV / RV Spread',
    SIMULATE_HEDGE: 'Prepare & Confirm Simulated Hedge',
    OPEN_STRESS_TEST: 'Run Contextual Stress Test Preview',
    PREPARE_RESEARCH_TICKET: 'Prepare Research Ticket (Simulated)',
    PAUSE_SIMULATED_STRATEGY: 'Pause / Resume Simulated Strategy',
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="action-checklist-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-xl rounded border border-[var(--cyan-hyperiv)]/60 bg-[var(--bg-panel)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <h2 id="action-checklist-title" className="text-xs font-bold uppercase tracking-wider">
              {actionTitleMap[modal.actionType]}
            </h2>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close Simulation Action Modal"
            className="rounded p-1 hover:bg-[var(--bg-base)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="p-4 space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5">
            <div>
              <div className="text-[10px] text-[var(--text-muted)] uppercase">Instrument</div>
              <div className="font-mono-num text-[var(--cyan-hyperiv)] font-medium">
                {modal.symbol}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--text-muted)] uppercase">IV/RV Spread</div>
              <div className="font-mono-num text-[var(--text-primary)]">
                {position ? formatVolPts(position.ivRvSpread) : '--'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--text-muted)] uppercase">Risk State</div>
              <div className="font-mono-num uppercase text-[var(--text-primary)]">
                {risk.thresholdState}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--text-muted)] uppercase">Execution Mode</div>
              <StatusBadge label="SIMULATION ONLY" tone="cyan" compact />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Pre-Action Validation Checklist (6 Checks)
            </div>
            {checklist.map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 py-1.5"
              >
                <div className="flex items-start gap-2">
                  {item.status === 'PASS' ? (
                    <CheckCircle2
                      className="h-3.5 w-3.5 text-[var(--green-profit)] mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                  ) : item.status === 'WARN' ? (
                    <AlertTriangle
                      className="h-3.5 w-3.5 text-[var(--amber-warning)] mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <OctagonX
                      className="h-3.5 w-3.5 text-[var(--red-risk)] mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">{item.label}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">{item.explanation}</div>
                  </div>
                </div>
                <StatusBadge
                  label={item.status}
                  tone={
                    item.status === 'PASS'
                      ? 'normal'
                      : item.status === 'WARN'
                        ? 'warning'
                        : 'breach'
                  }
                  compact
                />
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <label htmlFor="sim-action-note" className="block text-[11px] text-[var(--text-muted)]">
              Audit Note (recorded locally in simulated audit log; no order sent)
            </label>
            <input
              id="sim-action-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={`Research simulation for ${modal.symbol}`}
              className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2.5 py-1.5 text-xs font-mono-num text-[var(--text-primary)] focus:border-[var(--cyan-hyperiv)] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <span className="text-[11px] text-[var(--text-muted)]">
              {hasBlock
                ? 'Blocked by validation checklist — resolve BLOCK items first.'
                : 'Confirmation logs an audit event without transmitting any exchange order.'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={close}
                className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-3 py-1.5 text-xs hover:border-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={hasBlock}
                onClick={() => {
                  confirm(note);
                  setNote('');
                }}
                className="rounded border border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--cyan-hyperiv)] hover:bg-[var(--cyan-hyperiv)]/25 disabled:opacity-35 disabled:cursor-not-allowed"
              >
                Confirm Simulation &amp; Write Audit
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
