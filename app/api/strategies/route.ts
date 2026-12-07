import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withD1Mutation, withD1Read } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import {
  listStrategiesForOrg,
  transitionStrategyState,
} from '@/server/strategies/strategyService';
import { StrategyStateSchema } from '@/server/types/domain';

export async function GET(req: NextRequest) {
  return withD1Read(() => {
    const { user } = getRequestContext(req);
    if (!user) {
      return NextResponse.json({ strategies: [] });
    }
    return NextResponse.json({ strategies: listStrategiesForOrg(user.orgId) });
  });
}

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'strategies-post', 30);
    if (blocked) return blocked;

    const { user } = getRequestContext(req);
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await req.json().catch(() => null)) as unknown;
    const parsed = z
      .object({
        strategyId: z.string().min(1),
        nextState: StrategyStateSchema,
        reason: z.string().max(200).optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid strategy transition' }, { status: 400 });
    }

    try {
      const strategy = transitionStrategyState({
        strategyId: parsed.data.strategyId,
        nextState: parsed.data.nextState,
        actor: user,
        reason: parsed.data.reason,
      });
      return NextResponse.json({ strategy });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Strategy transition failed';
      return NextResponse.json(
        { error: msg },
        { status: msg.startsWith('FORBIDDEN') ? 403 : 400 }
      );
    }
  });
}
