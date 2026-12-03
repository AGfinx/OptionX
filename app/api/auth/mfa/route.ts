import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifySessionMfa } from '@/server/auth/authService';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';

const MfaBodySchema = z.object({
  code: z.string().min(4).max(128),
});

export async function POST(req: NextRequest) {
  const blocked = checkCsrfAndRateLimit(req, 'auth-mfa', 15);
  if (blocked) return blocked;

  const { session } = getRequestContext(req);
  if (!session) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const parsed = MfaBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid MFA code payload' }, { status: 400 });
  }

  const ok = verifySessionMfa(session, parsed.data.code);
  if (!ok) {
    return NextResponse.json({ error: 'MFA verification failed' }, { status: 403 });
  }

  return NextResponse.json({ mfaVerified: true });
}
