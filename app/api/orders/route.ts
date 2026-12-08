import { NextRequest, NextResponse } from 'next/server';
import { withD1Mutation, withD1Read } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import { apiError } from '@/server/http/apiError';
import {
  createAndSubmitOrder,
  listOrdersForOrg,
  previewPaperOrder,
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
    const { correlationId } = getRequestContext(req);

    const blocked = checkCsrfAndRateLimit(req, 'orders-create', 40);
    if (blocked) return blocked;

    const { user, session } = getRequestContext(req);
    if (!user || !session) {
      return apiError({
        code: 'UNAUTHENTICATED',
        message: 'Authentication required',
        status: 401,
        correlationId,
      });
    }
    if (!session.mfaVerified) {
      return apiError({
        code: 'FORBIDDEN',
        message: 'MFA verification required for order actions',
        status: 403,
        correlationId,
      });
    }

    const body = (await req.json().catch(() => null)) as unknown;
    const parsed = CreateOrderRequestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError({
        code: 'VALIDATION_ERROR',
        message: 'Invalid order payload',
        status: 400,
        correlationId,
        field: parsed.error.issues.map((i) => i.path.join('.')).join(','),
      });
    }

    const isDryRun = req.nextUrl.searchParams.get('dry-run') === 'true';

    try {
      if (isDryRun) {
        const preview = await previewPaperOrder({
          user,
          request: parsed.data,
          correlationId,
        });
        return NextResponse.json({
          ...preview,
          dryRun: true,
          disclosure: preview.disclosure + ' This was a dry-run simulation. No order was created.',
        }, { status: 200 });
      }

      const result = await createAndSubmitOrder({
        user,
        request: parsed.data,
        correlationId,
      });
      const status = result.order.status === 'REJECTED' ? 422 : 201;
      return NextResponse.json(result, { status });
    } catch (err) {
      return apiError({
        code: 'INTERNAL_ERROR',
        message: err instanceof Error ? err.message : 'Order submission failed',
        status: 400,
        correlationId,
      });
    }
  });
}
