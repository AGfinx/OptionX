import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listOrgSessions, revokeSession } from '@/server/auth/authService';
import { withD1Mutation, withD1Read } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';

export async function GET(req: NextRequest) {
  return withD1Read(() => {
    const { session } = getRequestContext(req);
    if (!session) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const isAdmin =
      session.role === 'OPERATIONS_ADMIN' || session.role === 'PLATFORM_ADMIN';
    const sessions = listOrgSessions(
      session.orgId,
      isAdmin ? undefined : session.userId
    ).map((s) => ({
      sessionId: s.sessionId,
      userId: s.userId,
      email: s.email,
      role: s.role,
      deviceLabel: s.deviceLabel,
      sourceIp: s.sourceIp,
      mfaVerified: s.mfaVerified,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
      expiresAt: s.expiresAt,
      revokedAt: s.revokedAt,
    }));

    return NextResponse.json({ sessions });
  });
}

export async function DELETE(req: NextRequest) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'auth-sessions-del', 20);
    if (blocked) return blocked;

    const { session } = getRequestContext(req);
    if (!session) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await req.json().catch(() => null)) as unknown;
    const parsed = z.object({ sessionId: z.string().min(1) }).safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid sessionId' }, { status: 400 });
    }

    const ok = revokeSession(parsed.data.sessionId, {
      userId: session.userId,
      orgId: session.orgId,
      role: session.role,
    });
    if (!ok) {
      return NextResponse.json({ error: 'Forbidden or session not found' }, { status: 403 });
    }
    return NextResponse.json({ revoked: true });
  });
}
