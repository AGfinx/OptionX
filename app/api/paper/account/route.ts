import { NextRequest, NextResponse } from 'next/server';
import { withD1Read } from '@/server/db/d1Persistence';
import { getPlatformStore } from '@/server/db/platformStore';
import { requirePaperAuthContext } from '@/server/http/paperRouteHelpers';

export async function GET(req: NextRequest) {
  return withD1Read(() => {
    const ctx = requirePaperAuthContext(req);
    if (!ctx.ok) return ctx.response;

    const store = getPlatformStore();
    return NextResponse.json({
      account: ctx.account,
      operatingMode: store.operatingMode,
      disclosure: 'Simulated paper trading account only — no real broker funds.',
    });
  });
}
