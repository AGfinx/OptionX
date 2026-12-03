import { appendAuditEvent } from '@/server/audit/auditService';
import { hasPermission } from '@/server/auth/authService';
import {
  broadcastPlatformEvent,
  getPlatformStore,
} from '@/server/db/platformStore';
import type {
  AccountRecord,
  CreateOrderRequest,
  RiskCheckResult,
  UserRecord,
} from '@/server/types/domain';

const MARKET_STALE_THRESHOLD_MS = 15_000;

/**
 * Mandatory server-side pre-trade risk engine (19 deterministic checks).
 * Frontend checks are informational only; orders cannot enter SUBMITTING unless this returns approved=true.
 */
export function evaluatePreTradeRisk(params: {
  user: UserRecord;
  account: AccountRecord;
  order: CreateOrderRequest;
  correlationId: string;
}): RiskCheckResult {
  const store = getPlatformStore();
  const org = store.organizations.get(params.user.orgId);
  const limits = store.riskLimits.get(params.user.orgId);
  const strategy = store.strategies.get(params.order.strategyId);
  const mode = store.operatingMode;
  const checks: RiskCheckResult['checks'] = [];

  // 1. User permission
  const canCreatePaper = hasPermission(params.user.role, 'create_paper_order');
  const canRequestLive = hasPermission(params.user.role, 'request_live_order');
  const userPermOk =
    mode === 'CONTROLLED_LIVE_TRADING' ? canRequestLive : canCreatePaper;
  checks.push({
    name: 'user_permission',
    status: userPermOk ? 'pass' : 'block',
    value: params.user.role,
    reason: userPermOk
      ? undefined
      : `Role ${params.user.role} lacks order permission for mode ${mode}`,
  });

  // 2. Organization permission & allowlist
  const orgOk =
    Boolean(org) &&
    (mode !== 'CONTROLLED_LIVE_TRADING' ||
      (Boolean(org?.liveTradingAllowlisted) && params.user.liveTradingAllowlisted));
  checks.push({
    name: 'organization_permission',
    status: orgOk ? 'pass' : 'block',
    value: org?.orgId ?? 'missing',
    reason: orgOk
      ? undefined
      : 'Organization or user is not allowlisted for controlled live trading',
  });

  // 3. Operating mode
  const modeAllowsOrders =
    (mode === 'PAPER_TRADING' && store.featureFlags.paperTradingEnabled) ||
    (mode === 'CONTROLLED_LIVE_TRADING' &&
      store.featureFlags.controlledLiveTradingEnabled);
  checks.push({
    name: 'operating_mode',
    status: modeAllowsOrders ? 'pass' : 'block',
    value: mode,
    reason: modeAllowsOrders
      ? undefined
      : `Operating mode ${mode} or feature flag blocks order submission`,
  });

  // 4. Exchange connectivity
  const exConnected = params.order.marketContext?.exchangeConnected ?? true;
  checks.push({
    name: 'exchange_connectivity',
    status: exConnected ? 'pass' : 'block',
    value: exConnected ? 'connected' : 'disconnected',
    reason: exConnected ? undefined : 'Exchange market feed disconnected',
  });

  // 5. Market-data freshness
  const ageMs = params.order.marketContext?.dataAgeMs ?? 0;
  const freshOk = ageMs <= MARKET_STALE_THRESHOLD_MS;
  checks.push({
    name: 'market_data_freshness',
    status: freshOk ? 'pass' : 'block',
    value: `${ageMs} ms`,
    limit: `${MARKET_STALE_THRESHOLD_MS} ms`,
    reason: freshOk ? undefined : 'Market data is stale; order blocked',
  });

  // 6. Instrument status
  const instActive =
    (params.order.instrument.startsWith('BTC-') ||
      params.order.instrument.startsWith('ETH-')) &&
    (params.order.marketContext?.instrumentActive ?? true);
  checks.push({
    name: 'instrument_status',
    status: instActive ? 'pass' : 'block',
    value: params.order.instrument,
    reason: instActive
      ? undefined
      : 'Instrument inactive or outside approved BTC/ETH options class',
  });

  // 7. Price sanity & tick size
  const tickSize = params.order.marketContext?.tickSize ?? 0.0001;
  const limitPrice = params.order.limitPrice;
  let priceOk = true;
  let priceReason: string | undefined;
  if (params.order.orderType === 'LIMIT') {
    if (!limitPrice || limitPrice <= 0) {
      priceOk = false;
      priceReason = 'Limit order requires positive limit price';
    } else if (tickSize > 0) {
      const remainder = Math.abs(
        Math.round(limitPrice / tickSize) * tickSize - limitPrice
      );
      if (remainder > 1e-6 && limitPrice < 5) {
        priceOk = false;
        priceReason = `Limit price ${limitPrice} does not align to tick size ${tickSize}`;
      }
    }
  }
  checks.push({
    name: 'price_sanity_and_tick_size',
    status: priceOk ? 'pass' : 'block',
    value: limitPrice ?? 'MARKET',
    limit: `tick ${tickSize}`,
    reason: priceReason,
  });

  // 8. Quantity & notional limit
  const unitPriceUsd =
    params.order.marketContext?.markUsd ??
    (limitPrice ? (limitPrice < 5 ? limitPrice * (params.order.marketContext?.spotPrice ?? 53_000) : limitPrice) : 2_000);
  const notionalUsd = Number((unitPriceUsd * params.order.quantity).toFixed(2));
  const maxNotional = limits?.maxOrderNotionalUsd ?? 50_000;
  const notionalOk = notionalUsd <= maxNotional;
  checks.push({
    name: 'quantity_and_notional_limit',
    status: notionalOk ? 'pass' : 'block',
    value: notionalUsd,
    limit: maxNotional,
    reason: notionalOk
      ? undefined
      : `Order notional $${notionalUsd} exceeds limit $${maxNotional}`,
  });

  // 9. Position limit
  const existingPos = Array.from(store.positions.values()).find(
    (p) =>
      p.accountId === params.account.accountId &&
      p.instrument === params.order.instrument
  );
  const signedDeltaQty =
    params.order.side === 'BUY' ? params.order.quantity : -params.order.quantity;
  const projectedQty = Math.abs((existingPos?.netQuantity ?? 0) + signedDeltaQty);
  const maxPosQty = limits?.maxPositionContracts ?? 15;
  const posOk = projectedQty <= maxPosQty;
  checks.push({
    name: 'position_limit',
    status: posOk ? 'pass' : 'block',
    value: projectedQty,
    limit: maxPosQty,
    reason: posOk
      ? undefined
      : `Projected position ${projectedQty} exceeds ${maxPosQty} contract cap`,
  });

  // 10. Per-symbol exposure
  const projectedExposureUsd = Number((projectedQty * unitPriceUsd).toFixed(2));
  const maxSymbolExposure = limits?.maxSymbolExposureUsd ?? 100_000;
  const exposureOk = projectedExposureUsd <= maxSymbolExposure;
  checks.push({
    name: 'per_symbol_exposure',
    status: exposureOk ? 'pass' : 'block',
    value: projectedExposureUsd,
    limit: maxSymbolExposure,
    reason: exposureOk
      ? undefined
      : `Projected symbol exposure $${projectedExposureUsd} exceeds $${maxSymbolExposure}`,
  });

  // 11. Net Delta and Gamma limit
  const orgPositions = Array.from(store.positions.values()).filter(
    (p) => p.accountId === params.account.accountId
  );
  const curNetDelta = orgPositions.reduce((a, p) => a + p.delta * p.netQuantity, 0);
  const curNetGamma = orgPositions.reduce((a, p) => a + p.gamma * p.netQuantity, 0);
  const greeksOk =
    Math.abs(curNetDelta) <= (limits?.maxNetDelta ?? 3.0) &&
    Math.abs(curNetGamma) <= (limits?.maxNetGamma ?? 0.05);
  checks.push({
    name: 'net_delta_and_gamma_limit',
    status: greeksOk ? 'pass' : 'block',
    value: `Δ=${curNetDelta.toFixed(2)}, Γ=${curNetGamma.toFixed(4)}`,
    limit: `Δ<=${limits?.maxNetDelta ?? 3.0}, Γ<=${limits?.maxNetGamma ?? 0.05}`,
    reason: greeksOk ? undefined : 'Account Delta or Gamma exposure exceeds limit',
  });

  // 12. Available balance
  const estRequiredUsd = params.order.side === 'BUY' ? notionalUsd : notionalUsd * 0.5;
  const balanceOk = params.account.cashBalanceUsd >= estRequiredUsd;
  checks.push({
    name: 'available_balance',
    status: balanceOk ? 'pass' : 'block',
    value: params.account.cashBalanceUsd,
    limit: estRequiredUsd,
    reason: balanceOk ? undefined : 'Insufficient available cash balance',
  });

  // 13. Maintenance margin & strict 50% cash-margin threshold
  const projectedMargin = params.account.maintenanceMarginUsd + notionalUsd * 0.35;
  const cashMarginRatio =
    params.account.cashBalanceUsd > 0
      ? projectedMargin / params.account.cashBalanceUsd
      : 1;
  const maxCashMarginRatio = limits?.maxCashMarginRatio ?? 0.5;
  const marginOk = cashMarginRatio <= maxCashMarginRatio;
  checks.push({
    name: 'maintenance_margin',
    status: marginOk ? 'pass' : 'block',
    value: `${(cashMarginRatio * 100).toFixed(1)}%`,
    limit: `${(maxCashMarginRatio * 100).toFixed(1)}%`,
    reason: marginOk
      ? undefined
      : `Projected cash-margin ratio ${(cashMarginRatio * 100).toFixed(1)}% breaches strict ${(maxCashMarginRatio * 100).toFixed(0)}% server threshold`,
  });

  // 14. Maximum drawdown (5% strict server limit)
  const equity = params.account.cashBalanceUsd + params.account.dailyPnlUsd;
  const drawdown =
    params.account.peakEquityUsd > 0
      ? Math.max(0, (params.account.peakEquityUsd - equity) / params.account.peakEquityUsd)
      : 0;
  const maxDd = limits?.maxDrawdownPct ?? 0.05;
  const ddOk = drawdown < maxDd;
  checks.push({
    name: 'maximum_drawdown',
    status: ddOk ? 'pass' : 'block',
    value: `${(drawdown * 100).toFixed(2)}%`,
    limit: `${(maxDd * 100).toFixed(2)}%`,
    reason: ddOk
      ? undefined
      : `Drawdown ${(drawdown * 100).toFixed(2)}% breached ${(maxDd * 100).toFixed(1)}% limit`,
  });

  // 15. Daily loss limit
  const maxDailyLoss = limits?.maxDailyLossUsd ?? 25_000;
  const dailyLossOk = -params.account.dailyPnlUsd < maxDailyLoss;
  checks.push({
    name: 'daily_loss_limit',
    status: dailyLossOk ? 'pass' : 'block',
    value: params.account.dailyPnlUsd,
    limit: -maxDailyLoss,
    reason: dailyLossOk ? undefined : 'Daily loss limit breached',
  });

  // 16. Liquidity & spread limit
  const bid = params.order.marketContext?.bid;
  const ask = params.order.marketContext?.ask;
  const spreadBps =
    bid && ask && bid > 0 ? ((ask - bid) / ((ask + bid) / 2)) * 10_000 : 0;
  const maxSpread = limits?.maxSpreadBps ?? 450;
  const spreadOk = spreadBps <= maxSpread;
  checks.push({
    name: 'liquidity_and_spread_limit',
    status: spreadOk ? 'pass' : 'warn',
    value: `${spreadBps.toFixed(1)} bps`,
    limit: `${maxSpread} bps`,
    reason: spreadOk
      ? undefined
      : `Wide bid/ask spread (${spreadBps.toFixed(1)} bps) exceeds ${maxSpread} bps`,
  });

  // 17. Strategy approval
  const stratOk =
    Boolean(strategy) &&
    strategy!.orgId === params.user.orgId &&
    (mode === 'PAPER_TRADING'
      ? strategy!.state === 'PAPER_ENABLED' || strategy!.state === 'LIVE_ENABLED'
      : strategy!.state === 'LIVE_ENABLED');
  checks.push({
    name: 'strategy_approval',
    status: stratOk ? 'pass' : 'block',
    value: strategy?.state ?? 'NOT_FOUND',
    reason: stratOk
      ? undefined
      : `Strategy ${params.order.strategyId} state (${strategy?.state ?? 'missing'}) does not permit ${mode}`,
  });

  // 18. Duplicate-order detection (same instrument/side/qty within 5s without idempotency match)
  const fiveSecAgo = Date.now() - 5000;
  const dup = Array.from(store.orders.values()).find(
    (o) =>
      o.orgId === params.user.orgId &&
      o.instrument === params.order.instrument &&
      o.side === params.order.side &&
      o.quantity === params.order.quantity &&
      o.idempotencyKey !== params.order.idempotencyKey &&
      Date.parse(o.createdAt) > fiveSecAgo &&
      o.status !== 'REJECTED' &&
      o.status !== 'CANCELLED'
  );
  checks.push({
    name: 'duplicate_order_detection',
    status: dup ? 'block' : 'pass',
    reason: dup ? `Duplicate order detected within 5s (${dup.orderId})` : undefined,
  });

  // 19. Circuit-breaker & reconciliation state
  const reconOk = params.account.reconciliationStatus === 'SYNCED';
  const cbOk = mode !== 'HALTED' && reconOk;
  checks.push({
    name: 'circuit_breaker_state',
    status: cbOk ? 'pass' : 'block',
    value: mode === 'HALTED' ? 'HALTED' : params.account.reconciliationStatus,
    reason: cbOk
      ? undefined
      : mode === 'HALTED'
        ? 'Global system is HALTED'
        : 'Account requires manual reconciliation (RECONCILIATION_REQUIRED)',
  });

  const approved = !checks.some((c) => c.status === 'block');
  const requiresApproval =
    mode === 'CONTROLLED_LIVE_TRADING' &&
    (limits?.requireManualApprovalLive ?? true);

  return {
    approved,
    checkedAt: new Date().toISOString(),
    checks,
    requiresApproval,
  };
}

/**
 * Evaluate server-side strategy & account circuit breakers (5% drawdown, 50% cash-margin, reconciliation).
 */
export function evaluateAccountCircuitBreakers(
  orgId: string,
  account: AccountRecord
): { tripped: boolean; reason?: string } {
  const store = getPlatformStore();
  const limits = store.riskLimits.get(orgId);
  if (!limits) return { tripped: false };

  const equity = account.cashBalanceUsd + account.dailyPnlUsd;
  const drawdown =
    account.peakEquityUsd > 0
      ? Math.max(0, (account.peakEquityUsd - equity) / account.peakEquityUsd)
      : 0;
  const cashMarginRatio =
    account.cashBalanceUsd > 0
      ? account.maintenanceMarginUsd / account.cashBalanceUsd
      : 1;

  let reason: string | undefined;
  if (drawdown >= limits.maxDrawdownPct) {
    reason = `Drawdown ${(drawdown * 100).toFixed(2)}% breached ${(limits.maxDrawdownPct * 100).toFixed(1)}% server limit`;
  } else if (cashMarginRatio > limits.maxCashMarginRatio) {
    reason = `Cash-margin ratio ${(cashMarginRatio * 100).toFixed(1)}% breached ${(limits.maxCashMarginRatio * 100).toFixed(1)}% server limit`;
  } else if (-account.dailyPnlUsd >= limits.maxDailyLossUsd) {
    reason = `Daily loss $${(-account.dailyPnlUsd).toFixed(2)} breached $${limits.maxDailyLossUsd}`;
  } else if (account.reconciliationStatus === 'RECONCILIATION_REQUIRED') {
    reason = 'Account state mismatch (RECONCILIATION_REQUIRED)';
  }

  if (reason) {
    for (const strat of store.strategies.values()) {
      if (strat.orgId === orgId && strat.state !== 'DISABLED') {
        strat.state = 'HALTED';
        strat.circuitBreakerReason = reason;
        strat.updatedAt = new Date().toISOString();
      }
    }
    appendAuditEvent({
      orgId,
      actorId: 'RISK_ENGINE',
      actorRole: 'SYSTEM',
      action: 'CIRCUIT_BREAKER_TRIPPED',
      target: account.accountId,
      afterState: { reason, drawdown, cashMarginRatio },
      result: 'SUCCESS',
    });
    broadcastPlatformEvent('circuit_breaker', { orgId, reason });
    return { tripped: true, reason };
  }

  return { tripped: false };
}
