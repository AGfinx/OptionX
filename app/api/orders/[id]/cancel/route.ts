import { NextRequest, NextResponse } from 'next/server';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import { cancelOrderById } from '@/server/oms/orderService';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'orders-cancel', 30);
    if (blocked) return blocked;

    const { user, session } = getRequestContext(req);
    if (!user || !session) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { id } = await context.params;
    try {
      const order = await cancelOrderById({ orderId: id, actor: user });
      return NextResponse.json({ order });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Cancel failed' },
        { status: 400 }
      );
    }
  });
}
