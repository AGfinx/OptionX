import { NextRequest, NextResponse } from 'next/server';
import { withD1Mutation, withD1Read } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import {
  createAndSubmitOrder,
  listOrdersForOrg,
} from '@/server/oms/orderService';
import { CreateOrderRequestSchema } from '@/server/types/domain';

export async function GET(req: NextRequest) {
  return withD1Read(() => {
    const { user } = getRequestContext(req);
    if (!user) {
      return NextResponse.json({ orders: [] });
    }
    return NextResponse.json({ orders: listOrdersForOrg(user.orgId) });
  });
}

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'orders-create', 40);
    if (blocked) return blocked;

    const { user, session, correlationId } = getRequestContext(req);
    if (!user || !session) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    if (!session.mfaVerified) {
      return NextResponse.json({ error: 'MFA verification required for order actions' }, { status: 403 });
    }

    const body = (await req.json().catch(() => null)) as unknown;
    const parsed = CreateOrderRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid order payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    try {
      const result = await createAndSubmitOrder({
        user,
        request: parsed.data,
        correlationId,
      });
      const status = result.order.status === 'REJECTED' ? 422 : 201;
      return NextResponse.json(result, { status });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Order submission failed' },
        { status: 400 }
      );
    }
  });
}
