import { appendAuditEvent } from '@/server/audit/auditService';
import { hasPermission } from '@/server/auth/authService';
import {
  broadcastPlatformEvent,
  getPlatformStore,
} from '@/server/db/platformStore';
import {
  OPERATING_MODE_LABELS,
  type OperatingMode,
  type PlatformFeatureFlags,
  type UserRecord,
} from '@/server/types/domain';

export function getRuntimeModeSnapshot() {
  const store = getPlatformStore();
  return {
    operatingMode: store.operatingMode,
    modeLabel: OPERATING_MODE_LABELS[store.operatingMode],
    featureFlags: { ...store.featureFlags },
    haltReason: store.haltReason,
  };
}

export function changeOperatingMode(params: {
  nextMode: OperatingMode;
  actor: UserRecord;
  enableControlledLiveFlag?: boolean;
  reason?: string;
}): ReturnType<typeof getRuntimeModeSnapshot> {
  const store = getPlatformStore();

  if (params.nextMode === 'HALTED') {
    return engageGlobalHalt({
      actor: params.actor,
      reason: params.reason ?? 'Mode switched to HALTED',
    });
  }

  if (params.nextMode === 'CONTROLLED_LIVE_TRADING') {
    if (!hasPermission(params.actor.role, 'enable_live_trading')) {
      appendAuditEvent({
        orgId: params.actor.orgId,
        actorId: params.actor.userId,
        actorRole: params.actor.role,
        action: 'OPERATING_MODE_CHANGE',
        target: params.nextMode,
        result: 'DENIED',
      });
      throw new Error('FORBIDDEN: Only PLATFORM_ADMIN may enable CONTROLLED_LIVE_TRADING');
    }

    if (params.enableControlledLiveFlag) {
      store.featureFlags.controlledLiveTradingEnabled = true;
    }

    if (!store.featureFlags.controlledLiveTradingEnabled) {
      throw new Error(
        'CONTROLLED_LIVE_TRADING requires server-side FEATURE_CONTROLLED_LIVE_TRADING enabled'
      );
    }

    const org = store.organizations.get(params.actor.orgId);
    if (!org?.liveTradingAllowlisted) {
      throw new Error('Organization is not on the controlled-live allowlist');
    }
  } else if (params.nextMode === 'PAPER_TRADING') {
    if (!hasPermission(params.actor.role, 'create_paper_order')) {
      throw new Error('FORBIDDEN: Role cannot enter PAPER_TRADING mode');
    }
    if (!store.featureFlags.paperTradingEnabled) {
      throw new Error('FEATURE_PAPER_TRADING is disabled on server');
    }
  } else if (params.nextMode === 'READ_ONLY') {
    if (
      store.operatingMode === 'HALTED' &&
      !hasPermission(params.actor.role, 'halt_system')
    ) {
      throw new Error('FORBIDDEN: Only Risk Manager or Admin may clear HALTED state');
    }
  }

  const before = store.operatingMode;
  store.operatingMode = params.nextMode;
  store.haltReason = null;

  for (const acct of store.accounts.values()) {
    if (acct.orgId === params.actor.orgId) {
      acct.killSwitchActive = false;
      acct.status =
        acct.reconciliationStatus === 'RECONCILIATION_REQUIRED'
          ? 'RECONCILIATION_REQUIRED'
          : 'ACTIVE';
    }
  }

  appendAuditEvent({
    orgId: params.actor.orgId,
    actorId: params.actor.userId,
    actorRole: params.actor.role,
    action: 'OPERATING_MODE_CHANGE',
    target: 'PLATFORM_MODE',
    beforeState: { operatingMode: before },
    afterState: { operatingMode: params.nextMode, reason: params.reason },
    result: 'SUCCESS',
  });

  const snap = getRuntimeModeSnapshot();
  broadcastPlatformEvent('mode_change', snap);
  return snap;
}

export function engageGlobalHalt(params: {
  actor: UserRecord;
  reason: string;
}): ReturnType<typeof getRuntimeModeSnapshot> {
  if (!hasPermission(params.actor.role, 'halt_system')) {
    appendAuditEvent({
      orgId: params.actor.orgId,
      actorId: params.actor.userId,
      actorRole: params.actor.role,
      action: 'GLOBAL_KILL_SWITCH',
      target: 'SYSTEM',
      result: 'DENIED',
    });
    throw new Error('FORBIDDEN: Role lacks halt_system permission');
  }

  const store = getPlatformStore();
  const before = store.operatingMode;
  const now = new Date().toISOString();
  store.operatingMode = 'HALTED';
  store.haltReason = params.reason;

  for (const acct of store.accounts.values()) {
    if (acct.orgId === params.actor.orgId) {
      acct.killSwitchActive = true;
      acct.killSwitchActivatedAt = now;
      acct.killSwitchActorId = params.actor.userId;
      acct.killSwitchReason = params.reason;
      acct.status = 'KILLED';
    }
  }

  // Halt all strategies across platform
  for (const strat of store.strategies.values()) {
    if (strat.state !== 'DISABLED') {
      strat.state = 'HALTED';
      strat.circuitBreakerReason = `Global halt: ${params.reason}`;
      strat.updatedAt = new Date().toISOString();
    }
  }

  appendAuditEvent({
    orgId: params.actor.orgId,
    actorId: params.actor.userId,
    actorRole: params.actor.role,
    action: 'GLOBAL_KILL_SWITCH',
    target: 'SYSTEM',
    beforeState: { operatingMode: before },
    afterState: { operatingMode: 'HALTED', reason: params.reason },
    result: 'SUCCESS',
  });

  const snap = getRuntimeModeSnapshot();
  broadcastPlatformEvent('mode_change', snap);
  return snap;
}

export function updateFeatureFlags(params: {
  actor: UserRecord;
  flags: Partial<PlatformFeatureFlags>;
}): PlatformFeatureFlags {
  if (!hasPermission(params.actor.role, 'enable_live_trading')) {
    throw new Error('FORBIDDEN: Only PLATFORM_ADMIN may update server feature flags');
  }
  const store = getPlatformStore();
  const before = { ...store.featureFlags };
  store.featureFlags = { ...store.featureFlags, ...params.flags };

  appendAuditEvent({
    orgId: params.actor.orgId,
    actorId: params.actor.userId,
    actorRole: params.actor.role,
    action: 'FEATURE_FLAGS_CHANGE',
    target: 'PLATFORM_FLAGS',
    beforeState: before,
    afterState: store.featureFlags,
    result: 'SUCCESS',
  });

  return { ...store.featureFlags };
}
