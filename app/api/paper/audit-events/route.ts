import { NextRequest, NextResponse } from 'next/server';
import { listAuditEventsForOrg, verifyAuditHashChain } from '@/server/audit/auditService';
import { withD1Read } from '@/server/db/d1Persistence';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';

export async function GET(req: NextRequest) {
  return withD1Read(() => {
    const ctx = requirePaperAuthContext(req);
    if (!ctx.ok) return ctx.response;

    const limitParam = Number(req.nextUrl.searchParams.get('limit') ?? '200');
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 500) : 200;
    const events = listAuditEventsForOrg(ctx.user.orgId, limit);
    const integrity = verifyAuditHashChain();

    return NextResponse.json({ events, integrity });
  });
}
