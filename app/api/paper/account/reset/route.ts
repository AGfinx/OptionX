import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';
import { resetPaperAccount } from '@/server/oms/orderService';

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const ctx = requirePaperAuthContext(req, {
      rateBucket: 'paper-reset',
      maxPerMin: 10,
      requireMfa: true,
    });
    if (!ctx.ok) return ctx.response;

    const body = (await req.json().catch(() => ({}))) as unknown;
    const parsed = z
      .object({
        startingCashUsd: z.number().positive().max(50_000_000).optional(),
      })
      .safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { code: 'INVALID_RESET_PAYLOAD', error: 'Invalid startingCashUsd' },
        { status: 400 }
      );
    }

    try {
      const account = resetPaperAccount({
        actor: ctx.user,
        startingCashUsd: parsed.data.startingCashUsd,
        correlationId: ctx.correlationId,
      });
      return NextResponse.json({ account });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reset denied';
      return NextResponse.json(
        { code: 'FORBIDDEN', error: msg },
        { status: msg.startsWith('FORBIDDEN') ? 403 : 400 }
      );
    }
  });
}
