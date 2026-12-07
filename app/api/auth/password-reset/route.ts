import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  completePasswordReset,
  requestPasswordReset,
} from '@/server/auth/authService';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit } from '@/server/http/apiContext';

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'auth-pw-reset', 10);
    if (blocked) return blocked;

    const body = (await req.json().catch(() => null)) as unknown;
    const reqSchema = z.object({ email: z.string().email() });
    const compSchema = z.object({
      token: z.string().min(10),
      newPassword: z.string().min(10),
    });

    const pComp = compSchema.safeParse(body);
    if (pComp.success) {
      const ok = completePasswordReset(pComp.data.token, pComp.data.newPassword);
      return ok
        ? NextResponse.json({ ok: true })
        : NextResponse.json({ error: 'Invalid or expired reset token' }, { status: 400 });
    }

    const pReq = reqSchema.safeParse(body);
    if (pReq.success) {
      requestPasswordReset(pReq.data.email);
      // Always return uniform response to avoid user enumeration
      return NextResponse.json({
        ok: true,
        message: 'If the account exists, reset instructions have been issued.',
      });
    }

    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  });
}
