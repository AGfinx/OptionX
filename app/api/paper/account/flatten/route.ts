import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';
import { flattenPaperAccount } from '@/server/oms/orderService';

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const ctx = requirePaperAuthContext(req, {
      rateBucket: 'paper-flatten',
      maxPerMin: 15,
      requireMfa: true,
    });
    if (!ctx.ok) return ctx.response;

    const body = (await req.json().catch(() => ({}))) as unknown;
    const parsed = z
      .object({
        confirmFlatten: z.boolean().default(true),
        reason: z.string().max(240).optional(),
      })
      .safeParse(body);

    if (!parsed.success || !parsed.data.confirmFlatten) {
      return NextResponse.json(
        { code: 'CONFIRMATION_REQUIRED', error: 'Explicit flatten confirmation is required' },
        { status: 400 }
      );
    }

    try {
      const result = await flattenPaperAccount({
        user: ctx.user,
        reason: parsed.data.reason,
        correlationId: ctx.correlationId,
      });
      return NextResponse.json(result, { status: result.verifiedFlat ? 200 : 207 });
    } catch (err) {
      return NextResponse.json(
        {
          code: 'FLATTEN_FAILED',
          error: err instanceof Error ? err.message : 'Flatten failed',
        },
        { status: 400 }
      );
    }
  });
}
