import { NextRequest, NextResponse } from 'next/server';
import { getPlatformStore } from '@/server/db/platformStore';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import { getOrgAccount, syncAccountState } from '@/server/oms/orderService';
import type { AccountRecord, SessionRecord, UserRecord } from '@/server/types/domain';

export function requirePaperAuthContext(
  req: NextRequest,
  opts?: {
    rateBucket?: string;
    maxPerMin?: number;
    requireMfa?: boolean;
    requestedAccountId?: string | null;
  }
):
  | {
      ok: true;
      user: UserRecord;
      session: SessionRecord;
      account: AccountRecord;
      correlationId: string;
    }
  | { ok: false; response: NextResponse } {
  if (opts?.rateBucket) {
    const blocked = checkCsrfAndRateLimit(req, opts.rateBucket, opts.maxPerMin ?? 60);
    if (blocked) return { ok: false, response: blocked };
  }

  const { user, session, correlationId } = getRequestContext(req);
  if (!user || !session) {
    return {
      ok: false,
      response: NextResponse.json(
        { code: 'UNAUTHENTICATED', error: 'Authentication required' },
        { status: 401 }
      ),
    };
  }

  if (opts?.requireMfa && !session.mfaVerified) {
    return {
      ok: false,
      response: NextResponse.json(
        { code: 'MFA_REQUIRED', error: 'MFA verification required for trading mutations' },
        { status: 403 }
      ),
    };
  }

  const store = getPlatformStore();
  const account = getOrgAccount(user.orgId, 'PAPER_TRADING');
  if (!account) {
    return {
      ok: false,
      response: NextResponse.json(
        { code: 'PAPER_ACCOUNT_MISSING', error: 'Paper account not initialized for organization' },
        { status: 404 }
      ),
    };
  }

  const requestedId =
    opts?.requestedAccountId ?? req.nextUrl.searchParams.get('accountId');
  if (requestedId && requestedId !== account.accountId) {
    const target = store.accounts.get(requestedId);
    if (!target || target.orgId !== user.orgId) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            code: 'ACCOUNT_FORBIDDEN',
            error: 'Requested account does not belong to the authenticated organization',
          },
          { status: 403 }
        ),
      };
    }
  }

  syncAccountState(user.orgId, account.accountId);
  return { ok: true, user, session, account, correlationId };
}
