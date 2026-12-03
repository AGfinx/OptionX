import { NextResponse } from 'next/server';
import { verifyAuditHashChain } from '@/server/audit/auditService';
import { getPlatformEnvironmentConfig } from '@/server/config/platformConfig';
import { getRuntimeModeSnapshot } from '@/server/system/systemService';

export async function GET() {
  const env = getPlatformEnvironmentConfig();
  const mode = getRuntimeModeSnapshot();
  const auditChain = verifyAuditHashChain();

  return NextResponse.json({
    ready: auditChain.valid,
    environment: env.environment,
    databaseConfigured: env.databaseConfigured,
    redisConfigured: env.redisConfigured,
    operatingMode: mode.operatingMode,
    auditIntegrity: auditChain,
    timestamp: new Date().toISOString(),
  });
}
