import crypto from 'node:crypto';
import { appendAuditEvent } from '@/server/audit/auditService';
import { hasPermission } from '@/server/auth/authService';
import {
  broadcastPlatformEvent,
  getPlatformStore,
} from '@/server/db/platformStore';
import {
  ControlledLiveDeribitAdapter,
  PaperTradingExchangeAdapter,
  type ExchangeAdapter,
} from '@/server/exchanges/exchangeAdapter';
import {
  evaluateAccountCircuitBreakers,
  evaluatePreTradeRisk,
} from '@/server/risk/riskEngine';
import { rateLimiter } from '@/server/security/rateLimiter';
import type {
  CreateOrderRequest,
  FillRecord,
  OrderRecord,
  OrderStatus,
  PositionRecord,
  UserRecord,
} from '@/server/types/domain';

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  DRAFT: ['VALIDATING', 'REJECTED'],
  VALIDATING: ['PENDING_APPROVAL', 'APPROVED', 'REJECTED'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED'],
  APPROVED: ['SUBMITTING', 'CANCELLED', 'REJECTED'],
  SUBMITTING: ['ACKNOWLEDGED', 'PARTIALLY_FILLED', 'FILLED', 'REJECTED', 'RECONCILIATION_REQUIRED'],
  ACKNOWLEDGED: ['PARTIALLY_FILLED', 'FILLED', 'CANCEL_REQUESTED', 'CANCELLED', 'EXPIRED', 'RECONCILIATION_REQUIRED'],
  PARTIALLY_FILLED: ['PARTIALLY_FILLED', 'FILLED', 'CANCEL_REQUESTED', 'CANCELLED', 'RECONCILIATION_REQUIRED'],
  FILLED: [],
  CANCEL_REQUESTED: ['CANCELLED', 'REJECTED', 'RECONCILIATION_REQUIRED'],
  CANCELLED: [],
  REJECTED: [],
  EXPIRED: [],
  RECONCILIATION_REQUIRED: ['CANCELLED', 'FILLED', 'REJECTED'],
};

export function transitionOrderStatus(
  order: OrderRecord,
  next: OrderStatus
): void {
  const allowed = ALLOWED_TRANSITIONS[order.status] ?? [];
  if (!allowed.includes(next)) {
    throw new Error(`Invalid order state transition: ${order.status} -> ${next}`);
  }
  order.status = next;
  const now = new Date().toISOString();
  if (next === 'SUBMITTING') order.submittedAt = now;
  if (next === 'ACKNOWLEDGED') order.acknowledgedAt = now;
  if (next === 'FILLED') {
    order.filledAt = now;
    order.finalizedAt = now;
  }
  if (next === 'CANCELLED' || next === 'REJECTED' || next === 'EXPIRED') {
    order.finalizedAt = now;
  }
}

function getOrgAccount(orgId: string, mode: 'PAPER_TRADING' | 'CONTROLLED_LIVE_TRADING') {
  const store = getPlatformStore();
  const targetType = mode === 'PAPER_TRADING' ? 'PAPER' : 'CONTROLLED_LIVE';
  let acct = Array.from(store.accounts.values()).find(
    (a) => a.orgId === orgId && a.accountType === targetType
  );
  if (!acct && targetType === 'CONTROLLED_LIVE') {
    acct = {
      accountId: `acct-live-${orgId}`,
      orgId,
      accountType: 'CONTROLLED_LIVE',
      venue: 'deribit',
      cashBalanceUsd: 0,
      initialEquityUsd: 0,
      peakEquityUsd: 0,
      dailyPnlUsd: 0,
      maintenanceMarginUsd: 0,
      reconciliationStatus: 'SYNCED',
      lastSnapshotAt: new Date().toISOString(),
    };
    store.accounts.set(acct.accountId, acct);
  }
  return acct;
}

function applyFillToPaperAccount(params: {
  order: OrderRecord;
  fillQty: number;
  fillPriceUsd: number;
  feeUsd: number;
}) {
  const store = getPlatformStore();
  const account = store.accounts.get(params.order.accountId);
  if (!account) return;

  const fill: FillRecord = {
    fillId: `FIL-${crypto.randomUUID().slice(0, 10)}`,
    orderId: params.order.orderId,
    orgId: params.order.orgId,
    instrument: params.order.instrument,
    side: params.order.side,
    fillQty: params.fillQty,
    fillPriceUsd: params.fillPriceUsd,
    feeUsd: params.feeUsd,
    isPaper: params.order.operatingMode === 'PAPER_TRADING',
    exchangeFillId: params.order.exchangeOrderId,
    executedAt: new Date().toISOString(),
  };
  store.fills.unshift(fill);

  // Update cash & margin
  const tradeNotional = params.fillQty * params.fillPriceUsd;
  account.cashBalanceUsd = Number(
    (
      account.cashBalanceUsd -
      params.feeUsd -
      (params.order.side === 'BUY' ? tradeNotional * 0.2 : 0)
    ).toFixed(2)
  );
  account.dailyPnlUsd = Number((account.dailyPnlUsd - params.feeUsd).toFixed(2));
  account.maintenanceMarginUsd = Number(
    (account.maintenanceMarginUsd + tradeNotional * 0.3).toFixed(2)
  );
  account.lastSnapshotAt = new Date().toISOString();

  // Update position
  const posKey = `${account.accountId}:${params.order.instrument}`;
  const existing = store.positions.get(posKey);
  const signedQty = params.order.side === 'BUY' ? params.fillQty : -params.fillQty;

  if (!existing) {
    const pos: PositionRecord = {
      positionId: `POS-${crypto.randomUUID().slice(0, 10)}`,
      accountId: account.accountId,
      orgId: params.order.orgId,
      instrument: params.order.instrument,
      netQuantity: signedQty,
      avgEntryPriceUsd: params.fillPriceUsd,
      markPriceUsd: params.fillPriceUsd,
      unrealizedPnlUsd: 0,
      realizedPnlUsd: -params.feeUsd,
      delta: params.order.side === 'BUY' ? 0.45 : -0.45,
      gamma: 0.0002,
      updatedAt: new Date().toISOString(),
    };
    store.positions.set(posKey, pos);
  } else {
    existing.netQuantity = Number((existing.netQuantity + signedQty).toFixed(6));
    existing.markPriceUsd = params.fillPriceUsd;
    existing.realizedPnlUsd = Number((existing.realizedPnlUsd - params.feeUsd).toFixed(2));
    existing.updatedAt = new Date().toISOString();
  }

  evaluateAccountCircuitBreakers(params.order.orgId, account);
}

export async function createAndSubmitOrder(params: {
  user: UserRecord;
  request: CreateOrderRequest;
  correlationId?: string;
  adapterOverride?: ExchangeAdapter;
}): Promise<{ order: OrderRecord; idempotentReplay: boolean }> {
  const store = getPlatformStore();
  const correlationId = params.correlationId ?? crypto.randomUUID();
  const lockKey = `oms-idemp:${params.user.orgId}:${params.request.idempotencyKey}`;

  // Check existing idempotent order first
  const existing = Array.from(store.orders.values()).find(
    (o) =>
      o.orgId === params.user.orgId &&
      o.idempotencyKey === params.request.idempotencyKey
  );
  if (existing) {
    return { order: existing, idempotentReplay: true };
  }

  if (!rateLimiter.acquireLock(lockKey, 3000)) {
    throw new Error('Concurrent duplicate idempotency key in flight');
  }

  try {
    const mode = store.operatingMode;
    const effectiveMode =
      mode === 'CONTROLLED_LIVE_TRADING' ? 'CONTROLLED_LIVE_TRADING' : 'PAPER_TRADING';
    const account = getOrgAccount(params.user.orgId, effectiveMode);
    if (!account) {
      throw new Error('Account missing for organization');
    }

    const order: OrderRecord = {
      orderId: `ORD-${crypto.randomUUID().slice(0, 12)}`,
      idempotencyKey: params.request.idempotencyKey,
      orgId: params.user.orgId,
      userId: params.user.userId,
      accountId: account.accountId,
      strategyId: params.request.strategyId,
      instrument: params.request.instrument,
      side: params.request.side,
      quantity: params.request.quantity,
      filledQuantity: 0,
      orderType: params.request.orderType,
      limitPrice: params.request.limitPrice,
      timeInForce: params.request.timeInForce,
      operatingMode: effectiveMode,
      status: 'DRAFT',
      correlationId,
      createdAt: new Date().toISOString(),
    };
    store.orders.set(order.orderId, order);

    appendAuditEvent({
      orgId: order.orgId,
      actorId: params.user.userId,
      actorRole: params.user.role,
      action: 'ORDER_REQUEST',
      target: order.orderId,
      afterState: {
        instrument: order.instrument,
        side: order.side,
        quantity: order.quantity,
        operatingMode: order.operatingMode,
      },
      correlationId,
      result: 'SUCCESS',
    });

    // Step 1: VALIDATING via mandatory server-side Risk Engine
    transitionOrderStatus(order, 'VALIDATING');
    const riskResult = evaluatePreTradeRisk({
      user: params.user,
      account,
      order: params.request,
      correlationId,
    });
    order.riskCheckResult = riskResult;

    appendAuditEvent({
      orgId: order.orgId,
      actorId: 'RISK_ENGINE',
      actorRole: 'SYSTEM',
      action: 'ORDER_RISK_CHECK',
      target: order.orderId,
      afterState: { approved: riskResult.approved, requiresApproval: riskResult.requiresApproval },
      correlationId,
      result: riskResult.approved ? 'SUCCESS' : 'DENIED',
    });

    if (!riskResult.approved) {
      transitionOrderStatus(order, 'REJECTED');
      broadcastPlatformEvent('order_update', order);
      return { order, idempotentReplay: false };
    }

    if (riskResult.requiresApproval) {
      transitionOrderStatus(order, 'PENDING_APPROVAL');
      broadcastPlatformEvent('order_update', order);
      return { order, idempotentReplay: false };
    }

    transitionOrderStatus(order, 'APPROVED');
    await dispatchOrderToAdapter(order, params.user, params.adapterOverride);
    broadcastPlatformEvent('order_update', order);
    return { order, idempotentReplay: false };
  } finally {
    rateLimiter.releaseLock(lockKey);
  }
}

async function dispatchOrderToAdapter(
  order: OrderRecord,
  actor: UserRecord,
  adapterOverride?: ExchangeAdapter
): Promise<void> {
  const store = getPlatformStore();
  transitionOrderStatus(order, 'SUBMITTING');

  const adapter: ExchangeAdapter =
    adapterOverride ??
    (order.operatingMode === 'CONTROLLED_LIVE_TRADING'
      ? new ControlledLiveDeribitAdapter(order.orgId)
      : new PaperTradingExchangeAdapter(order.orgId, order.accountId));

  const ack = await adapter.submitOrder({
    orderId: order.orderId,
    idempotencyKey: order.idempotencyKey,
    orgId: order.orgId,
    accountId: order.accountId,
    instrument: order.instrument,
    side: order.side,
    quantity: order.quantity,
    orderType: order.orderType,
    limitPrice: order.limitPrice,
    timeInForce: order.timeInForce,
    correlationId: order.correlationId,
  });

  order.exchangeOrderId = ack.exchangeOrderId;

  if (ack.status === 'RECONCILIATION_REQUIRED') {
    transitionOrderStatus(order, 'RECONCILIATION_REQUIRED');
    const acct = store.accounts.get(order.accountId);
    if (acct) acct.reconciliationStatus = 'RECONCILIATION_REQUIRED';
    appendAuditEvent({
      orgId: order.orgId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: 'ORDER_RECONCILIATION_REQUIRED',
      target: order.orderId,
      afterState: { reason: ack.reason, providerRequestId: ack.providerRequestId },
      correlationId: order.correlationId,
      result: 'FAILED',
    });
    return;
  }

  if (ack.status === 'REJECTED') {
    transitionOrderStatus(order, 'REJECTED');
    appendAuditEvent({
      orgId: order.orgId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: 'ORDER_REJECTED',
      target: order.orderId,
      afterState: { reason: ack.reason },
      correlationId: order.correlationId,
      result: 'FAILED',
    });
    return;
  }

  order.filledQuantity = ack.filledQuantity;
  transitionOrderStatus(order, ack.status);

  appendAuditEvent({
    orgId: order.orgId,
    actorId: actor.userId,
    actorRole: actor.role,
    action: ack.status === 'FILLED' ? 'ORDER_FILLED' : 'ORDER_ACKNOWLEDGED',
    target: order.orderId,
    afterState: {
      exchangeOrderId: ack.exchangeOrderId,
      filledQuantity: ack.filledQuantity,
      avgFillPriceUsd: ack.avgFillPriceUsd,
    },
    correlationId: order.correlationId,
    result: 'SUCCESS',
  });

  if (ack.filledQuantity > 0 && ack.avgFillPriceUsd !== undefined) {
    applyFillToPaperAccount({
      order,
      fillQty: ack.filledQuantity,
      fillPriceUsd: ack.avgFillPriceUsd,
      feeUsd: ack.feeUsd ?? 0,
    });
  }
}

export async function approvePendingOrder(params: {
  orderId: string;
  approver: UserRecord;
  approve: boolean;
  reason?: string;
  adapterOverride?: ExchangeAdapter;
}): Promise<OrderRecord> {
  if (!hasPermission(params.approver.role, 'approve_live_order')) {
    throw new Error('FORBIDDEN: Role cannot approve live orders');
  }

  const store = getPlatformStore();
  const order = store.orders.get(params.orderId);
  if (!order || order.orgId !== params.approver.orgId) {
    throw new Error('Order not found in organization');
  }
  if (order.status !== 'PENDING_APPROVAL') {
    throw new Error(`Order ${order.orderId} is ${order.status}, not PENDING_APPROVAL`);
  }

  order.approvalResult = {
    approved: params.approve,
    approvedBy: params.approver.userId,
    approvedAt: new Date().toISOString(),
    reason: params.reason,
  };

  appendAuditEvent({
    orgId: order.orgId,
    actorId: params.approver.userId,
    actorRole: params.approver.role,
    action: params.approve ? 'ORDER_APPROVED' : 'ORDER_APPROVAL_DENIED',
    target: order.orderId,
    afterState: order.approvalResult,
    correlationId: order.correlationId,
    result: params.approve ? 'SUCCESS' : 'DENIED',
  });

  if (!params.approve) {
    transitionOrderStatus(order, 'REJECTED');
    broadcastPlatformEvent('order_update', order);
    return order;
  }

  transitionOrderStatus(order, 'APPROVED');
  await dispatchOrderToAdapter(order, params.approver, params.adapterOverride);
  broadcastPlatformEvent('order_update', order);
  return order;
}

export async function cancelOrderById(params: {
  orderId: string;
  actor: UserRecord;
  adapterOverride?: ExchangeAdapter;
}): Promise<OrderRecord> {
  const store = getPlatformStore();
  const order = store.orders.get(params.orderId);
  if (!order || order.orgId !== params.actor.orgId) {
    throw new Error('Order not found in organization');
  }

  transitionOrderStatus(order, 'CANCEL_REQUESTED');

  const adapter: ExchangeAdapter =
    params.adapterOverride ??
    (order.operatingMode === 'CONTROLLED_LIVE_TRADING'
      ? new ControlledLiveDeribitAdapter(order.orgId)
      : new PaperTradingExchangeAdapter(order.orgId, order.accountId));

  const ack = await adapter.cancelOrder(order.orderId);

  if (ack.status === 'RECONCILIATION_REQUIRED') {
    transitionOrderStatus(order, 'RECONCILIATION_REQUIRED');
    const acct = store.accounts.get(order.accountId);
    if (acct) acct.reconciliationStatus = 'RECONCILIATION_REQUIRED';
  } else if (ack.cancelled) {
    transitionOrderStatus(order, 'CANCELLED');
  } else {
    transitionOrderStatus(order, 'REJECTED');
  }

  appendAuditEvent({
    orgId: order.orgId,
    actorId: params.actor.userId,
    actorRole: params.actor.role,
    action: 'ORDER_CANCEL',
    target: order.orderId,
    afterState: { status: order.status, reason: ack.reason },
    correlationId: order.correlationId,
    result: ack.cancelled ? 'SUCCESS' : 'FAILED',
  });

  broadcastPlatformEvent('order_update', order);
  return order;
}

export function listOrdersForOrg(orgId: string): OrderRecord[] {
  const store = getPlatformStore();
  return Array.from(store.orders.values())
    .filter((o) => o.orgId === orgId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
