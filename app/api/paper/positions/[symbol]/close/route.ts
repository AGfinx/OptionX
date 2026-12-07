import { NextRequest, NextResponse } from 'next/server';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';
import { closePaperPosition } from '@/server/oms/orderService';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ symbol: string }> }
) {
  return withD1Mutation(async () => {
    const ctx = requirePaperAuthContext(req, {
      rateBucket: 'paper-position-close',
      maxPerMin: 20,
      requireMfa: true,
    });
    if (!ctx.ok) return ctx.response;

    const { symbol } = await context.params;
    const decoded = decodeURIComponent(symbol);
    try {
      const result = await closePaperPosition({
        user: ctx.user,
        instrument: decoded,
        correlationId: ctx.correlationId,
      });
      const status = result.order.status === 'REJECTED' ? 422 : 200;
      return NextResponse.json(result, { status });
    } catch (err) {
      return NextResponse.json(
        {
          code: 'POSITION_CLOSE_FAILED',
          error: err instanceof Error ? err.message : 'Failed to close position',
        },
        { status: 400 }
      );
    }
  });
}
