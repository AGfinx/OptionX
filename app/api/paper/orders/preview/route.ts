import { NextRequest, NextResponse } from 'next/server';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';
import { previewPaperOrder } from '@/server/oms/orderService';
import { CreateOrderRequestSchema } from '@/server/types/domain';

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const rawBody = (await req.json().catch(() => null)) as
      | (Record<string, unknown> & { accountId?: string })
      | null;

    const ctx = requirePaperAuthContext(req, {
      rateBucket: 'paper-orders-preview',
      maxPerMin: 80,
      requireMfa: false,
      requestedAccountId:
        typeof rawBody?.accountId === 'string' ? rawBody.accountId : null,
    });
    if (!ctx.ok) return ctx.response;

    const parsed = CreateOrderRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          code: 'INVALID_ORDER_PAYLOAD',
          error: 'Invalid paper order preview payload',
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    try {
      const preview = await previewPaperOrder({
        user: ctx.user,
        request: parsed.data,
        correlationId: ctx.correlationId,
      });
      return NextResponse.json(preview);
    } catch (err) {
      return NextResponse.json(
        {
          code: 'PREVIEW_FAILED',
          error: err instanceof Error ? err.message : 'Order preview failed',
        },
        { status: 400 }
      );
    }
  });
}
