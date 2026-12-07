import { NextRequest, NextResponse } from 'next/server';
import { withD1Read } from '@/server/db/d1Persistence';
import { getPlatformStore } from '@/server/db/platformStore';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';
import { getOrgPortfolioSnapshot } from '@/server/portfolio/reconciliationService';

export async function GET(req: NextRequest) {
  return withD1Read(() => {
    const ctx = requirePaperAuthContext(req);
    if (!ctx.ok) return ctx.response;

    const store = getPlatformStore();
    const snap = getOrgPortfolioSnapshot(ctx.user.orgId);
    const openOrdersCount = Array.from(store.orders.values()).filter(
      (o) =>
        o.orgId === ctx.user.orgId &&
        o.operatingMode === 'PAPER_TRADING' &&
        (o.status === 'ACKNOWLEDGED' || o.status === 'PARTIALLY_FILLED')
    ).length;

    const netGreeks = snap.positions.reduce(
      (acc, p) => ({
        delta: Number((acc.delta + p.delta * p.netQuantity).toFixed(4)),
        gamma: Number((acc.gamma + p.gamma * p.netQuantity).toFixed(6)),
        theta: Number((acc.theta + (p.theta ?? 0) * p.netQuantity).toFixed(2)),
        vega: Number((acc.vega + (p.vega ?? 0) * p.netQuantity).toFixed(2)),
      }),
      { delta: 0, gamma: 0, theta: 0, vega: 0 }
    );

    return NextResponse.json({
      account: ctx.account,
      openOrdersCount,
      openPositionsCount: snap.positions.length,
      netGreeks,
      riskLimits: snap.riskLimits,
      operatingMode: store.operatingMode,
      disclosure: 'Simulated paper portfolio summary only — not live brokerage equity.',
    });
  });
}
