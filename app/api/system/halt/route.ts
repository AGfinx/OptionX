import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withD1Mutation } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import { engageGlobalHalt } from '@/server/system/systemService';

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'system-halt', 20);
    if (blocked) return blocked;

    const { user, session } = getRequestContext(req);
    if (!user || !session) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await req.json().catch(() => null)) as unknown;
    const parsed = z
      .object({
        reason: z.string().min(3).max(240),
      })
      .safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Halt reason required' }, { status: 400 });
    }

    try {
      const snap = engageGlobalHalt({
        actor: user,
        reason: parsed.data.reason,
      });
      return NextResponse.json(snap);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Halt denied';
      return NextResponse.json({ error: msg }, { status: 403 });
    }
  });
}
