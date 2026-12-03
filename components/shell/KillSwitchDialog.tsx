'use client';

import React, { useState } from 'react';
import { OctagonX, ShieldAlert, X } from 'lucide-react';
import { useCockpitStore } from '@/state/useCockpitStore';

export function KillSwitchDialog() {
  const open = useCockpitStore((s) => s.killSwitchDialogOpen);
  const setOpen = useCockpitStore((s) => s.setKillSwitchDialogOpen);
  const triggerKillSwitch = useCockpitStore((s) => s.triggerKillSwitch);

  const [confirmText, setConfirmText] = useState('');
  const [ackChecked, setAckChecked] = useState(false);
  const [reason, setReason] = useState('Manual circuit-breaker drill / risk preservation');

  if (!open) return null;

  const canConfirm = ackChecked && confirmText.trim().toUpperCase() === 'HALT';

  const handleClose = () => {
    setConfirmText('');
    setAckChecked(false);
    setOpen(false);
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    triggerKillSwitch(reason.trim() || 'Manual operator confirmation');
    setConfirmText('');
    setAckChecked(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kill-switch-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-lg rounded border-2 border-[var(--red-risk)] bg-[var(--bg-panel)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--red-risk)]/50 bg-[var(--red-muted)] px-4 py-2.5">
          <div className="flex items-center gap-2 text-[var(--red-risk)]">
            <OctagonX className="h-5 w-5" aria-hidden="true" />
            <h2 id="kill-switch-title" className="text-sm font-bold uppercase tracking-wider">
              Master Circuit Breaker — Deliberate Confirmation
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close Kill Switch Dialog"
            className="rounded p-1 text-[var(--text-primary)] hover:bg-black/30"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={handleConfirm} className="p-4 space-y-3 text-xs">
          <div className="rounded border border-[var(--red-risk)]/40 bg-[var(--bg-base)] p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--red-risk)]">
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              <span>Explicit Simulated Effect</span>
            </div>
            <ul className="list-disc pl-5 space-y-1 text-[var(--text-primary)]">
              <li>Transitions cockpit circuit breaker immediately to <strong>HALTED</strong>.</li>
              <li>Blocks all simulated OP-Agent volatility timing, HR-Agent dynamic delta hedges, and C++/Rust routing previews.</li>
              <li>Writes a permanent <code>KILL_SWITCH</code> entry to the simulated audit event log.</li>
              <li><strong>Simulation Only:</strong> No real exchange orders or live liquidations are executed.</li>
            </ul>
          </div>

          <div className="space-y-1">
            <label htmlFor="kill-reason" className="block text-[11px] font-medium text-[var(--text-muted)]">
              Circuit-Breaker Trigger Reason
            </label>
            <input
              id="kill-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2.5 py-1.5 text-xs font-mono-num text-[var(--text-primary)] focus:border-[var(--red-risk)] focus:outline-none"
            />
          </div>

          <label className="flex items-start gap-2 cursor-pointer text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={ackChecked}
              onChange={(e) => setAckChecked(e.target.checked)}
              className="mt-0.5 accent-[var(--red-risk)]"
            />
            <span>
              I confirm this deliberate Master Circuit Breaker action to halt all simulated execution pipelines.
            </span>
          </label>

          <div className="space-y-1">
            <label htmlFor="kill-confirm-input" className="block text-[11px] font-medium text-[var(--text-muted)]">
              Type <span className="font-mono-num text-[var(--red-risk)] font-bold">HALT</span> to arm confirmation:
            </label>
            <input
              id="kill-confirm-input"
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="HALT"
              autoComplete="off"
              className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2.5 py-1.5 text-xs font-mono-num uppercase text-[var(--text-primary)] focus:border-[var(--red-risk)] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={handleClose}
              className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-3 py-1.5 text-xs text-[var(--text-primary)] hover:border-[var(--text-muted)]"
            >
              Cancel (Esc)
            </button>
            <button
              type="submit"
              disabled={!canConfirm}
              className="rounded border border-[var(--red-risk)] bg-[var(--red-risk)] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-35 disabled:cursor-not-allowed"
            >
              ENGAGE HALTED STATE
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
