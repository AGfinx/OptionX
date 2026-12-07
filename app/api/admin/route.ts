import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission } from '@/server/auth/authService';
import { withD1Mutation, withD1Read } from '@/server/db/d1Persistence';
import { getPlatformStore } from '@/server/db/platformStore';
import { checkCsrfAndRateLimit, getRequestContext } from '@/server/http/apiContext';
import { secretStore } from '@/server/security/secretStore';

export async function GET(req: NextRequest) {
  return withD1Read(async () => {
    const { user } = getRequestContext(req);
    if (!user || !hasPermission(user.role, 'manage_admin')) {
      return NextResponse.json(
        { error: 'FORBIDDEN: Admin permission required' },
        { status: 403 }
      );
    }

    const store = getPlatformStore();
    const orgs = Array.from(store.organizations.values());
    const secrets = await secretStore.listMetadata(user.orgId);

    return NextResponse.json({
      organizations: orgs,
      featureFlags: store.featureFlags,
      secretsMetadata: secrets,
      retentionPolicyDays: store.organizations.get(user.orgId)?.dataRetentionDays ?? 2555,
      backupVerification: {
        lastCheckedAt: new Date().toISOString(),
        status: 'READY_CHECKLIST_REQUIRED',
        note: 'Configure automated pg_dump / KMS snapshot verification in production.',
      },
    });
  });
}

export async function POST(req: NextRequest) {
  return withD1Mutation(async () => {
    const blocked = checkCsrfAndRateLimit(req, 'admin-post', 15);
    if (blocked) return blocked;

    const { user } = getRequestContext(req);
    if (!user || !hasPermission(user.role, 'manage_admin')) {
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    }

    const body = (await req.json().catch(() => null)) as unknown;
    const parsed = z
      .object({
        action: z.enum(['ROTATE_SECRET', 'REVOKE_SECRET']),
        secretId: z.string().min(1),
      })
      .safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid admin request' }, { status: 400 });
    }

    if (parsed.data.action === 'ROTATE_SECRET') {
      const updated = await secretStore.rotateSecret(parsed.data.secretId, user.userId);
      return NextResponse.json({ secret: updated });
    }
    const updated = await secretStore.revokeSecret(parsed.data.secretId, user.userId);
    return NextResponse.json({ secret: updated });
  });
}
