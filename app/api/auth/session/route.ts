import { NextRequest, NextResponse } from 'next/server';
import {
  REFRESH_COOKIE_NAME,
  rotateRefreshSession,
  SESSION_COOKIE_NAME,
} from '@/server/auth/authService';
import { getPlatformEnvironmentConfig } from '@/server/config/platformConfig';
import { withD1Mutation, withD1Read } from '@/server/db/d1Persistence';
import { getPlatformStore } from '@/server/db/platformStore';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import { getRuntimeModeSnapshot } from '@/server/system/systemService';

export async function GET(req: NextRequest) {
  return withD1Read(() => {
    const { session } = getRequestContext(req);
    const mode = getRuntimeModeSnapshot();
    const store = getPlatformStore();

    if (!session) {
      return NextResponse.json({
        authenticated: false,
        session: null,
        organization: null,
        operatingMode: mode.operatingMode,
        modeLabel: mode.modeLabel,
        featureFlags: mode.featureFlags,
        haltReason: mode.haltReason,
      });
    }

    const org = store.organizations.get(session.orgId) ?? null;
    return NextResponse.json({
      authenticated: true,
      session: {
        sessionId: session.sessionId,
        userId: session.userId,
        orgId: session.orgId,
        role: session.role,
        email: session.email,
        displayName: session.displayName,
        mfaVerified: session.mfaVerified,
        expiresAt: session.expiresAt,
      },
      organization: org,
      operatingMode: mode.operatingMode,
      modeLabel: mode.modeLabel,
      featureFlags: mode.featureFlags,
      haltReason: mode.haltReason,
    });
  });
}

export async function POST(req: NextRequest) {
  return withD1Mutation(() => {
    const blocked = checkCsrfAndRateLimit(req, 'auth-refresh', 30);
  if (blocked) return blocked;

  const { session } = getRequestContext(req);
  const refresh = req.cookies.get(REFRESH_COOKIE_NAME)?.value;
  if (!session || !refresh) {
    return NextResponse.json({ error: 'No active session to rotate' }, { status: 401 });
  }

  const rotated = rotateRefreshSession({
    sessionId: session.sessionId,
    refreshToken: refresh,
  });
  if (!rotated.ok) {
    return NextResponse.json({ error: rotated.error }, { status: 401 });
  }

  const cfg = getPlatformEnvironmentConfig();
  const res = NextResponse.json({
    ok: true,
    expiresAt: rotated.session.expiresAt,
  });
  res.cookies.set(SESSION_COOKIE_NAME, rotated.accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cfg.environment === 'production',
    path: '/',
    maxAge: cfg.sessionTtlSeconds,
  });
  res.cookies.set(REFRESH_COOKIE_NAME, rotated.refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cfg.environment === 'production',
    path: '/',
    maxAge: cfg.refreshTtlSeconds,
  });
  return res;
  });
}
