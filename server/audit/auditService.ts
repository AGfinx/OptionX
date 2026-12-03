import crypto from 'node:crypto';
import {
  broadcastPlatformEvent,
  getPlatformStore,
} from '@/server/db/platformStore';
import { logStructured, redactSecrets } from '@/server/observability/logger';
import type { AuditEventRecord, UserRole } from '@/server/types/domain';

export function appendAuditEvent(params: {
  orgId: string;
  actorId: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  target: string;
  beforeState?: unknown;
  afterState?: unknown;
  correlationId?: string;
  sourceIp?: string;
  deviceMetadata?: string;
  result: 'SUCCESS' | 'DENIED' | 'FAILED';
}): AuditEventRecord {
  const store = getPlatformStore();
  const createdAt = new Date().toISOString();
  const eventId = `AUD-${crypto.randomUUID().slice(0, 12)}`;
  const correlationId = params.correlationId ?? crypto.randomUUID();
  const prevHash = store.lastAuditHash;

  const sanitizedBefore = redactSecrets(params.beforeState);
  const sanitizedAfter = redactSecrets(params.afterState);

  const hashPayload = JSON.stringify({
    eventId,
    orgId: params.orgId,
    actorId: params.actorId,
    action: params.action,
    target: params.target,
    beforeState: sanitizedBefore,
    afterState: sanitizedAfter,
    correlationId,
    result: params.result,
    prevHash,
    createdAt,
  });

  const eventHash = crypto
    .createHash('sha256')
    .update(hashPayload)
    .digest('hex');

  const record: AuditEventRecord = {
    eventId,
    orgId: params.orgId,
    actorId: params.actorId,
    actorRole: params.actorRole,
    action: params.action,
    target: params.target,
    beforeState: sanitizedBefore,
    afterState: sanitizedAfter,
    correlationId,
    sourceIp: params.sourceIp,
    deviceMetadata: params.deviceMetadata,
    result: params.result,
    prevHash,
    eventHash,
    createdAt,
  };

  // Append-only; never expose mutation or deletion
  store.lastAuditHash = eventHash;
  store.auditEvents.unshift(record);
  if (store.auditEvents.length > 2000) {
    store.auditEvents.length = 2000;
  }

  logStructured('info', 'audit-service', `${params.action} -> ${params.result}`, {
    eventId,
    orgId: params.orgId,
    actorId: params.actorId,
    target: params.target,
  }, correlationId);

  broadcastPlatformEvent('audit_event', record);
  return record;
}

export function listAuditEventsForOrg(orgId: string, limit = 100): AuditEventRecord[] {
  const store = getPlatformStore();
  return store.auditEvents
    .filter((e) => e.orgId === orgId || e.orgId === 'GLOBAL')
    .slice(0, limit);
}

export function verifyAuditHashChain(): { valid: boolean; checkedCount: number } {
  const store = getPlatformStore();
  const chronological = [...store.auditEvents].reverse();
  let expectedPrev = 'GENESIS_HASH_0000000000000000';

  for (const ev of chronological) {
    if (ev.prevHash !== expectedPrev) {
      return { valid: false, checkedCount: chronological.length };
    }
    const recomputed = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          eventId: ev.eventId,
          orgId: ev.orgId,
          actorId: ev.actorId,
          action: ev.action,
          target: ev.target,
          beforeState: ev.beforeState,
          afterState: ev.afterState,
          correlationId: ev.correlationId,
          result: ev.result,
          prevHash: ev.prevHash,
          createdAt: ev.createdAt,
        })
      )
      .digest('hex');

    if (recomputed !== ev.eventHash) {
      return { valid: false, checkedCount: chronological.length };
    }
    expectedPrev = ev.eventHash;
  }

  return { valid: true, checkedCount: chronological.length };
}
