import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import { approvePendingOrder } from '@/server/oms/orderService';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'orders-approve', 30);
    if (blocked) return blocked;

    const { user, session } = getRequestContext(req);
    if (!user || !session) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    if (!session.mfaVerified) {
      return NextResponse.json({ error: 'MFA verification required' }, { status: 403 });
    }

    const { id } = await context.params;
    const body = (await req.json().catch(() => null)) as unknown;
    const parsed = z
      .object({
        approve: z.boolean(),
        reason: z.string().max(200).optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid approval payload' }, { status: 400 });
    }

    try {
      const order = await approvePendingOrder({
        orderId: id,
        approver: user,
        approve: parsed.data.approve,
        reason: parsed.data.reason,
      });
      return NextResponse.json({ order });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Approval failed';
      return NextResponse.json(
        { error: msg },
        { status: msg.startsWith('FORBIDDEN') ? 403 : 400 }
      );
    }
  });
}
