import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withD1Mutation, withD1Read } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import {
  getOrgPortfolioSnapshot,
  replayPaperEvents,
  resolveReconciliationManually,
  runAccountReconciliation,
  updateOrgRiskLimits,
} from '@/server/portfolio/reconciliationService';

export async function GET(req: NextRequest) {
  return withD1Read(() => {
    const { user } = getRequestContext(req);
    if (!user) {
      return NextResponse.json({
        authenticated: false,
        account: null,
        positions: [],
        fills: [],
        riskLimits: null,
        reports: [],
      });
    }
    return NextResponse.json({
      authenticated: true,
      ...getOrgPortfolioSnapshot(user.orgId),
    });
  });
}

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'portfolio-post', 30);
  if (blocked) return blocked;

  const { user, session } = getRequestContext(req);
  if (!user || !session) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as unknown;
  const actionSchema = z.discriminatedUnion('action', [
    z.object({
      action: z.literal('RECONCILE'),
      accountId: z.string().min(1),
    }),
    z.object({
      action: z.literal('RESOLVE_RECONCILIATION'),
      reportId: z.string().min(1),
      note: z.string().min(3).max(240),
    }),
    z.object({
      action: z.literal('REPLAY_PAPER'),
      accountId: z.string().min(1),
    }),
    z.object({
      action: z.literal('UPDATE_RISK_LIMITS'),
      patch: z.object({
        maxOrderNotionalUsd: z.number().positive().optional(),
        maxPositionContracts: z.number().positive().optional(),
        maxSymbolExposureUsd: z.number().positive().optional(),
        maxDrawdownPct: z.number().positive().max(0.25).optional(),
        maxCashMarginRatio: z.number().positive().max(0.9).optional(),
        maxDailyLossUsd: z.number().positive().optional(),
        maxSpreadBps: z.number().positive().optional(),
      }),
    }),
  ]);

  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid portfolio action' }, { status: 400 });
  }

  try {
    if (parsed.data.action === 'RECONCILE') {
      const report = await runAccountReconciliation({
        orgId: user.orgId,
        accountId: parsed.data.accountId,
        actor: user,
      });
      return NextResponse.json({ report });
    }
    if (parsed.data.action === 'RESOLVE_RECONCILIATION') {
      const report = resolveReconciliationManually({
        reportId: parsed.data.reportId,
        actor: user,
        note: parsed.data.note,
      });
      return NextResponse.json({ report });
    }
    if (parsed.data.action === 'REPLAY_PAPER') {
      const replay = replayPaperEvents(user.orgId, parsed.data.accountId);
      return NextResponse.json({ replay });
    }
    const limits = updateOrgRiskLimits({
      orgId: user.orgId,
      actor: user,
      patch: parsed.data.patch,
    });
    return NextResponse.json({ riskLimits: limits });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Portfolio operation failed';
    return NextResponse.json(
      { error: msg },
      { status: msg.startsWith('FORBIDDEN') ? 403 : 400 }
    );
  }
  });
}
