import crypto from 'node:crypto';
import { appendAuditEvent } from '@/server/audit/auditService';
import { hasPermission } from '@/server/auth/authService';
import {
  broadcastPlatformEvent,
  getPlatformStore,
} from '@/server/db/platformStore';
import {
  ControlledLiveDeribitAdapter,
  evaluatePaperExecutionRule,
  PaperTradingExchangeAdapter,
  type ExchangeAdapter,
} from '@/server/exchanges/exchangeAdapter';
import {
  marketDataAdapter,
  parseOptionSymbol,
  type MarketSourceTag,
  type Quote,
} from '@/server/market/marketDataAdapter';
import { logStructured } from '@/server/observability/logger';
import {
  computeSingleFillAccounting,
  recomputeAccountMetrics,
} from '@/server/portfolio/accounting';
import {
  evaluateAccountCircuitBreakers,
  evaluatePreTradeRisk,
} from '@/server/risk/riskEngine';
import { rateLimiter } from '@/server/security/rateLimiter';
import type {
  AccountRecord,
  CreateOrderRequest,
  FillRecord,
  OrderEventType,
  OrderPreviewResponse,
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
  SUBMITTING: [
    'ACKNOWLEDGED',
    'PARTIALLY_FILLED',
    'FILLED',
    'REJECTED',
    'EXPIRED',
    'RECONCILIATION_REQUIRED',
  ],
  ACKNOWLEDGED: [
    'PARTIALLY_FILLED',
    'FILLED',
    'CANCEL_REQUESTED',
    'CANCELLED',
    'EXPIRED',
    'RECONCILIATION_REQUIRED',
  ],
  PARTIALLY_FILLED: [
    'PARTIALLY_FILLED',
    'FILLED',
    'CANCEL_REQUESTED',
    'CANCELLED',
    'RECONCILIATION_REQUIRED',
  ],
  FILLED: [],
  CANCEL_REQUESTED: ['CANCELLED', 'REJECTED', 'RECONCILIATION_REQUIRED'],
  CANCELLED: [],
  REJECTED: [],
  EXPIRED: [],
  RECONCILIATION_REQUIRED: ['CANCELLED', 'FILLED', 'REJECTED'],
};

function appendOrderEvent(
  order: OrderRecord,
  eventType: OrderEventType,
  status: OrderStatus,
  message: string
): void {
  if (!order.events) order.events = [];
  order.events.push({
    eventId: `OEV-${crypto.randomUUID().slice(0, 10)}`,
    orderId: order.orderId,
    eventType,
    status,
    message,
    timestamp: new Date().toISOString(),
  });
}

export function transitionOrderStatus(
  order: OrderRecord,
  next: OrderStatus
): void {
  const allowed = ALLOWED_TRANSITIONS[order.status] ?? [];
  if (!allowed.includes(next)) {
    throw new Error(`Invalid order state transition: ${order.status} -> ${next}`);
  }
  order.status = next;
  order.remainingQuantity = Number(Math.max(0, order.quantity - order.filledQuantity).toFixed(6));
  const now = new Date().toISOString();
  order.updatedAt = now;
  if (next === 'SUBMITTING') order.submittedAt = now;
  if (next === 'ACKNOWLEDGED') order.acknowledgedAt = now;
  if (next === 'FILLED') {
    order.filledAt = now;
    order.finalizedAt = now;
    order.remainingQuantity = 0;
  }
  if (next === 'CANCELLED') {
    order.cancelledAt = now;
    order.finalizedAt = now;
  }
  if (next === 'REJECTED' || next === 'EXPIRED') {
    order.finalizedAt = now;
  }
}

export function getOrgAccount(
  orgId: string,
  mode: 'PAPER_TRADING' | 'CONTROLLED_LIVE_TRADING'
): AccountRecord | undefined {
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
      status: 'ACTIVE',
      cashBalanceUsd: 0,
      startingCashUsd: 0,
      availableCashUsd: 0,
      buyingPowerUsd: 0,
      usedMarginUsd: 0,
      netLiquidationValueUsd: 0,
      realizedPnlUsd: 0,
      unrealizedPnlUsd: 0,
      todayFeesUsd: 0,
      initialEquityUsd: 0,
      peakEquityUsd: 0,
      dailyPnlUsd: 0,
      maintenanceMarginUsd: 0,
      reconciliationStatus: 'SYNCED',
      killSwitchActive: false,
      lastSnapshotAt: new Date().toISOString(),
    };
    store.accounts.set(acct.accountId, acct);
  }
  return acct;
}

function getOrgOpenOrders(orgId: string, accountId: string): OrderRecord[] {
  const store = getPlatformStore();
  return Array.from(store.orders.values()).filter(
    (o) =>
      o.orgId === orgId &&
      o.accountId === accountId &&
      (o.status === 'ACKNOWLEDGED' || o.status === 'PARTIALLY_FILLED')
  );
}

export function syncAccountState(orgId: string, accountId: string): void {
  const store = getPlatformStore();
  const account = store.accounts.get(accountId);
  if (!account) return;
  const positions = Array.from(store.positions.values()).filter(
    (p) => p.orgId === orgId && p.accountId === accountId
  );
  const openOrders = getOrgOpenOrders(orgId, accountId);
  recomputeAccountMetrics({ account, positions, openOrders });
}

function applyFillToPaperAccount(params: {
  order: OrderRecord;
  fillQty: number;
  fillPriceUsd: number;
  feeUsd: number;
  slippageUsd?: number;
  greeks?: { delta?: number; gamma?: number; theta?: number; vega?: number };
}): void {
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
    slippageUsd: params.slippageUsd ?? 0,
    isPaper: params.order.operatingMode === 'PAPER_TRADING',
    exchangeFillId: params.order.exchangeOrderId,
    executedAt: new Date().toISOString(),
  };
  store.fills.unshift(fill);

  const posKey = `${account.accountId}:${params.order.instrument}`;
  const existing = store.positions.get(posKey);
  const prevQty = existing?.netQuantity ?? 0;
  const prevAvg = existing?.avgEntryPriceUsd ?? 0;

  const acctDelta = computeSingleFillAccounting({
    prevQty,
    prevAvgEntryUsd: prevAvg,
    side: params.order.side,
    fillQty: params.fillQty,
    fillPriceUsd: params.fillPriceUsd,
    feeUsd: params.feeUsd,
  });

  account.cashBalanceUsd = Number((account.cashBalanceUsd + acctDelta.cashDeltaUsd).toFixed(2));
  account.todayFeesUsd = Number(((account.todayFeesUsd ?? 0) + params.feeUsd).toFixed(2));

  // Weighted average fill price on order across fills
  const prevFilled = Math.max(0, params.order.filledQuantity - params.fillQty);
  const prevAvgOrd = params.order.averageFillPrice ?? params.fillPriceUsd;
  params.order.averageFillPrice = Number(
    (
      (prevFilled * prevAvgOrd + params.fillQty * params.fillPriceUsd) /
      Math.max(params.order.filledQuantity, 1e-8)
    ).toFixed(2)
  );
  params.order.estimatedFees = Number(
    ((params.order.estimatedFees ?? 0) + params.feeUsd).toFixed(2)
  );
  params.order.realizedSlippage = Number(
    ((params.order.realizedSlippage ?? 0) + (params.slippageUsd ?? 0)).toFixed(2)
  );

  const parsed = parseOptionSymbol(params.order.instrument);
  const defaultDelta =
    params.greeks?.delta ??
    (parsed?.instrumentType === 'spot'
      ? 1
      : parsed?.optionType === 'put'
        ? -0.45
        : 0.45);
  const defaultGamma = params.greeks?.gamma ?? (parsed?.instrumentType === 'spot' ? 0 : 0.0002);
  const defaultTheta = params.greeks?.theta ?? (parsed?.instrumentType === 'spot' ? 0 : -12.5);
  const defaultVega = params.greeks?.vega ?? (parsed?.instrumentType === 'spot' ? 0 : 18.4);

  if (!existing) {
    if (Math.abs(acctDelta.nextNetQty) > 1e-8) {
      const pos: PositionRecord = {
        positionId: `POS-${crypto.randomUUID().slice(0, 10)}`,
        accountId: account.accountId,
        orgId: params.order.orgId,
        instrument: params.order.instrument,
        netQuantity: acctDelta.nextNetQty,
        side: acctDelta.nextNetQty > 0 ? 'LONG' : 'SHORT',
        avgEntryPriceUsd: acctDelta.nextAvgEntryUsd,
        markPriceUsd: params.fillPriceUsd,
        unrealizedPnlUsd: 0,
        realizedPnlUsd: acctDelta.realizedPnlDeltaUsd,
        delta: defaultDelta,
        gamma: defaultGamma,
        theta: defaultTheta,
        vega: defaultVega,
        updatedAt: new Date().toISOString(),
      };
      store.positions.set(posKey, pos);
    }
  } else {
    existing.netQuantity = acctDelta.nextNetQty;
    existing.avgEntryPriceUsd = acctDelta.nextAvgEntryUsd;
    existing.markPriceUsd = params.fillPriceUsd;
    existing.realizedPnlUsd = Number(
      (existing.realizedPnlUsd + acctDelta.realizedPnlDeltaUsd).toFixed(2)
    );
    existing.delta = defaultDelta;
    existing.gamma = defaultGamma;
    existing.theta = defaultTheta;
    existing.vega = defaultVega;
    existing.updatedAt = new Date().toISOString();
    if (Math.abs(existing.netQuantity) < 1e-8) {
      store.positions.delete(posKey);
    }
  }

  syncAccountState(params.order.orgId, account.accountId);
  evaluateAccountCircuitBreakers(params.order.orgId, account);
}

async function resolveOrderMarketContext(request: CreateOrderRequest): Promise<{
  enriched: CreateOrderRequest;
  dataSource: MarketSourceTag;
  quote: Quote | null;
}> {
  const ctx = request.marketContext;
  if (
    ctx &&
    (ctx.markUsd !== undefined || ctx.bid !== undefined || ctx.ask !== undefined)
  ) {
    return {
      enriched: request,
      dataSource: ctx.exchangeConnected === false ? 'PAPER MARKET' : 'LIVE DATA',
      quote: null,
    };
  }

  try {
    const q = await marketDataAdapter.getQuote(request.instrument);
    const enriched: CreateOrderRequest = {
      ...request,
      marketContext: {
        bid: q.bid ?? undefined,
        ask: q.ask ?? undefined,
        markUsd: q.markPrice ?? undefined,
        spotPrice: q.spotPrice ?? undefined,
        tickSize: q.tickSize,
        dataAgeMs: q.ageMs,
        exchangeConnected: !q.stale && (q.markPrice !== null || q.bid !== null || q.ask !== null),
        instrumentActive: true,
        delta: q.delta ?? undefined,
        gamma: q.gamma ?? undefined,
        theta: q.theta ?? undefined,
        vega: q.vega ?? undefined,
      },
    };
    return { enriched, dataSource: q.dataSource, quote: q };
  } catch {
    return {
      enriched: request,
      dataSource: 'PAPER MARKET',
      quote: null,
    };
  }
}

/**
 * Server-side Paper Order Preview.
 * Computes normalized USD values, estimated fill/fees/slippage, margin impact, projected Greeks,
 * and structured blocking/warning validation messages without mutating account state.
 */
export async function previewPaperOrder(params: {
  user: UserRecord;
  request: CreateOrderRequest;
  correlationId?: string;
}): Promise<OrderPreviewResponse> {
  const startedAt = Date.now();
  const correlationId = params.correlationId ?? crypto.randomUUID();
  const store = getPlatformStore();
  const account = getOrgAccount(params.user.orgId, 'PAPER_TRADING');
  if (!account) {
    throw new Error('Paper account not found for organization');
  }

  syncAccountState(params.user.orgId, account.accountId);

  const { enriched, dataSource } = await resolveOrderMarketContext(params.request);
  const riskResult = evaluatePreTradeRisk({
    user: params.user,
    account,
    order: enriched,
    correlationId,
  });

  const parsedSym = parseOptionSymbol(enriched.instrument);
  const spot = enriched.marketContext?.spotPrice ?? 53_000;
  const toUsd = (v?: number) => (v === undefined ? undefined : v < 5 ? v * spot : v);
  const markUsd = enriched.marketContext?.markUsd ?? null;
  const bidUsd = toUsd(enriched.marketContext?.bid) ?? (markUsd !== null ? markUsd * 0.992 : null);
  const askUsd = toUsd(enriched.marketContext?.ask) ?? (markUsd !== null ? markUsd * 1.008 : null);
  const limitUsd = toUsd(enriched.limitPrice);
  const stopUsd = toUsd(enriched.stopPrice);

  let estimatedFillPriceUsd: number | null = markUsd;
  let estimatedFeesUsd = 0;
  let estimatedSlippageUsd = 0;

  if (bidUsd !== null && askUsd !== null && (markUsd !== null || bidUsd > 0)) {
    const refMark = markUsd ?? (bidUsd + askUsd) / 2;
    const rule = evaluatePaperExecutionRule({
      side: enriched.side,
      quantity: enriched.quantity,
      orderType: enriched.orderType,
      limitPrice: limitUsd,
      stopPrice: stopUsd,
      timeInForce: enriched.timeInForce,
      bidUsd,
      askUsd,
      markUsd: refMark,
      spotPrice: spot,
    });
    estimatedFillPriceUsd = rule.executableNow
      ? rule.fillPriceUsd
      : limitUsd ?? stopUsd ?? refMark;
    estimatedFeesUsd = Number(
      ((estimatedFillPriceUsd * enriched.quantity) * (rule.executableNow ? 0.0005 : 0.0003)).toFixed(2)
    );
    estimatedSlippageUsd = rule.totalSlippageUsd;
  }

  const estPx = estimatedFillPriceUsd ?? 0;
  const estimatedNotionalUsd = Number((estPx * enriched.quantity).toFixed(2));

  const posKey = `${account.accountId}:${enriched.instrument}`;
  const existingPos = store.positions.get(posKey);
  const currentQty = existingPos?.netQuantity ?? 0;
  const signedDelta = enriched.side === 'BUY' ? enriched.quantity : -enriched.quantity;
  const projectedSignedQty = Number((currentQty + signedDelta).toFixed(6));

  const acctDelta = computeSingleFillAccounting({
    prevQty: currentQty,
    prevAvgEntryUsd: existingPos?.avgEntryPriceUsd ?? 0,
    side: enriched.side,
    fillQty: enriched.quantity,
    fillPriceUsd: estPx,
    feeUsd: estimatedFeesUsd,
  });

  const currentShortMargin = existingPos?.marginImpactUsd ?? 0;
  const nextShortMargin =
    projectedSignedQty < 0
      ? Number((Math.abs(projectedSignedQty) * Math.max(estPx * 1.4, 350)).toFixed(2))
      : 0;
  const marginImpactUsd = Number(Math.max(0, nextShortMargin - currentShortMargin).toFixed(2));

  const buyingPowerImpactUsd = enriched.reduceOnly
    ? estimatedFeesUsd
    : enriched.side === 'BUY'
      ? Number((estimatedNotionalUsd + estimatedFeesUsd).toFixed(2))
      : Number((marginImpactUsd + estimatedFeesUsd).toFixed(2));

  const currentBp = account.buyingPowerUsd ?? account.cashBalanceUsd;
  const projectedBuyingPowerUsd = Number(Math.max(0, currentBp - buyingPowerImpactUsd).toFixed(2));

  const unitDelta = enriched.marketContext?.delta ?? (parsedSym?.instrumentType === 'spot' ? 1 : 0.45);
  const unitGamma = enriched.marketContext?.gamma ?? (parsedSym?.instrumentType === 'spot' ? 0 : 0.0002);
  const unitTheta = enriched.marketContext?.theta ?? (parsedSym?.instrumentType === 'spot' ? 0 : -12.5);
  const unitVega = enriched.marketContext?.vega ?? (parsedSym?.instrumentType === 'spot' ? 0 : 18.4);

  appendAuditEvent({
    orgId: params.user.orgId,
    actorId: params.user.userId,
    actorRole: params.user.role,
    action: 'ORDER_PREVIEW',
    target: enriched.instrument,
    afterState: {
      side: enriched.side,
      quantity: enriched.quantity,
      orderType: enriched.orderType,
      approved: riskResult.approved,
      errorCodes: (riskResult.errors ?? []).map((e) => e.code),
    },
    correlationId,
    result: riskResult.approved ? 'SUCCESS' : 'DENIED',
  });

  logStructured(
    'info',
    'paper-preview',
    'Evaluated paper order preview',
    {
      instrument: enriched.instrument,
      approved: riskResult.approved,
      latencyMs: Date.now() - startedAt,
      accountId: account.accountId,
    },
    correlationId
  );

  return {
    normalizedOrder: {
      instrument: enriched.instrument,
      instrumentType: parsedSym?.instrumentType ?? 'option',
      side: enriched.side,
      quantity: enriched.quantity,
      orderType: enriched.orderType,
      limitPriceUsd: limitUsd,
      stopPriceUsd: stopUsd,
      timeInForce: enriched.timeInForce,
      reduceOnly: Boolean(enriched.reduceOnly),
      strategyId: enriched.strategyId,
      strategyTag: enriched.strategyTag,
    },
    marketQuote: {
      bidUsd,
      askUsd,
      markUsd,
      spotPrice: spot,
      spreadBps:
        bidUsd && askUsd && bidUsd > 0
          ? Number((((askUsd - bidUsd) / ((askUsd + bidUsd) / 2)) * 10_000).toFixed(1))
          : null,
      dataSource,
      ageMs: enriched.marketContext?.dataAgeMs ?? 0,
      stale: (enriched.marketContext?.dataAgeMs ?? 0) > 15_000,
    },
    estimatedFillPriceUsd,
    estimatedNotionalUsd,
    estimatedFeesUsd,
    estimatedSlippageUsd,
    requiredMarginUsd: marginImpactUsd,
    buyingPowerImpactUsd,
    projectedBuyingPowerUsd,
    projectedPosition: {
      currentQty,
      projectedQty: acctDelta.nextNetQty,
      side:
        Math.abs(acctDelta.nextNetQty) < 1e-8
          ? 'FLAT'
          : acctDelta.nextNetQty > 0
            ? 'LONG'
            : 'SHORT',
      projectedAvgEntryUsd: acctDelta.nextAvgEntryUsd,
    },
    projectedGreeks: {
      delta: Number((unitDelta * projectedSignedQty).toFixed(4)),
      gamma: Number((unitGamma * projectedSignedQty).toFixed(6)),
      theta: Number((unitTheta * projectedSignedQty).toFixed(2)),
      vega: Number((unitVega * projectedSignedQty).toFixed(2)),
    },
    approved: riskResult.approved,
    errors: riskResult.errors ?? [],
    warnings: riskResult.warnings ?? [],
    disclosure:
      'You are placing a simulated paper order. No live broker or exchange order will be sent.',
  };
}

export async function createAndSubmitOrder(params: {
  user: UserRecord;
  request: CreateOrderRequest;
  correlationId?: string;
  adapterOverride?: ExchangeAdapter;
}): Promise<{ order: OrderRecord; idempotentReplay: boolean }> {
  const startedAt = Date.now();
  const store = getPlatformStore();
  const correlationId = params.correlationId ?? crypto.randomUUID();
  const clientKey =
    params.request.clientOrderId ??
    params.request.idempotencyKey ??
    `cid-${crypto.randomUUID().slice(0, 12)}`;
  const idempKey = params.request.idempotencyKey ?? clientKey;
  const lockKey = `oms-idemp:${params.user.orgId}:${idempKey}`;

  // Check existing idempotent order first
  const existing = Array.from(store.orders.values()).find(
    (o) =>
      o.orgId === params.user.orgId &&
      (o.idempotencyKey === idempKey || o.clientOrderId === clientKey)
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

    syncAccountState(params.user.orgId, account.accountId);

    // Server always resolves/re-verifies market context unless caller supplied pinned test marketContext
    const { enriched } = await resolveOrderMarketContext({
      ...params.request,
      idempotencyKey: idempKey,
      clientOrderId: clientKey,
    });

    const parsedSym = parseOptionSymbol(enriched.instrument);
    const now = new Date().toISOString();
    const order: OrderRecord = {
      orderId: `ORD-${crypto.randomUUID().slice(0, 12)}`,
      idempotencyKey: idempKey,
      clientOrderId: clientKey,
      orgId: params.user.orgId,
      userId: params.user.userId,
      accountId: account.accountId,
      strategyId: enriched.strategyId,
      strategyTag: enriched.strategyTag,
      instrument: enriched.instrument,
      instrumentType: parsedSym?.instrumentType ?? 'option',
      side: enriched.side,
      quantity: enriched.quantity,
      filledQuantity: 0,
      remainingQuantity: enriched.quantity,
      orderType: enriched.orderType,
      limitPrice: enriched.limitPrice,
      stopPrice: enriched.stopPrice,
      timeInForce: enriched.timeInForce,
      reduceOnly: Boolean(enriched.reduceOnly),
      operatingMode: effectiveMode,
      status: 'DRAFT',
      estimatedFees: 0,
      realizedSlippage: 0,
      correlationId,
      createdAt: now,
      updatedAt: now,
      events: [],
    };
    appendOrderEvent(
      order,
      'SUBMITTED',
      'DRAFT',
      `Received ${effectiveMode === 'PAPER_TRADING' ? 'simulated paper' : 'controlled live'} ${order.side} ${order.quantity} ${order.instrument} (${order.orderType} ${order.timeInForce})`
    );
    store.orders.set(order.orderId, order);

    appendAuditEvent({
      orgId: order.orgId,
      actorId: params.user.userId,
      actorRole: params.user.role,
      action: 'ORDER_REQUEST',
      target: order.orderId,
      afterState: {
        clientOrderId: order.clientOrderId,
        instrument: order.instrument,
        side: order.side,
        quantity: order.quantity,
        orderType: order.orderType,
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
      order: enriched,
      correlationId,
    });
    order.riskCheckResult = riskResult;

    appendAuditEvent({
      orgId: order.orgId,
      actorId: 'RISK_ENGINE',
      actorRole: 'SYSTEM',
      action: 'ORDER_RISK_CHECK',
      target: order.orderId,
      afterState: {
        approved: riskResult.approved,
        requiresApproval: riskResult.requiresApproval,
        errorCodes: (riskResult.errors ?? []).map((e) => e.code),
      },
      correlationId,
      result: riskResult.approved ? 'SUCCESS' : 'DENIED',
    });

    if (!riskResult.approved) {
      const firstErr = riskResult.errors?.[0];
      order.rejectionCode = firstErr?.code ?? 'RISK_BLOCKED';
      order.rejectionReason =
        firstErr?.message ?? 'Blocked by server-side pre-trade risk validation';
      transitionOrderStatus(order, 'REJECTED');
      appendOrderEvent(order, 'REJECTED', 'REJECTED', order.rejectionReason);
      broadcastPlatformEvent('order_update', order);
      return { order, idempotentReplay: false };
    }

    appendOrderEvent(order, 'VALIDATED', 'VALIDATING', 'Passed all 19 server pre-trade risk checks.');

    if (riskResult.requiresApproval) {
      transitionOrderStatus(order, 'PENDING_APPROVAL');
      appendOrderEvent(
        order,
        'ACCEPTED',
        'PENDING_APPROVAL',
        'Awaiting manual Risk Manager / Admin approval for controlled live execution.'
      );
      broadcastPlatformEvent('order_update', order);
      return { order, idempotentReplay: false };
    }

    transitionOrderStatus(order, 'APPROVED');
    await dispatchOrderToAdapter(order, params.user, enriched, params.adapterOverride);
    broadcastPlatformEvent('order_update', order);

    logStructured(
      'info',
      'paper-oms',
      'Processed order submission',
      {
        orderId: order.orderId,
        clientOrderId: order.clientOrderId,
        accountId: order.accountId,
        status: order.status,
        latencyMs: Date.now() - startedAt,
      },
      correlationId
    );
    return { order, idempotentReplay: false };
  } finally {
    rateLimiter.releaseLock(lockKey);
  }
}

async function dispatchOrderToAdapter(
  order: OrderRecord,
  actor: UserRecord,
  request: CreateOrderRequest,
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
    stopPrice: order.stopPrice,
    timeInForce: order.timeInForce,
    correlationId: order.correlationId,
    marketContext: request.marketContext,
  });

  order.exchangeOrderId = ack.exchangeOrderId;

  if (ack.status === 'RECONCILIATION_REQUIRED') {
    order.rejectionCode = 'RECONCILIATION_REQUIRED';
    order.rejectionReason = ack.reason;
    transitionOrderStatus(order, 'RECONCILIATION_REQUIRED');
    appendOrderEvent(order, 'REJECTED', 'RECONCILIATION_REQUIRED', ack.reason ?? 'Reconciliation required');
    const acct = store.accounts.get(order.accountId);
    if (acct) {
      acct.reconciliationStatus = 'RECONCILIATION_REQUIRED';
      acct.status = 'RECONCILIATION_REQUIRED';
    }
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

  if (ack.status === 'REJECTED' || ack.status === 'EXPIRED') {
    order.rejectionCode = ack.rejectionCode ?? ack.status;
    order.rejectionReason = ack.reason ?? `Order ${ack.status.toLowerCase()}`;
    transitionOrderStatus(order, ack.status);
    appendOrderEvent(order, 'REJECTED', ack.status, order.rejectionReason);
    appendAuditEvent({
      orgId: order.orgId,
      actorId: actor.userId,
      actorRole: actor.role,
      action: ack.status === 'EXPIRED' ? 'ORDER_EXPIRED' : 'ORDER_REJECTED',
      target: order.orderId,
      afterState: { reason: ack.reason },
      correlationId: order.correlationId,
      result: 'FAILED',
    });
    return;
  }

  order.filledQuantity = ack.filledQuantity;
  transitionOrderStatus(order, ack.status);

  appendOrderEvent(
    order,
    ack.status === 'FILLED'
      ? 'FILLED'
      : ack.status === 'PARTIALLY_FILLED'
        ? 'PARTIALLY_FILLED'
        : 'ACCEPTED',
    ack.status,
    ack.status === 'FILLED'
      ? `Paper filled ${ack.filledQuantity}/${order.quantity} @ $${ack.avgFillPriceUsd?.toFixed(2)}`
      : ack.status === 'PARTIALLY_FILLED'
        ? `Paper partially filled ${ack.filledQuantity}/${order.quantity} @ $${ack.avgFillPriceUsd?.toFixed(2)}`
        : 'Accepted by simulated paper book and resting open'
  );

  appendAuditEvent({
    orgId: order.orgId,
    actorId: actor.userId,
    actorRole: actor.role,
    action:
      ack.status === 'FILLED'
        ? 'ORDER_FILLED'
        : ack.status === 'PARTIALLY_FILLED'
          ? 'ORDER_PARTIALLY_FILLED'
          : 'ORDER_ACKNOWLEDGED',
    target: order.orderId,
    afterState: {
      exchangeOrderId: ack.exchangeOrderId,
      filledQuantity: ack.filledQuantity,
      avgFillPriceUsd: ack.avgFillPriceUsd,
      feeUsd: ack.feeUsd,
      slippageUsd: ack.slippageUsd,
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
      slippageUsd: ack.slippageUsd ?? 0,
      greeks: {
        delta: request.marketContext?.delta,
        gamma: request.marketContext?.gamma,
        theta: request.marketContext?.theta,
        vega: request.marketContext?.vega,
      },
    });
  } else {
    syncAccountState(order.orgId, order.accountId);
  }
}

/**
 * Evaluates resting ACKNOWLEDGED / PARTIALLY_FILLED paper LIMIT & STOP orders against current quotes.
 * Fills remaining quantity deterministically when market conditions cross limit/stop prices.
 */
export async function evaluateOpenPaperOrders(params: {
  orgId: string;
  actor?: UserRecord;
}): Promise<OrderRecord[]> {
  const store = getPlatformStore();
  if (store.operatingMode !== 'PAPER_TRADING') return [];

  const openOrders = Array.from(store.orders.values()).filter(
    (o) =>
      o.orgId === params.orgId &&
      o.operatingMode === 'PAPER_TRADING' &&
      (o.status === 'ACKNOWLEDGED' || o.status === 'PARTIALLY_FILLED')
  );

  const triggered: OrderRecord[] = [];
  for (const order of openOrders) {
    const account = store.accounts.get(order.accountId);
    if (!account || account.killSwitchActive || account.reconciliationStatus !== 'SYNCED') {
      continue;
    }

    let q: Quote;
    try {
      q = await marketDataAdapter.getQuote(order.instrument);
    } catch {
      continue;
    }
    if (q.stale || q.markPrice === null || q.bid === null || q.ask === null) {
      continue;
    }

    const remQty = Number(Math.max(0, order.quantity - order.filledQuantity).toFixed(6));
    if (remQty <= 0) continue;

    const rule = evaluatePaperExecutionRule({
      side: order.side,
      quantity: remQty,
      orderType: order.orderType,
      limitPrice: order.limitPrice,
      stopPrice: order.stopPrice,
      timeInForce: order.timeInForce,
      bidUsd: q.bid,
      askUsd: q.ask,
      markUsd: q.markPrice,
      spotPrice: q.spotPrice ?? 53_000,
      isTriggeredRestingOrder: true,
    });

    if (!rule.executableNow || rule.filledQuantity <= 0) continue;

    order.filledQuantity = Number((order.filledQuantity + rule.filledQuantity).toFixed(6));
    const nextStatus = order.filledQuantity >= order.quantity - 1e-6 ? 'FILLED' : 'PARTIALLY_FILLED';
    transitionOrderStatus(order, nextStatus);
    appendOrderEvent(
      order,
      order.orderType === 'STOP' ? 'TRIGGERED' : 'FILLED',
      nextStatus,
      `Resting ${order.orderType} crossed @ $${rule.fillPriceUsd.toFixed(2)} for ${rule.filledQuantity} qty`
    );

    applyFillToPaperAccount({
      order,
      fillQty: rule.filledQuantity,
      fillPriceUsd: rule.fillPriceUsd,
      feeUsd: rule.feeUsd,
      slippageUsd: rule.totalSlippageUsd,
      greeks: {
        delta: q.delta ?? undefined,
        gamma: q.gamma ?? undefined,
        theta: q.theta ?? undefined,
        vega: q.vega ?? undefined,
      },
    });

    appendAuditEvent({
      orgId: order.orgId,
      actorId: params.actor?.userId ?? 'PAPER_MATCH_ENGINE',
      actorRole: params.actor?.role ?? 'SYSTEM',
      action: 'RESTING_PAPER_ORDER_FILLED',
      target: order.orderId,
      afterState: {
        fillPriceUsd: rule.fillPriceUsd,
        filledQuantity: rule.filledQuantity,
        status: order.status,
      },
      correlationId: order.correlationId,
      result: 'SUCCESS',
    });
    broadcastPlatformEvent('order_update', order);
    triggered.push(order);
  }

  return triggered;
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
    order.rejectionReason = params.reason ?? 'Approval denied';
    transitionOrderStatus(order, 'REJECTED');
    appendOrderEvent(order, 'REJECTED', 'REJECTED', order.rejectionReason);
    broadcastPlatformEvent('order_update', order);
    return order;
  }

  transitionOrderStatus(order, 'APPROVED');
  await dispatchOrderToAdapter(
    order,
    params.approver,
    {
      idempotencyKey: order.idempotencyKey,
      strategyId: order.strategyId,
      instrument: order.instrument,
      side: order.side,
      quantity: order.quantity,
      orderType: order.orderType,
      limitPrice: order.limitPrice,
      stopPrice: order.stopPrice,
      timeInForce: order.timeInForce,
      reduceOnly: Boolean(order.reduceOnly),
    },
    params.adapterOverride
  );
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
    order.rejectionCode = 'RECONCILIATION_REQUIRED';
    order.rejectionReason = ack.reason;
    transitionOrderStatus(order, 'RECONCILIATION_REQUIRED');
    appendOrderEvent(order, 'REJECTED', 'RECONCILIATION_REQUIRED', ack.reason ?? 'Cancel failed');
    const acct = store.accounts.get(order.accountId);
    if (acct) acct.reconciliationStatus = 'RECONCILIATION_REQUIRED';
  } else if (ack.cancelled) {
    transitionOrderStatus(order, 'CANCELLED');
    appendOrderEvent(order, 'CANCELLED', 'CANCELLED', 'Cancelled by user/operator');
    syncAccountState(order.orgId, order.accountId);
  } else {
    order.rejectionReason = ack.reason;
    transitionOrderStatus(order, 'REJECTED');
    appendOrderEvent(order, 'REJECTED', 'REJECTED', ack.reason ?? 'Cancel rejected');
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

export async function closePaperPosition(params: {
  user: UserRecord;
  instrument: string;
  strategyId?: string;
  correlationId?: string;
}): Promise<{ order: OrderRecord; idempotentReplay: boolean }> {
  const store = getPlatformStore();
  const account = getOrgAccount(params.user.orgId, 'PAPER_TRADING');
  if (!account) {
    throw new Error('Paper account not found');
  }

  const posKey = `${account.accountId}:${params.instrument}`;
  const pos = store.positions.get(posKey);
  if (!pos || Math.abs(pos.netQuantity) < 1e-8) {
    throw new Error(`No open paper position found for ${params.instrument}`);
  }

  const closeSide: 'BUY' | 'SELL' = pos.netQuantity > 0 ? 'SELL' : 'BUY';
  const qty = Math.abs(pos.netQuantity);

  const strat =
    params.strategyId ??
    Array.from(store.strategies.values()).find(
      (s) => s.orgId === params.user.orgId && s.state === 'PAPER_ENABLED'
    )?.strategyId ??
    'strat-manual-options';

  const result = await createAndSubmitOrder({
    user: params.user,
    correlationId: params.correlationId,
    request: {
      idempotencyKey: `close-${params.instrument}-${crypto.randomUUID().slice(0, 8)}`,
      strategyId: strat,
      strategyTag: 'CLOSE_POSITION',
      instrument: params.instrument,
      side: closeSide,
      quantity: qty,
      orderType: 'MARKET',
      timeInForce: 'IOC',
      reduceOnly: true,
    },
  });

  appendAuditEvent({
    orgId: params.user.orgId,
    actorId: params.user.userId,
    actorRole: params.user.role,
    action: 'POSITION_CLOSE',
    target: params.instrument,
    afterState: { orderId: result.order.orderId, status: result.order.status, qty },
    correlationId: params.correlationId,
    result: result.order.status === 'FILLED' ? 'SUCCESS' : 'FAILED',
  });

  return result;
}

export async function flattenPaperAccount(params: {
  user: UserRecord;
  reason?: string;
  correlationId?: string;
}): Promise<{
  verifiedFlat: boolean;
  cancelledOrderIds: string[];
  closingOrderIds: string[];
  failures: Array<{ target: string; error: string }>;
  durationMs: number;
}> {
  const startedAt = Date.now();
  const store = getPlatformStore();
  const account = getOrgAccount(params.user.orgId, 'PAPER_TRADING');
  if (!account) {
    throw new Error('Paper account not found');
  }

  account.status = 'FLATTENING';
  const cancelledOrderIds: string[] = [];
  const closingOrderIds: string[] = [];
  const failures: Array<{ target: string; error: string }> = [];

  // 1. Cancel all open paper orders
  const openOrders = getOrgOpenOrders(params.user.orgId, account.accountId);
  for (const ord of openOrders) {
    try {
      const cxl = await cancelOrderById({ orderId: ord.orderId, actor: params.user });
      if (cxl.status === 'CANCELLED') {
        cancelledOrderIds.push(ord.orderId);
      } else {
        failures.push({ target: ord.orderId, error: cxl.rejectionReason ?? cxl.status });
      }
    } catch (err) {
      failures.push({
        target: ord.orderId,
        error: err instanceof Error ? err.message : 'Failed to cancel open order',
      });
    }
  }

  // 2. Submit reduce-only closing orders for all open positions
  const openPositions = Array.from(store.positions.values()).filter(
    (p) => p.accountId === account.accountId && Math.abs(p.netQuantity) > 1e-8
  );
  for (const pos of openPositions) {
    try {
      const res = await closePaperPosition({
        user: params.user,
        instrument: pos.instrument,
        correlationId: params.correlationId,
      });
      closingOrderIds.push(res.order.orderId);
      if (res.order.status !== 'FILLED') {
        failures.push({
          target: pos.instrument,
          error: res.order.rejectionReason ?? `Closing order finished in ${res.order.status}`,
        });
      }
    } catch (err) {
      failures.push({
        target: pos.instrument,
        error: err instanceof Error ? err.message : 'Failed to close position',
      });
    }
  }

  syncAccountState(params.user.orgId, account.accountId);
  const remainingPos = Array.from(store.positions.values()).filter(
    (p) => p.accountId === account.accountId && Math.abs(p.netQuantity) > 1e-8
  );
  const remainingOpenOrders = getOrgOpenOrders(params.user.orgId, account.accountId);
  const verifiedFlat =
    remainingPos.length === 0 && remainingOpenOrders.length === 0 && failures.length === 0;

  account.status = account.killSwitchActive
    ? 'KILLED'
    : account.reconciliationStatus === 'RECONCILIATION_REQUIRED'
      ? 'RECONCILIATION_REQUIRED'
      : 'ACTIVE';

  const durationMs = Date.now() - startedAt;

  appendAuditEvent({
    orgId: params.user.orgId,
    actorId: params.user.userId,
    actorRole: params.user.role,
    action: 'PAPER_ACCOUNT_FLATTEN',
    target: account.accountId,
    afterState: {
      reason: params.reason ?? 'User requested flatten',
      verifiedFlat,
      cancelledOrderIds,
      closingOrderIds,
      failures,
      durationMs,
    },
    correlationId: params.correlationId,
    result: verifiedFlat ? 'SUCCESS' : 'FAILED',
  });

  logStructured(
    verifiedFlat ? 'info' : 'warn',
    'paper-flatten',
    'Completed paper account flatten',
    {
      accountId: account.accountId,
      verifiedFlat,
      cancelledCount: cancelledOrderIds.length,
      closedCount: closingOrderIds.length,
      failuresCount: failures.length,
      durationMs,
    },
    params.correlationId
  );

  return {
    verifiedFlat,
    cancelledOrderIds,
    closingOrderIds,
    failures,
    durationMs,
  };
}

export function resetPaperAccount(params: {
  actor: UserRecord;
  startingCashUsd?: number;
  correlationId?: string;
}): AccountRecord {
  const isProd = process.env.NODE_ENV === 'production';
  const isAdmin =
    hasPermission(params.actor.role, 'manage_admin') ||
    params.actor.role === 'PLATFORM_ADMIN';

  if (isProd && !isAdmin) {
    throw new Error('FORBIDDEN: Paper account reset in production is restricted to Platform/Operations Admins.');
  }
  if (!isAdmin && !hasPermission(params.actor.role, 'create_paper_order')) {
    throw new Error('FORBIDDEN: Role cannot reset paper account.');
  }

  const store = getPlatformStore();
  const account = getOrgAccount(params.actor.orgId, 'PAPER_TRADING');
  if (!account) {
    throw new Error('Paper account not found');
  }

  const resetCash =
    params.startingCashUsd ?? (account.orgId === 'org-beta-quant' ? 500_000 : 1_000_000);

  for (const [id, ord] of store.orders.entries()) {
    if (ord.accountId === account.accountId && ord.operatingMode === 'PAPER_TRADING') {
      store.orders.delete(id);
    }
  }
  for (const [key, pos] of store.positions.entries()) {
    if (pos.accountId === account.accountId) {
      store.positions.delete(key);
    }
  }
  store.fills = store.fills.filter((f) => !(f.orgId === params.actor.orgId && f.isPaper));

  account.cashBalanceUsd = resetCash;
  account.startingCashUsd = resetCash;
  account.availableCashUsd = resetCash;
  account.buyingPowerUsd = resetCash;
  account.usedMarginUsd = 0;
  account.maintenanceMarginUsd = 0;
  account.initialEquityUsd = resetCash;
  account.peakEquityUsd = resetCash;
  account.netLiquidationValueUsd = resetCash;
  account.realizedPnlUsd = 0;
  account.unrealizedPnlUsd = 0;
  account.dailyPnlUsd = 0;
  account.todayFeesUsd = 0;
  account.reconciliationStatus = 'SYNCED';
  account.killSwitchActive = false;
  account.killSwitchActivatedAt = undefined;
  account.killSwitchActorId = undefined;
  account.killSwitchReason = undefined;
  account.status = 'ACTIVE';
  account.lastSnapshotAt = new Date().toISOString();

  appendAuditEvent({
    orgId: params.actor.orgId,
    actorId: params.actor.userId,
    actorRole: params.actor.role,
    action: 'PAPER_ACCOUNT_RESET',
    target: account.accountId,
    afterState: { resetCash },
    correlationId: params.correlationId,
    result: 'SUCCESS',
  });

  broadcastPlatformEvent('portfolio_reset', { orgId: params.actor.orgId, accountId: account.accountId });
  return account;
}

export function listOrdersForOrg(orgId: string): OrderRecord[] {
  const store = getPlatformStore();
  return Array.from(store.orders.values())
    .filter((o) => o.orgId === orgId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
