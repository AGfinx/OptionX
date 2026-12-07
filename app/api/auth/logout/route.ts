import { NextRequest, NextResponse } from 'next/server';
import {
  REFRESH_COOKIE_NAME,
  revokeSession,
  SESSION_COOKIE_NAME,
} from '@/server/auth/authService';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';

export async function POST(req: NextRequest) {
  return withD1Mutation(() => {
    const blocked = checkCsrfAndRateLimit(req, 'auth-logout', 30);
    if (blocked) return blocked;

    const { session } = getRequestContext(req);
    if (session) {
      revokeSession(session.sessionId, {
        userId: session.userId,
        orgId: session.orgId,
        role: session.role,
      });
    }

    const res = NextResponse.json({ ok: true });
    res.cookies.delete(SESSION_COOKIE_NAME);
    res.cookies.delete(REFRESH_COOKIE_NAME);
    return res;
  });
}
