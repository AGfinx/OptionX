import { NextRequest, NextResponse } from 'next/server';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';
import { cancelOrderById } from '@/server/oms/orderService';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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
}
