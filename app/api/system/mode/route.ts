import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withD1Mutation, withD1Read } from '@/server/db/d1Persistence';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import {
  changeOperatingMode,
  getRuntimeModeSnapshot,
} from '@/server/system/systemService';
import { OperatingModeSchema } from '@/server/types/domain';

export async function GET() {
  return withD1Read(() => NextResponse.json(getRuntimeModeSnapshot()));
}

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'system-mode', 20);
    if (blocked) return blocked;

    const { user, session } = getRequestContext(req);
    if (!user || !session) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    if (!session.mfaVerified) {
      return NextResponse.json({ error: 'MFA verification required' }, { status: 403 });
    }

    const body = (await req.json().catch(() => null)) as unknown;
    const parsed = z
      .object({
        nextMode: OperatingModeSchema,
        enableControlledLiveFlag: z.boolean().optional(),
        reason: z.string().max(240).optional(),
      })
      .safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid mode change request' }, { status: 400 });
    }

    try {
      const snap = changeOperatingMode({
        nextMode: parsed.data.nextMode,
        actor: user,
        enableControlledLiveFlag: parsed.data.enableControlledLiveFlag,
        reason: parsed.data.reason,
      });
      return NextResponse.json(snap);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Mode change denied';
      return NextResponse.json(
        { error: msg },
        { status: msg.startsWith('FORBIDDEN') ? 403 : 400 }
      );
    }
  });
}
