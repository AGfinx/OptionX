import { appendAuditEvent } from '@/server/audit/auditService';
import { hasPermission } from '@/server/auth/authService';
import {
  broadcastPlatformEvent,
  getPlatformStore,
} from '@/server/db/platformStore';
import type {
  StrategyRecord,
  StrategyState,
  UserRecord,
} from '@/server/types/domain';

export function listStrategiesForOrg(orgId: string): StrategyRecord[] {
  const store = getPlatformStore();
  return Array.from(store.strategies.values()).filter((s) => s.orgId === orgId);
}

export function transitionStrategyState(params: {
  strategyId: string;
  nextState: StrategyState;
  actor: UserRecord;
  reason?: string;
}): StrategyRecord {
  if (!hasPermission(params.actor.role, 'manage_strategies')) {
    throw new Error('FORBIDDEN: Role cannot manage strategy states');
  }

  // Enabling LIVE_ENABLED requires elevated Risk Manager or Admin permission
  if (
    params.nextState === 'LIVE_ENABLED' &&
    !hasPermission(params.actor.role, 'approve_live_order')
  ) {
    throw new Error('FORBIDDEN: Approving LIVE_ENABLED requires Risk Manager or Admin');
  }

  const store = getPlatformStore();
  const strat = store.strategies.get(params.strategyId);
  if (!strat || strat.orgId !== params.actor.orgId) {
    throw new Error('Strategy not found in organization');
  }

  if (
    params.nextState === 'LIVE_ENABLED' &&
    !store.featureFlags.controlledLiveTradingEnabled
  ) {
    throw new Error('Cannot enable LIVE_ENABLED while FEATURE_CONTROLLED_LIVE_TRADING is disabled');
  }

  const before = strat.state;
  strat.state = params.nextState;
  strat.circuitBreakerReason =
    params.nextState === 'HALTED' ? params.reason ?? 'Halted by operator' : undefined;
  strat.updatedBy = params.actor.userId;
  strat.updatedAt = new Date().toISOString();

  appendAuditEvent({
    orgId: strat.orgId,
    actorId: params.actor.userId,
    actorRole: params.actor.role,
    action: 'STRATEGY_STATE_CHANGE',
    target: strat.strategyId,
    beforeState: { state: before },
    afterState: { state: strat.state, reason: strat.circuitBreakerReason },
    result: 'SUCCESS',
  });

  broadcastPlatformEvent('strategy_update', strat);
  return strat;
}
