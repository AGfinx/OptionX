import { NextRequest, NextResponse } from 'next/server';
import {
  listAuditEventsForOrg,
  verifyAuditHashChain,
} from '@/server/audit/auditService';
import { hasPermission } from '@/server/auth/authService';
import { withD1Read } from '@/server/db/d1Persistence';
import { getRequestContext } from '@/server/http/apiContext';

export async function GET(req: NextRequest) {
  return withD1Read(() => {
    const { user } = getRequestContext(req);
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    if (!hasPermission(user.role, 'view_audit')) {
      return NextResponse.json(
        { error: 'FORBIDDEN: Role lacks view_audit permission' },
        { status: 403 }
      );
    }

    const events = listAuditEventsForOrg(user.orgId, 200);
    const integrity = verifyAuditHashChain();

    if (req.nextUrl.searchParams.get('export') === 'json') {
      return new NextResponse(
        JSON.stringify({ exportedAt: new Date().toISOString(), integrity, events }, null, 2),
        {
          headers: {
            'Content-Type': 'application/json',
            'Content-Disposition': `attachment; filename="optionx-audit-${user.orgId}.json"`,
          },
        }
      );
    }

    return NextResponse.json({ events, integrity });
  });
}
