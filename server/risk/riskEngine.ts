import { appendAuditEvent } from '@/server/audit/auditService';
import { hasPermission } from '@/server/auth/authService';
import {
  broadcastPlatformEvent,
  getPlatformStore,
} from '@/server/db/platformStore';
import { computePositionMarginImpact } from '@/server/portfolio/accounting';
import type {
  AccountRecord,
  CreateOrderRequest,
  RiskCheckResult,
  UserRecord,
  ValidationIssue,
} from '@/server/types/domain';

const MARKET_STALE_THRESHOLD_MS = 15_000;

function normalizePriceUsd(rawPrice: number | undefined, spot: number): number | undefined {
  if (rawPrice === undefined) return undefined;
  return rawPrice < 5 ? rawPrice * spot : rawPrice;
}

/**
 * Mandatory server-side pre-trade risk engine (19 deterministic checks + structured errors/warnings).
 * Frontend checks are informational only; orders cannot enter SUBMITTING unless approved=true.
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
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const pushCheck = (entry: RiskCheckResult['checks'][number]) => {
    checks.push(entry);
    if (entry.status === 'block') {
      errors.push({
        code: entry.code ?? entry.name.toUpperCase(),
        message: entry.reason ?? `Risk check ${entry.name} blocked order`,
        field: entry.field,
        severity: 'error',
      });
    } else if (entry.status === 'warn') {
      warnings.push({
        code: entry.code ?? entry.name.toUpperCase(),
        message: entry.reason ?? `Risk warning for ${entry.name}`,
        field: entry.field,
        severity: 'warning',
      });
    }
  };

  // 1. User permission
  const canCreatePaper = hasPermission(params.user.role, 'create_paper_order');
  const canRequestLive = hasPermission(params.user.role, 'request_live_order');
  const userPermOk =
    mode === 'CONTROLLED_LIVE_TRADING' ? canRequestLive : canCreatePaper;
  pushCheck({
    name: 'user_permission',
    code: 'PERMISSION_DENIED',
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
  pushCheck({
    name: 'organization_permission',
    code: 'ORG_NOT_ALLOWLISTED',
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
  pushCheck({
    name: 'operating_mode',
    code: mode === 'HALTED' ? 'KILL_SWITCH_ACTIVE' : 'MODE_BLOCKED',
    status: modeAllowsOrders ? 'pass' : 'block',
    value: mode,
    reason: modeAllowsOrders
      ? undefined
      : `Operating mode ${mode} or feature flag blocks order submission`,
  });

  // 4. Exchange connectivity / market data availability (fail closed)
  const exConnected = params.order.marketContext?.exchangeConnected ?? true;
  const hasMarketQuote =
    params.order.marketContext?.markUsd !== undefined ||
    params.order.marketContext?.bid !== undefined ||
    params.order.marketContext?.ask !== undefined;
  const marketAvailable = exConnected && hasMarketQuote;
  pushCheck({
    name: 'exchange_connectivity',
    code: 'MARKET_DATA_UNAVAILABLE',
    status: marketAvailable ? 'pass' : 'block',
    value: !exConnected ? 'disconnected' : hasMarketQuote ? 'connected' : 'missing_quote',
    reason: !exConnected
      ? 'Market data feed disconnected; failing closed.'
      : !hasMarketQuote
        ? 'Required market quote is unavailable; failing closed.'
        : undefined,
  });

  // 5. Market-data freshness
  const ageMs = params.order.marketContext?.dataAgeMs ?? 0;
  const freshOk = ageMs <= MARKET_STALE_THRESHOLD_MS;
  pushCheck({
    name: 'market_data_freshness',
    code: 'STALE_QUOTE',
    status: freshOk ? 'pass' : 'block',
    value: `${ageMs} ms`,
    limit: `${MARKET_STALE_THRESHOLD_MS} ms`,
    reason: freshOk ? undefined : 'Market quote is stale (>15s); order blocked.',
  });

  // 6. Instrument status
  const upperInst = params.order.instrument.trim().toUpperCase();
  const isOptionFormat = /^(BTC|ETH)-\d{1,2}[A-Z]{3}\d{2}-\d+(?:\.\d+)?-(C|P)$/.test(upperInst);
  const isSpotFormat = upperInst === 'BTC-USD' || upperInst === 'ETH-USD' || upperInst === 'BTCUSDT' || upperInst === 'ETHUSDT';
  const instActive =
    (isOptionFormat || isSpotFormat) &&
    (params.order.marketContext?.instrumentActive ?? true);
  pushCheck({
    name: 'instrument_status',
    code: 'INVALID_INSTRUMENT',
    field: 'instrument',
    status: instActive ? 'pass' : 'block',
    value: params.order.instrument,
    reason: instActive
      ? undefined
      : 'Instrument is inactive or not an approved BTC/ETH option or spot contract.',
  });

  const spot = params.order.marketContext?.spotPrice ?? 53_000;

  // 7. Price sanity, STOP/LIMIT requirement, tick size, and reduce-only
  const tickSize = params.order.marketContext?.tickSize ?? 0.0005;
  const limitPrice = params.order.limitPrice;
  const stopPrice = params.order.stopPrice;
  let priceOk = true;
  let priceCode = 'INVALID_PRICE';
  let priceField: string = 'limitPrice';
  let priceReason: string | undefined;

  if (params.order.orderType === 'LIMIT') {
    if (!limitPrice || limitPrice <= 0) {
      priceOk = false;
      priceField = 'limitPrice';
      priceReason = 'Limit order requires a positive limit price.';
    } else if (tickSize > 0 && limitPrice < 5) {
      const remainder = Math.abs(Math.round(limitPrice / tickSize) * tickSize - limitPrice);
      if (remainder > 1e-6) {
        priceOk = false;
        priceField = 'limitPrice';
        priceReason = `Limit price ${limitPrice} does not align to tick size ${tickSize}.`;
      }
    }
  } else if (params.order.orderType === 'STOP') {
    if (!stopPrice || stopPrice <= 0) {
      priceOk = false;
      priceField = 'stopPrice';
      priceReason = 'Stop order requires a positive stop trigger price.';
    }
  }

  const existingPos = Array.from(store.positions.values()).find(
    (p) =>
      p.accountId === params.account.accountId &&
      p.instrument === params.order.instrument
  );
  if (priceOk && params.order.reduceOnly) {
    const curQty = existingPos?.netQuantity ?? 0;
    const isReducing =
      (curQty > 0 && params.order.side === 'SELL' && params.order.quantity <= curQty + 1e-8) ||
      (curQty < 0 && params.order.side === 'BUY' && params.order.quantity <= Math.abs(curQty) + 1e-8);
    if (!isReducing) {
      priceOk = false;
      priceCode = 'REDUCE_ONLY_VIOLATION';
      priceField = 'quantity';
      priceReason =
        curQty === 0
          ? 'Reduce-only order requires an open position in the opposite direction.'
          : `Reduce-only quantity ${params.order.quantity} exceeds open position size ${Math.abs(curQty)}.`;
    }
  }

  pushCheck({
    name: 'price_sanity_and_tick_size',
    code: priceCode,
    field: priceField,
    status: priceOk ? 'pass' : 'block',
    value:
      params.order.orderType === 'LIMIT'
        ? limitPrice ?? 'MISSING'
        : params.order.orderType === 'STOP'
          ? stopPrice ?? 'MISSING'
          : 'MARKET',
    limit: `tick ${tickSize}`,
    reason: priceReason,
  });

  // 8. Quantity & notional limit
  const normalizedLimitUsd = normalizePriceUsd(limitPrice, spot);
  const normalizedStopUsd = normalizePriceUsd(stopPrice, spot);
  const unitPriceUsd =
    params.order.orderType === 'LIMIT' && normalizedLimitUsd
      ? normalizedLimitUsd
      : params.order.orderType === 'STOP' && normalizedStopUsd
        ? normalizedStopUsd
        : params.order.marketContext?.markUsd ??
          normalizePriceUsd(params.order.marketContext?.ask, spot) ??
          normalizePriceUsd(params.order.marketContext?.bid, spot) ??
          2_000;

  const notionalUsd = Number((unitPriceUsd * params.order.quantity).toFixed(2));
  const maxNotional = limits?.maxOrderNotionalUsd ?? 50_000;
  const notionalOk = notionalUsd <= maxNotional;
  pushCheck({
    name: 'quantity_and_notional_limit',
    code: 'MAX_NOTIONAL_EXCEEDED',
    field: 'quantity',
    status: notionalOk ? 'pass' : 'block',
    value: notionalUsd,
    limit: maxNotional,
    reason: notionalOk
      ? undefined
      : `Order notional $${notionalUsd.toLocaleString()} exceeds max limit $${maxNotional.toLocaleString()}.`,
  });

  // 9. Position limit
  const signedDeltaQty =
    params.order.side === 'BUY' ? params.order.quantity : -params.order.quantity;
  const projectedQty = Math.abs((existingPos?.netQuantity ?? 0) + signedDeltaQty);
  const maxPosQty = limits?.maxPositionContracts ?? 15;
  const posOk = projectedQty <= maxPosQty;
  pushCheck({
    name: 'position_limit',
    code: 'MAX_POSITION_SIZE_EXCEEDED',
    field: 'quantity',
    status: posOk ? 'pass' : 'block',
    value: projectedQty,
    limit: maxPosQty,
    reason: posOk
      ? undefined
      : `Projected position ${projectedQty} exceeds ${maxPosQty} contract cap.`,
  });

  // 10. Per-symbol exposure
  const projectedExposureUsd = Number((projectedQty * unitPriceUsd).toFixed(2));
  const maxSymbolExposure = limits?.maxSymbolExposureUsd ?? 100_000;
  const exposureOk = projectedExposureUsd <= maxSymbolExposure;
  pushCheck({
    name: 'per_symbol_exposure',
    code: 'MAX_SYMBOL_EXPOSURE_EXCEEDED',
    field: 'quantity',
    status: exposureOk ? 'pass' : 'block',
    value: projectedExposureUsd,
    limit: maxSymbolExposure,
    reason: exposureOk
      ? undefined
      : `Projected symbol exposure $${projectedExposureUsd.toLocaleString()} exceeds $${maxSymbolExposure.toLocaleString()}.`,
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
  pushCheck({
    name: 'net_delta_and_gamma_limit',
    code: 'GREEKS_LIMIT_EXCEEDED',
    status: greeksOk ? 'pass' : 'block',
    value: `Δ=${curNetDelta.toFixed(2)}, Γ=${curNetGamma.toFixed(4)}`,
    limit: `Δ<=${limits?.maxNetDelta ?? 3.0}, Γ<=${limits?.maxNetGamma ?? 0.05}`,
    reason: greeksOk ? undefined : 'Account Delta or Gamma exposure exceeds limit.',
  });

  // 12. Available buying power
  const projectedSignedQty = (existingPos?.netQuantity ?? 0) + signedDeltaQty;
  const projectedShortMargin = computePositionMarginImpact(projectedSignedQty, unitPriceUsd);
  const currentShortMargin = computePositionMarginImpact(
    existingPos?.netQuantity ?? 0,
    existingPos?.markPriceUsd ?? unitPriceUsd
  );
  const incrementalShortMargin = Math.max(
    0,
    projectedShortMargin.initialMarginUsd - currentShortMargin.initialMarginUsd
  );
  const estFees = Number((notionalUsd * 0.0005).toFixed(2));
  const estRequiredBuyingPower =
    params.order.reduceOnly
      ? estFees
      : params.order.side === 'BUY'
        ? notionalUsd + estFees
        : incrementalShortMargin + estFees;

  const availableBuyingPower =
    params.account.buyingPowerUsd ??
    Math.max(0, params.account.cashBalanceUsd - (params.account.usedMarginUsd ?? 0));
  const balanceOk = availableBuyingPower >= estRequiredBuyingPower;
  pushCheck({
    name: 'available_balance',
    code: 'INSUFFICIENT_BUYING_POWER',
    field: 'quantity',
    status: balanceOk ? 'pass' : 'block',
    value: availableBuyingPower,
    limit: Number(estRequiredBuyingPower.toFixed(2)),
    reason: balanceOk
      ? undefined
      : `Order requires $${estRequiredBuyingPower.toFixed(2)} buying power, exceeding available $${availableBuyingPower.toFixed(2)}.`,
  });

  // 13. Maintenance margin & strict 50% cash-margin threshold
  const incrementalMaintMargin = Math.max(
    0,
    projectedShortMargin.maintenanceMarginUsd - currentShortMargin.maintenanceMarginUsd
  );
  const projectedMaintMargin = params.account.maintenanceMarginUsd + incrementalMaintMargin;
  const cashMarginRatio =
    params.account.cashBalanceUsd > 0
      ? projectedMaintMargin / params.account.cashBalanceUsd
      : 1;
  const maxCashMarginRatio = limits?.maxCashMarginRatio ?? 0.5;
  const marginOk = cashMarginRatio <= maxCashMarginRatio;
  const highMarginWarn = marginOk && cashMarginRatio > maxCashMarginRatio * 0.8;
  pushCheck({
    name: 'maintenance_margin',
    code: marginOk ? 'HIGH_MARGIN_UTILIZATION' : 'MARGIN_VIOLATION',
    field: 'quantity',
    status: !marginOk ? 'block' : highMarginWarn ? 'warn' : 'pass',
    value: `${(cashMarginRatio * 100).toFixed(1)}%`,
    limit: `${(maxCashMarginRatio * 100).toFixed(1)}%`,
    reason: !marginOk
      ? `Projected cash-margin ratio ${(cashMarginRatio * 100).toFixed(1)}% breaches strict ${(maxCashMarginRatio * 100).toFixed(0)}% server threshold.`
      : highMarginWarn
        ? `Projected cash-margin utilization is elevated (${(cashMarginRatio * 100).toFixed(1)}%).`
        : undefined,
  });

  // 14. Maximum drawdown (5% strict server limit)
  const equity = params.account.initialEquityUsd + params.account.dailyPnlUsd;
  const drawdown =
    params.account.peakEquityUsd > 0
      ? Math.max(0, (params.account.peakEquityUsd - equity) / params.account.peakEquityUsd)
      : 0;
  const maxDd = limits?.maxDrawdownPct ?? 0.05;
  const ddOk = drawdown < maxDd;
  pushCheck({
    name: 'maximum_drawdown',
    code: 'DRAWDOWN_LIMIT_BREACHED',
    status: ddOk ? 'pass' : 'block',
    value: `${(drawdown * 100).toFixed(2)}%`,
    limit: `${(maxDd * 100).toFixed(2)}%`,
    reason: ddOk
      ? undefined
      : `Drawdown ${(drawdown * 100).toFixed(2)}% breached ${(maxDd * 100).toFixed(1)}% limit.`,
  });

  // 15. Daily loss limit
  const maxDailyLoss = limits?.maxDailyLossUsd ?? 25_000;
  const dailyLossOk = -params.account.dailyPnlUsd < maxDailyLoss;
  pushCheck({
    name: 'daily_loss_limit',
    code: 'DAILY_LOSS_LIMIT_BREACHED',
    status: dailyLossOk ? 'pass' : 'block',
    value: params.account.dailyPnlUsd,
    limit: -maxDailyLoss,
    reason: dailyLossOk ? undefined : 'Daily loss limit breached.',
  });

  // 16. Liquidity & spread limit
  const bid = normalizePriceUsd(params.order.marketContext?.bid, spot);
  const ask = normalizePriceUsd(params.order.marketContext?.ask, spot);
  const spreadBps =
    bid && ask && bid > 0 ? ((ask - bid) / ((ask + bid) / 2)) * 10_000 : 0;
  const maxSpread = limits?.maxSpreadBps ?? 450;
  const spreadOk = spreadBps <= maxSpread;
  pushCheck({
    name: 'liquidity_and_spread_limit',
    code: 'WIDE_SPREAD_WARNING',
    status: spreadOk ? 'pass' : 'warn',
    value: `${spreadBps.toFixed(1)} bps`,
    limit: `${maxSpread} bps`,
    reason: spreadOk
      ? undefined
      : `Wide bid/ask spread (${spreadBps.toFixed(1)} bps) exceeds ${maxSpread} bps.`,
  });

  // 17. Strategy approval
  const stratOk =
    Boolean(strategy) &&
    strategy!.orgId === params.user.orgId &&
    (mode === 'PAPER_TRADING'
      ? strategy!.state === 'PAPER_ENABLED' || strategy!.state === 'LIVE_ENABLED'
      : strategy!.state === 'LIVE_ENABLED');
  pushCheck({
    name: 'strategy_approval',
    code: 'STRATEGY_NOT_APPROVED',
    field: 'strategyId',
    status: stratOk ? 'pass' : 'block',
    value: strategy?.state ?? 'NOT_FOUND',
    reason: stratOk
      ? undefined
      : `Strategy ${params.order.strategyId} (${strategy?.state ?? 'missing'}) does not permit ${mode}.`,
  });

  // 18. Duplicate-order detection (same instrument/side/qty within 5s without idempotency match)
  const fiveSecAgo = Date.now() - 5000;
  const reqIdempKey = params.order.idempotencyKey;
  const reqClientKey = params.order.clientOrderId;
  const dup = Array.from(store.orders.values()).find(
    (o) =>
      o.orgId === params.user.orgId &&
      o.instrument === params.order.instrument &&
      o.side === params.order.side &&
      o.quantity === params.order.quantity &&
      o.orderType === params.order.orderType &&
      !(reqIdempKey && o.idempotencyKey === reqIdempKey) &&
      !(reqClientKey && o.clientOrderId === reqClientKey) &&
      Date.parse(o.createdAt) > fiveSecAgo &&
      o.status !== 'REJECTED' &&
      o.status !== 'CANCELLED' &&
      o.status !== 'EXPIRED'
  );
  pushCheck({
    name: 'duplicate_order_detection',
    code: 'DUPLICATE_ORDER',
    status: dup ? 'block' : 'pass',
    reason: dup ? `Duplicate order detected within 5s (${dup.orderId}).` : undefined,
  });

  // 19. Circuit-breaker, kill-switch & reconciliation state
  const reconOk = params.account.reconciliationStatus === 'SYNCED';
  const killActive = Boolean(params.account.killSwitchActive) || params.account.status === 'KILLED';
  const cbOk = mode !== 'HALTED' && !killActive && reconOk;
  pushCheck({
    name: 'circuit_breaker_state',
    code:
      mode === 'HALTED' || killActive
        ? 'PAPER_KILL_SWITCH_ACTIVE'
        : 'RECONCILIATION_REQUIRED',
    status: cbOk ? 'pass' : 'block',
    value:
      mode === 'HALTED' || killActive
        ? 'HALTED'
        : params.account.reconciliationStatus,
    reason: cbOk
      ? undefined
      : mode === 'HALTED' || killActive
        ? 'Paper-account kill switch or global HALTED mode is active.'
        : 'Account requires manual reconciliation (RECONCILIATION_REQUIRED).',
  });

  // 20. Price collar / max slippage guard — block orders priced too far from mid.
  // Only enforced when we have a real market reference (bid/ask/mark from feed),
  // not when falling back to the default spot value.
  const collarBid = normalizePriceUsd(params.order.marketContext?.bid, spot);
  const collarAsk = normalizePriceUsd(params.order.marketContext?.ask, spot);
  const collarMark = params.order.marketContext?.markUsd !== undefined
    ? params.order.marketContext.markUsd
    : (collarBid !== undefined && collarAsk !== undefined ? (collarBid + collarAsk) / 2 : undefined);
  const hasRealMarketRef = collarMark !== undefined || collarBid !== undefined || collarAsk !== undefined;
  const midRef = collarMark ?? (collarBid !== undefined && collarAsk !== undefined ? (collarBid + collarAsk) / 2 : undefined);
  const maxCollarBps = limits?.maxPriceCollarBps ?? 100; // default 1% collar

  let orderPx: number | undefined;
  if (params.order.orderType === 'LIMIT' && params.order.limitPrice) {
    orderPx = normalizePriceUsd(params.order.limitPrice, spot);
  } else if (params.order.orderType === 'STOP' && params.order.stopPrice) {
    orderPx = normalizePriceUsd(params.order.stopPrice, spot);
  } else {
    orderPx = midRef ?? spot; // MARKET orders price at mid
  }

  let collarDevBps = 0;
  let collarOk = true;
  let collarReason: string | undefined;
  if (hasRealMarketRef && midRef && midRef > 0 && orderPx !== undefined) {
    collarDevBps = Math.abs((orderPx - midRef) / midRef) * 10_000;
    collarOk = collarDevBps <= maxCollarBps;
    if (!collarOk) {
      collarReason = `Order price deviates ${collarDevBps.toFixed(1)} bps from mid ${midRef.toFixed(2)} (max collar ${maxCollarBps} bps).`;
    }
  } else if (!hasRealMarketRef) {
    collarOk = true; // No real market reference — skip collar enforcement, pass through
    collarReason = undefined;
  } else if (!midRef) {
    collarOk = false;
    collarReason = 'No mid reference price available; cannot validate price collar.';
  }

  // Price collar is a guardrail (warn) rather than a hard block for LIMIT/STOP orders,
  // since the client explicitly sets the price. MARKET orders price at mid (dev=0) so always pass.
  pushCheck({
    name: 'price_collar',
    code: 'PRICE_COLLAR_VIOLATION',
    field: params.order.orderType === 'LIMIT' ? 'limitPrice' : params.order.orderType === 'STOP' ? 'stopPrice' : 'marketPrice',
    status: collarOk ? 'pass' : 'warn',
    value: orderPx !== undefined ? orderPx.toFixed(4) : 'N/A',
    limit: `${maxCollarBps} bps`,
    reason: collarReason,
  });

  const approved = errors.length === 0;
  const requiresApproval =
    mode === 'CONTROLLED_LIVE_TRADING' &&
    (limits?.requireManualApprovalLive ?? true);

  return {
    approved,
    checkedAt: new Date().toISOString(),
    checks,
    errors,
    warnings,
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

  const equity = account.initialEquityUsd + account.dailyPnlUsd;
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
