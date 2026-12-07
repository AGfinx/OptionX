import crypto from 'node:crypto';
import { appendAuditEvent } from '@/server/audit/auditService';
import { hasPermission } from '@/server/auth/authService';
import {
  broadcastPlatformEvent,
  getPlatformStore,
} from '@/server/db/platformStore';
import {
  PaperTradingExchangeAdapter,
  type ExchangeAdapter,
} from '@/server/exchanges/exchangeAdapter';
import {
  computeSingleFillAccounting,
  recomputeAccountMetrics,
} from '@/server/portfolio/accounting';
import type {
  AccountRecord,
  FillRecord,
  PositionRecord,
  ReconciliationDifference,
  ReconciliationReport,
  RiskLimitsConfig,
  UserRecord,
} from '@/server/types/domain';

export function getOrgPortfolioSnapshot(orgId: string): {
  account: AccountRecord | null;
  positions: PositionRecord[];
  fills: FillRecord[];
  riskLimits: RiskLimitsConfig | null;
  reports: ReconciliationReport[];
} {
  const store = getPlatformStore();
  if (store.operatingMode === 'READ_ONLY') {
    // In READ_ONLY mode, never fabricate balances/positions
    return {
      account: null,
      positions: [],
      fills: [],
      riskLimits: store.riskLimits.get(orgId) ?? null,
      reports: store.reconciliationReports.filter((r) => r.orgId === orgId).slice(0, 20),
    };
  }

  const targetType =
    store.operatingMode === 'CONTROLLED_LIVE_TRADING' ? 'CONTROLLED_LIVE' : 'PAPER';
  const account =
    Array.from(store.accounts.values()).find(
      (a) => a.orgId === orgId && a.accountType === targetType
    ) ??
    Array.from(store.accounts.values()).find((a) => a.orgId === orgId) ??
    null;

  const positions = account
    ? Array.from(store.positions.values()).filter(
        (p) => p.orgId === orgId && p.accountId === account.accountId
      )
    : [];
  const openOrders = account
    ? Array.from(store.orders.values()).filter(
        (o) =>
          o.orgId === orgId &&
          o.accountId === account.accountId &&
          (o.status === 'ACKNOWLEDGED' || o.status === 'PARTIALLY_FILLED')
      )
    : [];

  if (account) {
    recomputeAccountMetrics({ account, positions, openOrders });
  }

  const fills = store.fills.filter((f) => f.orgId === orgId).slice(0, 50);
  const riskLimits = store.riskLimits.get(orgId) ?? null;
  const reports = store.reconciliationReports
    .filter((r) => r.orgId === orgId)
    .slice(0, 20);

  return { account, positions, fills, riskLimits, reports };
}

/**
 * Reconciles local OMS/account state against an ExchangeAdapter snapshot.
 * If any balance, position, or open-order mismatch exists, marks account as RECONCILIATION_REQUIRED
 * and halts affected strategies so no new orders can be submitted.
 */
export async function runAccountReconciliation(params: {
  orgId: string;
  accountId: string;
  actor: UserRecord;
  adapterOverride?: ExchangeAdapter;
}): Promise<ReconciliationReport> {
  const store = getPlatformStore();
  const account = store.accounts.get(params.accountId);
  if (!account || account.orgId !== params.orgId) {
    throw new Error('Account not found in organization');
  }

  const adapter =
    params.adapterOverride ??
    new PaperTradingExchangeAdapter(params.orgId, params.accountId);
  const remote = await adapter.getAccountSnapshot();

  const differences: ReconciliationDifference[] = [];

  if (Math.abs(account.cashBalanceUsd - remote.account.cashBalanceUsd) > 0.01) {
    differences.push({
      field: 'cashBalanceUsd',
      localValue: account.cashBalanceUsd,
      exchangeValue: remote.account.cashBalanceUsd,
      severity: 'MISMATCH',
    });
  }

  const localPositions = Array.from(store.positions.values()).filter(
    (p) => p.accountId === account.accountId
  );
  if (localPositions.length !== remote.positions.length) {
    differences.push({
      field: 'positionCount',
      localValue: localPositions.length,
      exchangeValue: remote.positions.length,
      severity: 'MISMATCH',
    });
  } else {
    for (const lp of localPositions) {
      const rp = remote.positions.find((p) => p.instrument === lp.instrument);
      if (!rp || Math.abs(rp.netQuantity - lp.netQuantity) > 1e-5) {
        differences.push({
          field: `position:${lp.instrument}`,
          localValue: lp.netQuantity,
          exchangeValue: rp?.netQuantity ?? 0,
          severity: 'MISMATCH',
        });
      }
    }
  }

  const localOpen = Array.from(store.orders.values()).filter(
    (o) =>
      o.accountId === account.accountId &&
      (o.status === 'ACKNOWLEDGED' || o.status === 'PARTIALLY_FILLED')
  );
  if (localOpen.length !== remote.openOrders.length) {
    differences.push({
      field: 'openOrdersCount',
      localValue: localOpen.length,
      exchangeValue: remote.openOrders.length,
      severity: 'MISMATCH',
    });
  }

  const hasMismatch = differences.some((d) => d.severity === 'MISMATCH');
  const status = hasMismatch ? 'RECONCILIATION_REQUIRED' : 'SYNCED';

  account.reconciliationStatus = status;
  account.lastSnapshotAt = new Date().toISOString();

  if (hasMismatch) {
    for (const strat of store.strategies.values()) {
      if (strat.orgId === params.orgId && strat.state !== 'DISABLED') {
        strat.state = 'HALTED';
        strat.circuitBreakerReason = 'Reconciliation mismatch detected';
        strat.updatedAt = new Date().toISOString();
      }
    }
  }

  const report: ReconciliationReport = {
    reportId: `REC-${crypto.randomUUID().slice(0, 10)}`,
    orgId: params.orgId,
    accountId: account.accountId,
    status,
    differences,
    createdAt: new Date().toISOString(),
  };
  store.reconciliationReports.unshift(report);

  appendAuditEvent({
    orgId: params.orgId,
    actorId: params.actor.userId,
    actorRole: params.actor.role,
    action: hasMismatch ? 'RECONCILIATION_MISMATCH' : 'RECONCILIATION_SYNCED',
    target: account.accountId,
    afterState: { differences },
    result: hasMismatch ? 'FAILED' : 'SUCCESS',
  });

  broadcastPlatformEvent('reconciliation_update', report);
  return report;
}

export function resolveReconciliationManually(params: {
  reportId: string;
  actor: UserRecord;
  note: string;
}): ReconciliationReport {
  if (!hasPermission(params.actor.role, 'change_risk_limits')) {
    throw new Error('FORBIDDEN: Only Risk Manager or Admin may resolve reconciliation');
  }

  const store = getPlatformStore();
  const report = store.reconciliationReports.find(
    (r) => r.reportId === params.reportId && r.orgId === params.actor.orgId
  );
  if (!report) {
    throw new Error('Reconciliation report not found in organization');
  }

  report.status = 'RESOLVED';
  report.resolvedBy = params.actor.userId;
  report.resolvedNote = params.note;
  report.resolvedAt = new Date().toISOString();

  const account = store.accounts.get(report.accountId);
  if (account) {
    account.reconciliationStatus = 'SYNCED';
  }

  appendAuditEvent({
    orgId: params.actor.orgId,
    actorId: params.actor.userId,
    actorRole: params.actor.role,
    action: 'RECONCILIATION_MANUAL_RESOLVE',
    target: report.reportId,
    afterState: { note: params.note },
    result: 'SUCCESS',
  });

  broadcastPlatformEvent('reconciliation_update', report);
  return report;
}

export function updateOrgRiskLimits(params: {
  orgId: string;
  actor: UserRecord;
  patch: Partial<
    Pick<
      RiskLimitsConfig,
      | 'maxOrderNotionalUsd'
      | 'maxPositionContracts'
      | 'maxSymbolExposureUsd'
      | 'maxDrawdownPct'
      | 'maxCashMarginRatio'
      | 'maxDailyLossUsd'
      | 'maxSpreadBps'
    >
  >;
}): RiskLimitsConfig {
  if (!hasPermission(params.actor.role, 'change_risk_limits')) {
    throw new Error('FORBIDDEN: Role cannot modify risk limits');
  }

  const store = getPlatformStore();
  const cur = store.riskLimits.get(params.orgId);
  if (!cur) throw new Error('Risk limits not found for organization');

  const before = { ...cur };
  const next: RiskLimitsConfig = {
    ...cur,
    ...params.patch,
    updatedBy: params.actor.userId,
    updatedAt: new Date().toISOString(),
  };
  store.riskLimits.set(params.orgId, next);

  appendAuditEvent({
    orgId: params.orgId,
    actorId: params.actor.userId,
    actorRole: params.actor.role,
    action: 'RISK_LIMITS_CHANGE',
    target: params.orgId,
    beforeState: before,
    afterState: next,
    result: 'SUCCESS',
  });

  broadcastPlatformEvent('risk_limits_update', next);
  return next;
}

/** Deterministic replay of paper fills to verify cash/position integrity */
export function replayPaperEvents(orgId: string, accountId: string): {
  initialCashUsd: number;
  replayedCashUsd: number;
  replayedPositions: Record<string, number>;
  fillCount: number;
} {
  const store = getPlatformStore();
  const acct = store.accounts.get(accountId);
  if (!acct || acct.orgId !== orgId) {
    throw new Error('Account not found');
  }

  const orgFills = store.fills
    .filter((f) => f.orgId === orgId && f.isPaper)
    .slice()
    .reverse();

  let cash = acct.initialEquityUsd;
  const posQtyMap: Record<string, number> = {};
  const posAvgMap: Record<string, number> = {};

  for (const fill of orgFills) {
    const prevQty = posQtyMap[fill.instrument] ?? 0;
    const prevAvg = posAvgMap[fill.instrument] ?? 0;
    const res = computeSingleFillAccounting({
      prevQty,
      prevAvgEntryUsd: prevAvg,
      side: fill.side,
      fillQty: fill.fillQty,
      fillPriceUsd: fill.fillPriceUsd,
      feeUsd: fill.feeUsd,
    });
    cash = Number((cash + res.cashDeltaUsd).toFixed(2));
    posQtyMap[fill.instrument] = res.nextNetQty;
    posAvgMap[fill.instrument] = res.nextAvgEntryUsd;
  }

  return {
    initialCashUsd: acct.initialEquityUsd,
    replayedCashUsd: Number(cash.toFixed(2)),
    replayedPositions: posQtyMap,
    fillCount: orgFills.length,
  };
}
