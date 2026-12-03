import crypto from 'node:crypto';
import { appendAuditEvent } from '@/server/audit/auditService';
import { getPlatformEnvironmentConfig } from '@/server/config/platformConfig';
import { getPlatformStore, hashPassword, verifyPassword } from '@/server/db/platformStore';
import type {
  PermissionAction,
  SessionRecord,
  UserRole,
} from '@/server/types/domain';

export const SESSION_COOKIE_NAME = 'hyperiv_session';
export const REFRESH_COOKIE_NAME = 'hyperiv_refresh';

const ROLE_PERMISSIONS: Record<UserRole, Set<PermissionAction>> = {
  VIEWER: new Set(['view_market_data', 'view_risk']),
  RESEARCHER: new Set(['view_market_data', 'view_risk', 'create_paper_order', 'manage_strategies']),
  TRADER: new Set([
    'view_market_data',
    'view_risk',
    'create_paper_order',
    'request_live_order',
    'manage_strategies',
  ]),
  RISK_MANAGER: new Set([
    'view_market_data',
    'view_risk',
    'create_paper_order',
    'approve_live_order',
    'change_risk_limits',
    'halt_system',
    'manage_strategies',
    'view_audit',
  ]),
  OPERATIONS_ADMIN: new Set([
    'view_market_data',
    'view_risk',
    'create_paper_order',
    'request_live_order',
    'approve_live_order',
    'change_risk_limits',
    'halt_system',
    'manage_strategies',
    'view_audit',
    'manage_admin',
  ]),
  PLATFORM_ADMIN: new Set([
    'view_market_data',
    'view_risk',
    'create_paper_order',
    'request_live_order',
    'approve_live_order',
    'change_risk_limits',
    'enable_live_trading',
    'halt_system',
    'manage_strategies',
    'view_audit',
    'manage_admin',
  ]),
};

export function hasPermission(role: UserRole, action: PermissionAction): boolean {
  return ROLE_PERMISSIONS[role]?.has(action) ?? false;
}

function getSigningKey(): string {
  return (
    process.env.SESSION_SIGNING_SECRET ??
    'dev-only-ephemeral-signing-key-replace-in-prod-env'
  );
}

function signTokenPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', getSigningKey())
    .update(payloadB64)
    .digest('base64url');
}

export function createSignedAccessToken(session: SessionRecord): string {
  const payload = {
    sid: session.sessionId,
    uid: session.userId,
    oid: session.orgId,
    role: session.role,
    exp: Date.parse(session.expiresAt),
  };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signTokenPayload(b64);
  return `${b64}.${sig}`;
}

export function verifySignedAccessToken(
  token: string | undefined
): SessionRecord | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  if (!b64 || !sig) return null;

  const expectedSig = signTokenPayload(b64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as {
      sid: string;
      exp: number;
    };
    if (Date.now() > parsed.exp) return null;
    const store = getPlatformStore();
    const session = store.sessions.get(parsed.sid);
    if (!session || session.revokedAt) return null;
    if (Date.now() > Date.parse(session.expiresAt)) return null;
    session.lastSeenAt = new Date().toISOString();
    return session;
  } catch {
    return null;
  }
}

export function loginWithPassword(params: {
  email: string;
  password: string;
  deviceLabel?: string;
  sourceIp?: string;
}):
  | {
      ok: true;
      session: SessionRecord;
      accessToken: string;
      refreshToken: string;
    }
  | { ok: false; error: string } {
  const store = getPlatformStore();
  const user = Array.from(store.users.values()).find(
    (u) => u.email.toLowerCase() === params.email.trim().toLowerCase()
  );

  if (!user || !user.isActive || !verifyPassword(params.password, user.passwordHash)) {
    appendAuditEvent({
      orgId: user?.orgId ?? 'GLOBAL',
      actorId: params.email,
      actorRole: user?.role ?? 'VIEWER',
      action: 'AUTH_LOGIN',
      target: 'SESSION',
      result: 'DENIED',
      sourceIp: params.sourceIp,
      deviceMetadata: params.deviceLabel,
    });
    return { ok: false, error: 'Invalid credentials or inactive account' };
  }

  const cfg = getPlatformEnvironmentConfig();
  const nowMs = Date.now();
  const refreshToken = crypto.randomBytes(32).toString('base64url');
  const refreshTokenHash = crypto
    .createHash('sha256')
    .update(refreshToken)
    .digest('hex');

  const session: SessionRecord = {
    sessionId: `ses-${crypto.randomUUID().slice(0, 12)}`,
    userId: user.userId,
    orgId: user.orgId,
    role: user.role,
    email: user.email,
    displayName: user.displayName,
    refreshTokenHash,
    deviceLabel: params.deviceLabel ?? 'Web Browser',
    sourceIp: params.sourceIp,
    mfaVerified: !user.mfaEnabled, // requires explicit MFA check if mfaEnabled
    expiresAt: new Date(nowMs + cfg.sessionTtlSeconds * 1000).toISOString(),
    createdAt: new Date(nowMs).toISOString(),
    lastSeenAt: new Date(nowMs).toISOString(),
  };

  store.sessions.set(session.sessionId, session);
  const accessToken = createSignedAccessToken(session);

  appendAuditEvent({
    orgId: user.orgId,
    actorId: user.userId,
    actorRole: user.role,
    action: 'AUTH_LOGIN',
    target: session.sessionId,
    afterState: { mfaRequired: user.mfaEnabled, deviceLabel: session.deviceLabel },
    result: 'SUCCESS',
    sourceIp: params.sourceIp,
    deviceMetadata: session.deviceLabel,
  });

  return { ok: true, session, accessToken, refreshToken };
}

export function verifySessionMfa(
  session: SessionRecord,
  codeOrPasskeyAssertion: string
): boolean {
  // Dev/test deterministic MFA code "123456" or passkey assertion prefix "webauthn:"
  const valid =
    codeOrPasskeyAssertion === '123456' ||
    codeOrPasskeyAssertion.startsWith('webauthn:');
  if (!valid) {
    appendAuditEvent({
      orgId: session.orgId,
      actorId: session.userId,
      actorRole: session.role,
      action: 'AUTH_MFA_VERIFY',
      target: session.sessionId,
      result: 'DENIED',
    });
    return false;
  }

  session.mfaVerified = true;
  appendAuditEvent({
    orgId: session.orgId,
    actorId: session.userId,
    actorRole: session.role,
    action: 'AUTH_MFA_VERIFY',
    target: session.sessionId,
    result: 'SUCCESS',
  });
  return true;
}

export function rotateRefreshSession(params: {
  sessionId: string;
  refreshToken: string;
}):
  | {
      ok: true;
      session: SessionRecord;
      accessToken: string;
      refreshToken: string;
    }
  | { ok: false; error: string } {
  const store = getPlatformStore();
  const existing = store.sessions.get(params.sessionId);
  if (!existing || existing.revokedAt) {
    return { ok: false, error: 'Session revoked or not found' };
  }

  const presentedHash = crypto
    .createHash('sha256')
    .update(params.refreshToken)
    .digest('hex');

  if (presentedHash !== existing.refreshTokenHash) {
    // Reuse detection: revoke compromised session immediately
    existing.revokedAt = new Date().toISOString();
    appendAuditEvent({
      orgId: existing.orgId,
      actorId: existing.userId,
      actorRole: existing.role,
      action: 'AUTH_REFRESH_REUSE_DETECTED',
      target: existing.sessionId,
      result: 'DENIED',
    });
    return { ok: false, error: 'Refresh token mismatch — session revoked' };
  }

  const cfg = getPlatformEnvironmentConfig();
  const nextRefresh = crypto.randomBytes(32).toString('base64url');
  existing.refreshTokenHash = crypto
    .createHash('sha256')
    .update(nextRefresh)
    .digest('hex');
  existing.expiresAt = new Date(
    Date.now() + cfg.sessionTtlSeconds * 1000
  ).toISOString();
  existing.lastSeenAt = new Date().toISOString();

  const accessToken = createSignedAccessToken(existing);
  return {
    ok: true,
    session: existing,
    accessToken,
    refreshToken: nextRefresh,
  };
}

export function revokeSession(
  sessionId: string,
  actor: { userId: string; orgId: string; role: UserRole }
): boolean {
  const store = getPlatformStore();
  const target = store.sessions.get(sessionId);
  if (!target || target.orgId !== actor.orgId) return false;
  if (
    target.userId !== actor.userId &&
    actor.role !== 'OPERATIONS_ADMIN' &&
    actor.role !== 'PLATFORM_ADMIN'
  ) {
    return false;
  }

  target.revokedAt = new Date().toISOString();
  appendAuditEvent({
    orgId: actor.orgId,
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'AUTH_SESSION_REVOKE',
    target: sessionId,
    result: 'SUCCESS',
  });
  return true;
}

export function listOrgSessions(orgId: string, userId?: string): SessionRecord[] {
  const store = getPlatformStore();
  return Array.from(store.sessions.values()).filter(
    (s) => s.orgId === orgId && (!userId || s.userId === userId)
  );
}

export function requestPasswordReset(email: string): { resetToken?: string } {
  const store = getPlatformStore();
  const user = Array.from(store.users.values()).find(
    (u) => u.email.toLowerCase() === email.trim().toLowerCase()
  );
  if (!user) return {};
  const token = crypto.randomBytes(24).toString('hex');
  store.passwordResetTokens.set(token, {
    userId: user.userId,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });
  appendAuditEvent({
    orgId: user.orgId,
    actorId: user.userId,
    actorRole: user.role,
    action: 'AUTH_PASSWORD_RESET_REQUEST',
    target: user.userId,
    result: 'SUCCESS',
  });
  return { resetToken: token };
}

export function completePasswordReset(
  token: string,
  newPassword: string
): boolean {
  const store = getPlatformStore();
  const entry = store.passwordResetTokens.get(token);
  if (!entry || Date.now() > entry.expiresAt || newPassword.length < 10) {
    return false;
  }
  const user = store.users.get(entry.userId);
  if (!user) return false;

  user.passwordHash = hashPassword(newPassword);
  store.passwordResetTokens.delete(token);
  // Revoke all active sessions on password reset
  for (const s of store.sessions.values()) {
    if (s.userId === user.userId && !s.revokedAt) {
      s.revokedAt = new Date().toISOString();
    }
  }
  appendAuditEvent({
    orgId: user.orgId,
    actorId: user.userId,
    actorRole: user.role,
    action: 'AUTH_PASSWORD_RESET_COMPLETE',
    target: user.userId,
    result: 'SUCCESS',
  });
  return true;
}
