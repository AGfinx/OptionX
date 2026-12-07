import { NextRequest, NextResponse } from 'next/server';
import { getPlatformStore } from '@/server/db/platformStore';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';

export async function GET(req: NextRequest) {
  const ctx = requirePaperAuthContext(req);
  if (!ctx.ok) return ctx.response;

  const store = getPlatformStore();
  const riskLimits = store.riskLimits.get(ctx.user.orgId) ?? null;
  return NextResponse.json({ riskLimits, accountStatus: ctx.account.status });
}
