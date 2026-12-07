import { NextResponse } from 'next/server';
import { verifyAuditHashChain } from '@/server/audit/auditService';
import { getPlatformEnvironmentConfig } from '@/server/config/platformConfig';
import { checkD1Readiness, ensureD1Hydrated } from '@/server/db/d1Persistence';
import { getRuntimeModeSnapshot } from '@/server/system/systemService';

export async function GET() {
  await ensureD1Hydrated();
  const env = getPlatformEnvironmentConfig();
  const mode = getRuntimeModeSnapshot();
  const auditChain = verifyAuditHashChain();
  const d1 = await checkD1Readiness();

  return NextResponse.json({
    ready: auditChain.valid && (!d1.d1Bound || d1.d1Connected),
    environment: env.environment,
    databaseConfigured: env.databaseConfigured || d1.d1Bound,
    d1,
    redisConfigured: env.redisConfigured,
    operatingMode: mode.operatingMode,
    auditIntegrity: auditChain,
    timestamp: new Date().toISOString(),
  });
}
