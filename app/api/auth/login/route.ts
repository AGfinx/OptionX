import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  loginWithPassword,
  REFRESH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from '@/server/auth/authService';
import { getPlatformEnvironmentConfig } from '@/server/config/platformConfig';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';

const LoginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  deviceLabel: z.string().max(80).optional(),
});

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'auth-login', 20);
  if (blocked) return blocked;

  const { sourceIp } = getRequestContext(req);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = LoginBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid login payload' }, { status: 400 });
  }

  const result = loginWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
    deviceLabel: parsed.data.deviceLabel ?? req.headers.get('user-agent')?.slice(0, 60),
    sourceIp,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 401 });
  }

  const cfg = getPlatformEnvironmentConfig();
  const isProd = cfg.environment === 'production';

  const res = NextResponse.json({
    session: {
      sessionId: result.session.sessionId,
      userId: result.session.userId,
      orgId: result.session.orgId,
      role: result.session.role,
      email: result.session.email,
      displayName: result.session.displayName,
      mfaVerified: result.session.mfaVerified,
      expiresAt: result.session.expiresAt,
    },
  });

  res.cookies.set(SESSION_COOKIE_NAME, result.accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: cfg.sessionTtlSeconds,
  });
  res.cookies.set(REFRESH_COOKIE_NAME, result.refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: cfg.refreshTtlSeconds,
  });

  return res;
  });
}
