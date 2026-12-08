import { NextRequest, NextResponse } from 'next/server';
import { verifyAuditHashChain } from '@/server/audit/auditService';
import { hasPermission } from '@/server/auth/authService';
import { getRequestContext } from '@/server/http/apiContext';

export async function GET(req: NextRequest) {
  const { user } = getRequestContext(req);
  if (!user) {
    return NextResponse.json(
      { error: 'Authentication required', code: 'UNAUTHENTICATED', timestamp: new Date().toISOString() },
      { status: 401 }
    );
  }
  if (!hasPermission(user.role, 'view_audit')) {
    return NextResponse.json(
      { error: 'FORBIDDEN: Role lacks view_audit permission', code: 'FORBIDDEN', timestamp: new Date().toISOString() },
      { status: 403 }
    );
  }

  const result = verifyAuditHashChain();

  return NextResponse.json({
    valid: result.valid,
    checkedCount: result.checkedCount,
    verifiedAt: new Date().toISOString(),
    orgId: user.orgId,
  });
}
