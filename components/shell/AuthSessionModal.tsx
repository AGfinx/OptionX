'use client';

import React, { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, UserCheck, X } from 'lucide-react';
import { usePlatformStore } from '@/state/usePlatformStore';
import { StatusBadge } from '@/components/primitives/StatusBadge';

type ActiveSessionRow = {
  sessionId: string;
  deviceLabel: string;
  mfaVerified: boolean;
  expiresAt: string;
  revokedAt?: string;
};

export function AuthSessionModal() {
  const open = usePlatformStore((s) => s.authModalOpen);
  const setOpen = usePlatformStore((s) => s.setAuthModalOpen);
  const authenticated = usePlatformStore((s) => s.authenticated);
  const session = usePlatformStore((s) => s.session);
  const organization = usePlatformStore((s) => s.organization);
  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const lastApiError = usePlatformStore((s) => s.lastApiError);
  const login = usePlatformStore((s) => s.login);
  const verifyMfa = usePlatformStore((s) => s.verifyMfa);
  const switchMode = usePlatformStore((s) => s.switchMode);
  const logout = usePlatformStore((s) => s.logout);

  const [email, setEmail] = useState('trader@hyperiv.local');
  const [password, setPassword] = useState('HyperIV-Dev!2026');
  const [mfaCode, setMfaCode] = useState('123456');
  const [devices, setDevices] = useState<ActiveSessionRow[]>([]);

  useEffect(() => {
    if (open && authenticated) {
      fetch('/api/auth/sessions')
        .then((r) => (r.ok ? (r.json() as Promise<{ sessions?: ActiveSessionRow[] }>) : { sessions: [] }))
        .then((d) => setDevices(d.sessions ?? []))
        .catch(() => setDevices([]));
    }
  }, [open, authenticated]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account Authentication, RBAC & MFA"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-lg rounded border border-[var(--border)] bg-[var(--bg-panel)] shadow-2xl text-xs">
        <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <h2 className="font-bold uppercase tracking-wider">
              Commercial Auth, RBAC &amp; MFA Session
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Auth Dialog"
            className="rounded p-1 hover:bg-[var(--bg-base)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="p-4 space-y-3">
          {lastApiError && (
            <div className="rounded border border-[var(--red-risk)]/60 bg-[var(--red-muted)] px-3 py-1.5 text-[var(--red-risk)] font-mono-num">
              {lastApiError}
            </div>
          )}

          {!authenticated ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await login(email, password);
              }}
              className="space-y-3"
            >
              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 text-[11px] text-[var(--text-muted)] space-y-1">
                <div>
                  Sessions use <strong>HttpOnly</strong> signed cookies — no tokens or secrets are stored in <code>localStorage</code>.
                </div>
                <div className="font-mono-num text-[10px]">
                  Dev Roles: viewer@ / researcher@ / trader@ / risk@ / ops@ / admin@hyperiv.local
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="auth-email" className="block text-[11px] text-[var(--text-muted)]">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2.5 py-1.5 font-mono-num"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="auth-pw" className="block text-[11px] text-[var(--text-muted)]">
                  Password
                </label>
                <input
                  id="auth-pw"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2.5 py-1.5 font-mono-num"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  'viewer@hyperiv.local',
                  'trader@hyperiv.local',
                  'risk@hyperiv.local',
                  'admin@hyperiv.local',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setEmail(preset)}
                    className="rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 font-mono-num text-[10px] hover:border-[var(--cyan-hyperiv)]"
                  >
                    {preset.split('@')[0]}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                className="w-full rounded border border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] py-1.5 font-semibold text-[var(--cyan-hyperiv)]"
              >
                Sign In (HttpOnly Session)
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-1.5 font-mono-num">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold text-[var(--cyan-hyperiv)]">
                    <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{session?.displayName}</span>
                  </span>
                  <StatusBadge label={session?.role ?? 'VIEWER'} tone="cyan" compact />
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {session?.email} · Org: {organization?.name} ({session?.orgId})
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <StatusBadge
                    label={session?.mfaVerified ? 'MFA VERIFIED' : 'MFA REQUIRED'}
                    tone={session?.mfaVerified ? 'normal' : 'warning'}
                    compact
                  />
                  <span className="text-[10px] text-[var(--text-muted)]">
                    Session expires: {session?.expiresAt?.slice(11, 19)}Z
                  </span>
                </div>
              </div>

              {!session?.mfaVerified && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await verifyMfa(mfaCode);
                  }}
                  className="flex items-center gap-2 rounded border border-[var(--amber-warning)]/50 bg-[var(--amber-muted)] p-2.5"
                >
                  <ShieldCheck className="h-4 w-4 text-[var(--amber-warning)] shrink-0" />
                  <input
                    type="text"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    aria-label="MFA Verification Code"
                    placeholder="123456 or webauthn:"
                    className="flex-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
                  />
                  <button
                    type="submit"
                    className="rounded border border-[var(--amber-warning)] px-2.5 py-1 font-semibold text-[var(--amber-warning)]"
                  >
                    Verify MFA
                  </button>
                </form>
              )}

              <div className="space-y-1">
                <div className="text-[10px] uppercase text-[var(--text-muted)] font-semibold">
                  Active Org Sessions ({devices.length})
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1 font-mono-num text-[10px]">
                  {devices.map((d) => (
                    <div
                      key={d.sessionId}
                      className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2 py-1"
                    >
                      <span className="truncate max-w-[260px]">
                        {d.sessionId} · {d.deviceLabel}
                      </span>
                      <span className={d.revokedAt ? 'text-[var(--red-risk)]' : 'text-[var(--green-profit)]'}>
                        {d.revokedAt ? 'REVOKED' : 'ACTIVE'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                {session?.mfaVerified && operatingMode !== 'PAPER_TRADING' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await switchMode('PAPER_TRADING', {
                        reason: 'Enabled paper trading from session modal',
                      });
                      if (ok) setOpen(false);
                    }}
                    className="rounded border border-[var(--amber-warning)] bg-[var(--amber-muted)] px-3 py-1 font-semibold text-[var(--amber-warning)]"
                  >
                    Enable PAPER_TRADING Mode
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => logout()}
                  className="rounded border border-[var(--red-risk)]/60 bg-[var(--red-muted)] px-3 py-1 text-[var(--red-risk)] ml-auto"
                >
                  Sign Out &amp; Revoke Session
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
