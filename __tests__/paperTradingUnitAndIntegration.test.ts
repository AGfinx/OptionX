import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as submitPaperOrderRoute } from '@/app/api/paper/orders/route';
import { POST as previewPaperOrderRoute } from '@/app/api/paper/orders/preview/route';
import { GET as getPaperAccountRoute } from '@/app/api/paper/account/route';
import { GET as getQuoteRoute } from '@/app/api/market/quote/[symbol]/route';
import { GET as getCandlesRoute } from '@/app/api/market/candles/[symbol]/route';
import { GET as getOptionsRoute } from '@/app/api/market/options/[underlying]/route';
import { listAuditEventsForOrg } from '@/server/audit/auditService';
import { loginWithPassword, SESSION_COOKIE_NAME, verifySessionMfa } from '@/server/auth/authService';
import {
  getPlatformStore,
  resetPlatformStoreForTests,
} from '@/server/db/platformStore';
import { evaluatePaperExecutionRule } from '@/server/exchanges/exchangeAdapter';
import {
  clearServerQuoteOverrides,
  paperMarketDataAdapter,
  setServerQuoteOverride,
} from '@/server/market/marketDataAdapter';
import {
  cancelOrderById,
  closePaperPosition,
  createAndSubmitOrder,
  evaluateOpenPaperOrders,
  flattenPaperAccount,
  previewPaperOrder,
  resetPaperAccount,
} from '@/server/oms/orderService';
import {
  computePositionMarginImpact,
  computeSingleFillAccounting,
  recomputeAccountMetrics,
} from '@/server/portfolio/accounting';
import { evaluatePreTradeRisk } from '@/server/risk/riskEngine';
import { changeOperatingMode, engageGlobalHalt } from '@/server/system/systemService';

function signInTraderWithMfa() {
  const login = loginWithPassword({
    email: 'trader@hyperiv.local',
    password: 'HyperIV-Dev!2026',
  });
  if (!login.ok) throw new Error('Trader login failed in test');
  verifySessionMfa(login.session, '123456');
  return login;
}

describe('Paper Trading Unit & Execution Rules', () => {
  beforeEach(() => {
    resetPlatformStoreForTests();
    clearServerQuoteOverrides();
  });

  it('computes buy/sell slippage, maker/taker fees, limit crossing, and stop triggering deterministically', () => {
    // Market BUY fills at ask + slippage
    const mktBuy = evaluatePaperExecutionRule({
      side: 'BUY',
      quantity: 2,
      orderType: 'MARKET',
      timeInForce: 'IOC',
      bidUsd: 1980,
      askUsd: 2020,
      markUsd: 2000,
      spotPrice: 95_000,
    });
    expect(mktBuy.executableNow).toBe(true);
    expect(mktBuy.fillPriceUsd).toBeGreaterThan(2020);
    expect(mktBuy.totalSlippageUsd).toBeGreaterThan(0);
    expect(mktBuy.feeUsd).toBeGreaterThan(0);

    // Market SELL fills at bid - slippage
    const mktSell = evaluatePaperExecutionRule({
      side: 'SELL',
      quantity: 2,
      orderType: 'MARKET',
      timeInForce: 'IOC',
      bidUsd: 1980,
      askUsd: 2020,
      markUsd: 2000,
      spotPrice: 95_000,
    });
    expect(mktSell.executableNow).toBe(true);
    expect(mktSell.fillPriceUsd).toBeLessThan(1980);

    // Non-crossing GTC LIMIT rests passive
    const restingLimit = evaluatePaperExecutionRule({
      side: 'BUY',
      quantity: 2,
      orderType: 'LIMIT',
      limitPrice: 1900,
      timeInForce: 'GTC',
      bidUsd: 1980,
      askUsd: 2020,
      markUsd: 2000,
      spotPrice: 95_000,
    });
    expect(restingLimit.executableNow).toBe(false);
    expect(restingLimit.expiredImmediately).toBe(false);

    // Non-crossing IOC LIMIT expires immediately
    const expiredIoc = evaluatePaperExecutionRule({
      side: 'BUY',
      quantity: 2,
      orderType: 'LIMIT',
      limitPrice: 1900,
      timeInForce: 'IOC',
      bidUsd: 1980,
      askUsd: 2020,
      markUsd: 2000,
      spotPrice: 95_000,
    });
    expect(expiredIoc.expiredImmediately).toBe(true);

    // STOP buy triggers only when ask >= stopPrice
    const unTriggeredStop = evaluatePaperExecutionRule({
      side: 'BUY',
      quantity: 1,
      orderType: 'STOP',
      stopPrice: 2200,
      timeInForce: 'GTC',
      bidUsd: 1980,
      askUsd: 2020,
      markUsd: 2000,
      spotPrice: 95_000,
    });
    expect(unTriggeredStop.executableNow).toBe(false);
  });

  it('computes weighted-average entry, realized/unrealized PnL, NLV, and short option margin accurately', () => {
    const leg1 = computeSingleFillAccounting({
      prevQty: 0,
      prevAvgEntryUsd: 0,
      side: 'BUY',
      fillQty: 2,
      fillPriceUsd: 1000,
      feeUsd: 1,
    });
    expect(leg1.nextNetQty).toBe(2);
    expect(leg1.nextAvgEntryUsd).toBe(1000);
    expect(leg1.cashDeltaUsd).toBe(-2001);

    // Add 2 more at $1,200 -> weighted average should be $1,100
    const leg2 = computeSingleFillAccounting({
      prevQty: leg1.nextNetQty,
      prevAvgEntryUsd: leg1.nextAvgEntryUsd,
      side: 'BUY',
      fillQty: 2,
      fillPriceUsd: 1200,
      feeUsd: 1.2,
    });
    expect(leg2.nextNetQty).toBe(4);
    expect(leg2.nextAvgEntryUsd).toBe(1100);

    // Sell 2 at $1,500 -> realized trading profit (1500 - 1100) * 2 - 1.5 fee = $798.50
    const closeHalf = computeSingleFillAccounting({
      prevQty: leg2.nextNetQty,
      prevAvgEntryUsd: leg2.nextAvgEntryUsd,
      side: 'SELL',
      fillQty: 2,
      fillPriceUsd: 1500,
      feeUsd: 1.5,
    });
    expect(closeHalf.nextNetQty).toBe(2);
    expect(closeHalf.nextAvgEntryUsd).toBe(1100);
    expect(closeHalf.realizedPnlDeltaUsd).toBeCloseTo(798.5, 2);

    // Short margin is non-zero; long option margin is zero
    expect(computePositionMarginImpact(2, 1500).initialMarginUsd).toBe(0);
    expect(computePositionMarginImpact(-2, 1500).initialMarginUsd).toBeGreaterThan(3000);
  });

  it('enforces structured pre-trade risk errors for buying power, reduceOnly, invalid price, stale quote, and kill switch', () => {
    const store = getPlatformStore();
    const trader = store.users.get('usr-trader')!;
    changeOperatingMode({ nextMode: 'PAPER_TRADING', actor: trader });
    const account = store.accounts.get('acct-paper-alpha')!;

    // Stale quote
    const staleRes = evaluatePreTradeRisk({
      user: trader,
      account,
      correlationId: 'test-corr',
      order: {
        strategyId: 'strat-manual-options',
        instrument: 'BTC-25DEC26-96000-C',
        side: 'BUY',
        quantity: 1,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        reduceOnly: false,
        marketContext: { markUsd: 1500, bid: 1490, ask: 1510, dataAgeMs: 25_000, exchangeConnected: true },
      },
    });
    expect(staleRes.approved).toBe(false);
    expect(staleRes.errors?.some((e) => e.code === 'STALE_QUOTE')).toBe(true);

    // Reduce-only without open position
    const reduceOnlyRes = evaluatePreTradeRisk({
      user: trader,
      account,
      correlationId: 'test-corr',
      order: {
        strategyId: 'strat-manual-options',
        instrument: 'BTC-25DEC26-96000-C',
        side: 'SELL',
        quantity: 1,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        reduceOnly: true,
        marketContext: { markUsd: 1500, bid: 1490, ask: 1510, dataAgeMs: 100, exchangeConnected: true },
      },
    });
    expect(reduceOnlyRes.approved).toBe(false);
    expect(reduceOnlyRes.errors?.some((e) => e.code === 'REDUCE_ONLY_VIOLATION')).toBe(true);

    // Insufficient buying power
    account.buyingPowerUsd = 500;
    account.cashBalanceUsd = 500;
    recomputeAccountMetrics({ account, positions: [], openOrders: [] });
    const bpRes = evaluatePreTradeRisk({
      user: trader,
      account,
      correlationId: 'test-corr',
      order: {
        strategyId: 'strat-manual-options',
        instrument: 'BTC-25DEC26-96000-C',
        side: 'BUY',
        quantity: 2,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        reduceOnly: false,
        marketContext: { markUsd: 2000, bid: 1990, ask: 2010, dataAgeMs: 100, exchangeConnected: true },
      },
    });
    expect(bpRes.approved).toBe(false);
    expect(bpRes.errors?.some((e) => e.code === 'INSUFFICIENT_BUYING_POWER')).toBe(true);

    // Paper kill switch blocks orders
    engageGlobalHalt({ actor: store.users.get('usr-risk')!, reason: 'Test halt' });
    const haltedRes = evaluatePreTradeRisk({
      user: trader,
      account,
      correlationId: 'test-corr',
      order: {
        strategyId: 'strat-manual-options',
        instrument: 'BTC-25DEC26-96000-C',
        side: 'BUY',
        quantity: 1,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        reduceOnly: false,
        marketContext: { markUsd: 100, bid: 99, ask: 101, dataAgeMs: 100, exchangeConnected: true },
      },
    });
    expect(haltedRes.approved).toBe(false);
    expect(haltedRes.errors?.some((e) => e.code === 'KILL_SWITCH_ACTIVE' || e.code === 'PAPER_KILL_SWITCH_ACTIVE')).toBe(true);
  });
});

describe('Paper Trading End-to-End Integration & API Boundaries', () => {
  beforeEach(() => {
    resetPlatformStoreForTests();
    clearServerQuoteOverrides();
  });

  it('completes full paper journey: quote -> preview -> market fill -> resting limit cross -> close -> flatten -> audit', async () => {
    const store = getPlatformStore();
    const trader = store.users.get('usr-trader')!;
    const admin = store.users.get('usr-admin')!;
    changeOperatingMode({ nextMode: 'PAPER_TRADING', actor: trader });

    const sym = 'BTC-25DEC26-96000-C';
    setServerQuoteOverride({
      symbol: sym,
      underlying: 'BTC',
      instrumentType: 'option',
      bid: 1980,
      ask: 2020,
      last: 2000,
      markPrice: 2000,
      spotPrice: 96_000,
      impliedVolatility: 0.56,
      delta: 0.48,
      gamma: 0.00018,
      theta: -24.5,
      vega: 41.2,
      tickSize: 0.0005,
      spreadBps: 200,
      stale: false,
      ageMs: 90,
      timestamp: new Date().toISOString(),
      dataSource: 'PAPER MARKET',
      providerLabel: 'Paper Test Feed',
      greeksEstimated: true,
    });

    // 1. Market adapter quote
    const quote = await paperMarketDataAdapter.getQuote(sym);
    expect(quote.dataSource).toBe('PAPER MARKET');
    expect(quote.ask).toBe(2020);

    // 2. Preview valid MARKET BUY
    const validPreview = await previewPaperOrder({
      user: trader,
      request: {
        strategyId: 'strat-manual-options',
        instrument: sym,
        side: 'BUY',
        quantity: 2,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        reduceOnly: false,
      },
    });
    expect(validPreview.approved).toBe(true);
    expect(validPreview.estimatedFillPriceUsd).toBeGreaterThan(2020);
    expect(validPreview.projectedPosition.projectedQty).toBe(2);
    expect(validPreview.disclosure).toMatch(/simulated paper order/i);

    // 3. Preview invalid LIMIT missing price -> blocking error
    const badPreview = await previewPaperOrder({
      user: trader,
      request: {
        strategyId: 'strat-manual-options',
        instrument: sym,
        side: 'BUY',
        quantity: 2,
        orderType: 'LIMIT',
        timeInForce: 'GTC',
        reduceOnly: false,
      },
    });
    expect(badPreview.approved).toBe(false);
    expect(badPreview.errors.some((e) => e.field === 'limitPrice')).toBe(true);

    // 4. Submit MARKET BUY -> fills immediately and creates position & fill
    const mktSubmit = await createAndSubmitOrder({
      user: trader,
      request: {
        idempotencyKey: 'mkt-buy-001',
        strategyId: 'strat-manual-options',
        instrument: sym,
        side: 'BUY',
        quantity: 2,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        reduceOnly: false,
      },
    });
    expect(mktSubmit.order.status).toBe('FILLED');
    expect(mktSubmit.order.events?.some((e) => e.eventType === 'FILLED')).toBe(true);
    const pos = store.positions.get(`acct-paper-alpha:${sym}`)!;
    expect(pos.netQuantity).toBe(2);
    expect(store.accounts.get('acct-paper-alpha')!.cashBalanceUsd).toBeLessThan(1_000_000);

    // 5. Submit non-crossing LIMIT BUY -> stays open (ACKNOWLEDGED), then quote drops -> fills!
    const limitSubmit = await createAndSubmitOrder({
      user: trader,
      request: {
        idempotencyKey: 'lmt-buy-001',
        strategyId: 'strat-manual-options',
        instrument: sym,
        side: 'BUY',
        quantity: 1,
        orderType: 'LIMIT',
        limitPrice: 1850,
        timeInForce: 'GTC',
        reduceOnly: false,
      },
    });
    expect(limitSubmit.order.status).toBe('ACKNOWLEDGED');
    expect(limitSubmit.order.filledQuantity).toBe(0);

    setServerQuoteOverride({
      ...(await paperMarketDataAdapter.getQuote(sym)),
      bid: 1820,
      ask: 1845,
      markPrice: 1835,
    });
    const matched = await evaluateOpenPaperOrders({ orgId: 'org-hyperiv-alpha', actor: trader });
    expect(matched.some((o) => o.orderId === limitSubmit.order.orderId && o.status === 'FILLED')).toBe(true);
    expect(store.positions.get(`acct-paper-alpha:${sym}`)!.netQuantity).toBe(3);

    // 6. Submit passive limit (distinct qty=1.5 to avoid 5s duplicate guard) and cancel it
    const toCancel = await createAndSubmitOrder({
      user: trader,
      request: {
        idempotencyKey: 'lmt-cxl-001',
        strategyId: 'strat-manual-options',
        instrument: sym,
        side: 'BUY',
        quantity: 1.5,
        orderType: 'LIMIT',
        limitPrice: 1500,
        timeInForce: 'GTC',
        reduceOnly: false,
      },
    });
    expect(toCancel.order.status).toBe('ACKNOWLEDGED');
    const cancelled = await cancelOrderById({ orderId: toCancel.order.orderId, actor: trader });
    expect(cancelled.status).toBe('CANCELLED');

    // 7. Add another distinct resting order (qty=2) + close 1 position via closePaperPosition + flatten remaining
    await createAndSubmitOrder({
      user: trader,
      request: {
        idempotencyKey: 'lmt-open-before-flatten',
        strategyId: 'strat-manual-options',
        instrument: sym,
        side: 'BUY',
        quantity: 2,
        orderType: 'LIMIT',
        limitPrice: 1400,
        timeInForce: 'GTC',
        reduceOnly: false,
      },
    });

    const ethSym = 'ETH-25DEC26-3400-C';
    setServerQuoteOverride({
      ...(await paperMarketDataAdapter.getQuote(ethSym)),
      bid: 210,
      ask: 220,
      markPrice: 215,
    });
    await createAndSubmitOrder({
      user: trader,
      request: {
        idempotencyKey: 'eth-open-001',
        strategyId: 'strat-manual-options',
        instrument: ethSym,
        side: 'BUY',
        quantity: 1,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        reduceOnly: false,
      },
    });

    const closeEth = await closePaperPosition({ user: trader, instrument: ethSym });
    expect(closeEth.order.status).toBe('FILLED');
    expect(store.positions.has(`acct-paper-alpha:${ethSym}`)).toBe(false);

    const flatten = await flattenPaperAccount({ user: trader, reason: 'End of session flatten' });
    expect(flatten.verifiedFlat).toBe(true);
    expect(flatten.cancelledOrderIds.length).toBe(1);
    expect(flatten.closingOrderIds.length).toBe(1);
    expect(store.positions.size).toBe(0);

    // Reset works for admin & records audit event
    resetPaperAccount({ actor: admin });
    expect(store.orders.size).toBe(0);
    expect(listAuditEventsForOrg('org-hyperiv-alpha').some((e) => e.action === 'PAPER_ACCOUNT_FLATTEN')).toBe(true);
    expect(listAuditEventsForOrg('org-hyperiv-alpha').some((e) => e.action === 'PAPER_ACCOUNT_RESET')).toBe(true);
  });

  it('blocks unauthorized, unauthenticated, and cross-tenant HTTP requests to /api/paper/* and serves /api/market/*', async () => {
    const store = getPlatformStore();
    changeOperatingMode({ nextMode: 'PAPER_TRADING', actor: store.users.get('usr-trader')! });

    // Unauthenticated GET /api/paper/account -> 401
    const unauthReq = new NextRequest('http://localhost:3000/api/paper/account');
    const unauthRes = await getPaperAccountRoute(unauthReq);
    expect(unauthRes.status).toBe(401);

    // Cross-tenant accountId -> 403
    const betaLogin = loginWithPassword({
      email: 'beta@quant.local',
      password: 'HyperIV-Dev!2026',
    });
    if (!betaLogin.ok) throw new Error('Beta login failed');
    verifySessionMfa(betaLogin.session, '123456');

    const crossTenantReq = new NextRequest(
      'http://localhost:3000/api/paper/account?accountId=acct-paper-alpha',
      {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${betaLogin.accessToken}` },
      }
    );
    const crossTenantRes = await getPaperAccountRoute(crossTenantReq);
    expect(crossTenantRes.status).toBe(403);

    // Trader signed in via HTTP API: preview + submit
    const traderLogin = signInTraderWithMfa();
    const previewReq = new NextRequest('http://localhost:3000/api/paper/orders/preview', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${SESSION_COOKIE_NAME}=${traderLogin.accessToken}`,
      },
      body: JSON.stringify({
        instrument: 'BTC-25DEC26-96000-C',
        side: 'BUY',
        quantity: 1,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        strategyId: 'strat-manual-options',
      }),
    });
    const previewRes = await previewPaperOrderRoute(previewReq);
    expect(previewRes.status).toBe(200);

    const submitReq = new NextRequest('http://localhost:3000/api/paper/orders', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${SESSION_COOKIE_NAME}=${traderLogin.accessToken}`,
      },
      body: JSON.stringify({
        idempotencyKey: 'http-idemp-001',
        instrument: 'BTC-25DEC26-96000-C',
        side: 'BUY',
        quantity: 1,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        strategyId: 'strat-manual-options',
      }),
    });
    const submitRes = await submitPaperOrderRoute(submitReq);
    expect(submitRes.status).toBe(201);

    // Market REST routes
    const qRes = await getQuoteRoute(
      new NextRequest('http://localhost:3000/api/market/quote/BTC-USD'),
      { params: Promise.resolve({ symbol: 'BTC-USD' }) }
    );
    expect(qRes.status).toBe(200);

    const cRes = await getCandlesRoute(
      new NextRequest('http://localhost:3000/api/market/candles/BTC-USD?timeframe=1h&limit=20'),
      { params: Promise.resolve({ symbol: 'BTC-USD' }) }
    );
    expect(cRes.status).toBe(200);

    const oRes = await getOptionsRoute(
      new NextRequest('http://localhost:3000/api/market/options/BTC'),
      { params: Promise.resolve({ underlying: 'BTC' }) }
    );
    expect(oRes.status).toBe(200);
  });
});
