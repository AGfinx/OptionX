import { NextRequest, NextResponse } from 'next/server';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';
import { cancelOrderById } from '@/server/oms/orderService';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return withD1Mutation(async () => {
    const ctx = requirePaperAuthContext(req, {
      rateBucket: 'paper-orders-cancel',
      maxPerMin: 30,
      requireMfa: true,
    });
    if (!ctx.ok) return ctx.response;

    const { id } = await context.params;
    try {
      const order = await cancelOrderById({ orderId: id, actor: ctx.user });
      return NextResponse.json({ order });
    } catch (err) {
      return NextResponse.json(
        {
          code: 'CANCEL_FAILED',
          error: err instanceof Error ? err.message : 'Cancel failed',
        },
        { status: 400 }
      );
    }
  });
}
