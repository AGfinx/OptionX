import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  verifySignedAccessToken,
} from '@/server/auth/authService';
import { getPlatformEnvironmentConfig } from '@/server/config/platformConfig';
import { getPlatformStore } from '@/server/db/platformStore';
import { rateLimiter } from '@/server/security/rateLimiter';
import type { SessionRecord, UserRecord } from '@/server/types/domain';

export function getRequestContext(req: NextRequest): {
  correlationId: string;
  sourceIp: string;
  session: SessionRecord | null;
  user: UserRecord | null;
} {
  const correlationId = req.headers.get('x-correlation-id') ?? crypto.randomUUID();
  const sourceIp =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '127.0.0.1';
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = verifySignedAccessToken(token);
  const store = getPlatformStore();
  const user = session ? store.users.get(session.userId) ?? null : null;
  return { correlationId, sourceIp, session, user };
}

export function checkCsrfAndRateLimit(
  req: NextRequest,
  bucket: string,
  maxPerMin = 60
): NextResponse | null {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '127.0.0.1';
  const rl = rateLimiter.check(`${bucket}:${ip}`, maxPerMin, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Rate limit exceeded', retryAfterMs: rl.retryAfterMs },
      { status: 429 }
    );
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.get('origin');
    if (origin) {
      const cfg = getPlatformEnvironmentConfig();
      const sameOrigin = origin === req.nextUrl.origin;
      const isCloudflarePreviewOrWorker =
        origin.endsWith('.workers.dev') || origin.endsWith('.pages.dev');
      const allowed =
        sameOrigin ||
        cfg.corsAllowedOrigins.includes(origin) ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:') ||
        (isCloudflarePreviewOrWorker &&
          (req.headers.get('host') === new URL(origin).host ||
            cfg.corsAllowedOrigins.includes('*')));
      if (!allowed) {
        return NextResponse.json(
          { error: 'CSRF / Origin check rejected request' },
          { status: 403 }
        );
      }
    }
  }
  return null;
}
