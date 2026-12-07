import { NextRequest, NextResponse } from 'next/server';
import { getPlatformStore } from '@/server/db/platformStore';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';
import {
  createAndSubmitOrder,
  evaluateOpenPaperOrders,
  listOrdersForOrg,
} from '@/server/oms/orderService';
import { CreateOrderRequestSchema } from '@/server/types/domain';

export async function GET(req: NextRequest) {
  const ctx = requirePaperAuthContext(req);
  if (!ctx.ok) return ctx.response;

  if (req.nextUrl.searchParams.get('evaluateOpen') === '1') {
    await evaluateOpenPaperOrders({ orgId: ctx.user.orgId, actor: ctx.user });
  }

  const statusFilter = req.nextUrl.searchParams.get('status')?.toUpperCase();
  const orders = listOrdersForOrg(ctx.user.orgId).filter((o) => {
    if (o.operatingMode !== 'PAPER_TRADING') return false;
    if (!statusFilter || statusFilter === 'ALL') return true;
    if (statusFilter === 'OPEN') {
      return o.status === 'ACKNOWLEDGED' || o.status === 'PARTIALLY_FILLED';
    }
    return o.status === statusFilter;
  });

  return NextResponse.json({ orders });
}

export async function POST(req: NextRequest) {
  const rawBody = (await req.json().catch(() => null)) as
    | (Record<string, unknown> & { accountId?: string })
    | null;

  const ctx = requirePaperAuthContext(req, {
    rateBucket: 'paper-orders-create',
    maxPerMin: 40,
    requireMfa: true,
    requestedAccountId:
      typeof rawBody?.accountId === 'string' ? rawBody.accountId : null,
  });
  if (!ctx.ok) return ctx.response;

  const store = getPlatformStore();
  if (store.operatingMode === 'CONTROLLED_LIVE_TRADING') {
    return NextResponse.json(
      {
        code: 'PAPER_ENDPOINT_MODE_MISMATCH',
        error: 'Paper order endpoint cannot execute while system is in CONTROLLED_LIVE_TRADING mode',
      },
      { status: 400 }
    );
  }

  const parsed = CreateOrderRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        code: 'INVALID_ORDER_PAYLOAD',
        error: 'Invalid paper order payload',
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  try {
    const result = await createAndSubmitOrder({
      user: ctx.user,
      request: parsed.data,
      correlationId: ctx.correlationId,
    });
    const status =
      result.order.status === 'REJECTED' || result.order.status === 'EXPIRED'
        ? 422
        : 201;
    return NextResponse.json(result, { status });
  } catch (err) {
    return NextResponse.json(
      {
        code: 'ORDER_SUBMISSION_ERROR',
        error: err instanceof Error ? err.message : 'Paper order submission failed',
      },
      { status: 400 }
    );
  }
}
