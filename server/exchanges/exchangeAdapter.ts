import crypto from 'node:crypto';
import { DERIBIT_REST_BASE } from '@/lib/providers/deribitProvider';
import { getPlatformStore } from '@/server/db/platformStore';
import { secretStore } from '@/server/security/secretStore';
import type {
  AccountRecord,
  OrderRecord,
  PositionRecord,
} from '@/server/types/domain';

export type InstrumentQuery = {
  underlying?: 'BTC' | 'ETH';
  kind?: 'option';
};

export type Instrument = {
  instrumentName: string;
  underlying: 'BTC' | 'ETH';
  strike: number;
  optionType: 'call' | 'put';
  expirationTimestamp: number;
  tickSize: number;
  isActive: boolean;
};

export type SubscriptionRequest = {
  instruments: string[];
};

export type MarketEvent = {
  instrumentName: string;
  bid?: number;
  ask?: number;
  markUsd?: number;
  timestamp: string;
  source: string;
};

export type AccountSnapshot = {
  account: AccountRecord;
  positions: PositionRecord[];
  openOrders: OrderRecord[];
  source: 'deribit-public-readonly' | 'paper-engine' | 'deribit-live' | 'test-fault';
  capturedAt: string;
};

export type OrderRequest = {
  orderId: string;
  idempotencyKey: string;
  orgId: string;
  accountId: string;
  instrument: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  orderType: 'LIMIT' | 'MARKET' | 'STOP';
  limitPrice?: number;
  stopPrice?: number;
  timeInForce: 'GTC' | 'IOC' | 'FOK';
  correlationId: string;
  marketContext?: {
    bid?: number;
    ask?: number;
    markUsd?: number;
    spotPrice?: number;
  };
};

export type OrderAcknowledgement = {
  accepted: boolean;
  exchangeOrderId?: string;
  status:
    | 'ACKNOWLEDGED'
    | 'PARTIALLY_FILLED'
    | 'FILLED'
    | 'REJECTED'
    | 'EXPIRED'
    | 'RECONCILIATION_REQUIRED';
  filledQuantity: number;
  avgFillPriceUsd?: number;
  feeUsd?: number;
  slippageUsd?: number;
  providerRequestId: string;
  reason?: string;
  rejectionCode?: string;
  timestamp: string;
};

export type CancelAcknowledgement = {
  cancelled: boolean;
  status: 'CANCELLED' | 'REJECTED' | 'RECONCILIATION_REQUIRED';
  providerRequestId: string;
  reason?: string;
  timestamp: string;
};

export interface ExchangeAdapter {
  getInstruments(params: InstrumentQuery): Promise<Instrument[]>;
  subscribeMarketData(params: SubscriptionRequest): AsyncIterable<MarketEvent>;
  getAccountSnapshot(): Promise<AccountSnapshot>;
  submitOrder(order: OrderRequest): Promise<OrderAcknowledgement>;
  cancelOrder(orderId: string): Promise<CancelAcknowledgement>;
  getOpenOrders(): Promise<OrderRecord[]>;
  getPositions(): Promise<PositionRecord[]>;
}

/**
 * Deterministic paper slippage, crossing, and fill model:
 * - Taker fill rules:
 *     buy fill price  = askUsd + slippagePerUnit
 *     sell fill price = max(0.01, bidUsd - slippagePerUnit)
 * - Slippage = refMid * 5 bps * (1 + min(qty / 50, 0.5))
 * - Maker / taker fees = 3 bps (passive resting limit) / 5 bps (market, crossing limit, or triggered stop)
 */
export function evaluatePaperExecutionRule(params: {
  side: 'BUY' | 'SELL';
  quantity: number;
  orderType: 'MARKET' | 'LIMIT' | 'STOP';
  limitPrice?: number;
  stopPrice?: number;
  timeInForce: 'GTC' | 'IOC' | 'FOK';
  bidUsd: number;
  askUsd: number;
  markUsd: number;
  spotPrice: number;
  isTriggeredRestingOrder?: boolean;
}): {
  executableNow: boolean;
  expiredImmediately: boolean;
  rejectedReason?: string;
  rejectedCode?: string;
  fillPriceUsd: number;
  filledQuantity: number;
  slippagePerUnitUsd: number;
  totalSlippageUsd: number;
  feeUsd: number;
  isPartial: boolean;
} {
  const toUsd = (raw?: number) =>
    raw === undefined ? undefined : raw < 5 ? raw * params.spotPrice : raw;

  const limitUsd = toUsd(params.limitPrice);
  const stopUsd = toUsd(params.stopPrice);

  const refMid = Math.max(0.01, (params.bidUsd + params.askUsd) / 2 || params.markUsd);
  const sizeImpactFactor = 1 + Math.min(params.quantity / 50, 0.5);
  const slippagePerUnitUsd = Number((refMid * 0.0005 * sizeImpactFactor).toFixed(4));

  if (params.timeInForce === 'FOK' && params.quantity > 25) {
    return {
      executableNow: false,
      expiredImmediately: false,
      rejectedCode: 'FOK_UNFILLABLE',
      rejectedReason: 'FOK order quantity exceeds simulated top-of-book liquidity cap (25).',
      fillPriceUsd: 0,
      filledQuantity: 0,
      slippagePerUnitUsd,
      totalSlippageUsd: 0,
      feeUsd: 0,
      isPartial: false,
    };
  }

  let executableNow = false;
  if (params.orderType === 'MARKET') {
    executableNow = true;
  } else if (params.orderType === 'LIMIT') {
    const px = limitUsd ?? params.markUsd;
    executableNow = params.side === 'BUY' ? px >= params.askUsd : px <= params.bidUsd;
    if (!executableNow && (params.timeInForce === 'IOC' || params.timeInForce === 'FOK')) {
      return {
        executableNow: false,
        expiredImmediately: true,
        rejectedCode: 'LIMIT_NOT_MARKETABLE',
        rejectedReason: `Non-marketable ${params.timeInForce} limit order did not cross top of book.`,
        fillPriceUsd: 0,
        filledQuantity: 0,
        slippagePerUnitUsd: 0,
        totalSlippageUsd: 0,
        feeUsd: 0,
        isPartial: false,
      };
    }
  } else if (params.orderType === 'STOP') {
    const trigger = stopUsd ?? params.markUsd;
    executableNow =
      params.side === 'BUY'
        ? params.askUsd >= trigger || params.markUsd >= trigger
        : params.bidUsd <= trigger || params.markUsd <= trigger;
  }

  if (!executableNow) {
    return {
      executableNow: false,
      expiredImmediately: false,
      fillPriceUsd: limitUsd ?? stopUsd ?? params.markUsd,
      filledQuantity: 0,
      slippagePerUnitUsd: 0,
      totalSlippageUsd: 0,
      feeUsd: 0,
      isPartial: false,
    };
  }

  const isPartial =
    !params.isTriggeredRestingOrder &&
    params.orderType === 'LIMIT' &&
    params.timeInForce === 'GTC' &&
    params.quantity > 5;

  const filledQuantity = isPartial
    ? Number((params.quantity * 0.6).toFixed(4))
    : params.quantity;

  let fillPriceUsd: number;
  let actualSlippagePerUnit = slippagePerUnitUsd;
  let feeBps = 0.0005; // 5 bps taker default

  if (params.isTriggeredRestingOrder && params.orderType === 'LIMIT' && limitUsd !== undefined) {
    fillPriceUsd = Number(limitUsd.toFixed(2));
    actualSlippagePerUnit = 0;
    feeBps = 0.0003; // 3 bps maker fill
  } else {
    fillPriceUsd = Number(
      (params.side === 'BUY'
        ? params.askUsd + slippagePerUnitUsd
        : Math.max(0.01, params.bidUsd - slippagePerUnitUsd)
      ).toFixed(2)
    );
  }

  const totalSlippageUsd = Number((actualSlippagePerUnit * filledQuantity).toFixed(2));
  const rawFee = fillPriceUsd * filledQuantity * feeBps;
  const feeUsd = filledQuantity > 0 ? Number(Math.max(0.01, rawFee).toFixed(2)) : 0;

  return {
    executableNow: true,
    expiredImmediately: false,
    fillPriceUsd,
    filledQuantity,
    slippagePerUnitUsd: actualSlippagePerUnit,
    totalSlippageUsd,
    feeUsd,
    isPartial,
  };
}

/**
 * Phase 1 Read-Only Public Adapter.
 * Implements public market-data inspection only; blocks all private account/order methods.
 */
export class DeribitPublicReadOnlyAdapter implements ExchangeAdapter {
  async getInstruments(params: InstrumentQuery): Promise<Instrument[]> {
    const currency = params.underlying ?? 'BTC';
    const res = await fetch(
      `${DERIBIT_REST_BASE}/get_instruments?currency=${currency}&kind=option&expired=false`
    );
    if (!res.ok) {
      throw new Error(`Deribit get_instruments HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      result?: Array<{
        instrument_name: string;
        base_currency: 'BTC' | 'ETH';
        strike: number;
        option_type: 'call' | 'put';
        expiration_timestamp: number;
        tick_size: number;
        is_active: boolean;
      }>;
    };
    return (json.result ?? []).map((i) => ({
      instrumentName: i.instrument_name,
      underlying: i.base_currency,
      strike: i.strike,
      optionType: i.option_type,
      expirationTimestamp: i.expiration_timestamp,
      tickSize: i.tick_size ?? 0.0005,
      isActive: i.is_active,
    }));
  }

  async *subscribeMarketData(): AsyncIterable<MarketEvent> {
    yield* [];
  }

  async getAccountSnapshot(): Promise<AccountSnapshot> {
    throw new Error('READ_ONLY_ADAPTER: Private account snapshot is disabled in READ_ONLY mode');
  }

  async submitOrder(): Promise<OrderAcknowledgement> {
    throw new Error('READ_ONLY_ADAPTER: Order submission is forbidden in READ_ONLY mode');
  }

  async cancelOrder(): Promise<CancelAcknowledgement> {
    throw new Error('READ_ONLY_ADAPTER: Order cancellation is forbidden in READ_ONLY mode');
  }

  async getOpenOrders(): Promise<OrderRecord[]> {
    return [];
  }

  async getPositions(): Promise<PositionRecord[]> {
    return [];
  }
}

/**
 * Deterministic Paper Trading Execution Adapter.
 * Executes simulated fills using real or paper market prices and explicit simulation rules.
 */
export class PaperTradingExchangeAdapter implements ExchangeAdapter {
  constructor(private readonly orgId: string, private readonly accountId: string) {}

  async getInstruments(params: InstrumentQuery): Promise<Instrument[]> {
    return new DeribitPublicReadOnlyAdapter().getInstruments(params);
  }

  async *subscribeMarketData(): AsyncIterable<MarketEvent> {
    yield* [];
  }

  async getAccountSnapshot(): Promise<AccountSnapshot> {
    const store = getPlatformStore();
    const account = store.accounts.get(this.accountId);
    if (!account || account.orgId !== this.orgId) {
      throw new Error('Paper account not found for organization');
    }
    const positions = Array.from(store.positions.values()).filter(
      (p) => p.accountId === this.accountId && p.orgId === this.orgId
    );
    const openOrders = Array.from(store.orders.values()).filter(
      (o) =>
        o.accountId === this.accountId &&
        o.orgId === this.orgId &&
        (o.status === 'ACKNOWLEDGED' || o.status === 'PARTIALLY_FILLED')
    );

    return {
      account: { ...account },
      positions,
      openOrders,
      source: 'paper-engine',
      capturedAt: new Date().toISOString(),
    };
  }

  async submitOrder(order: OrderRequest): Promise<OrderAcknowledgement> {
    const now = new Date().toISOString();
    const providerRequestId = `paper-req-${crypto.randomUUID().slice(0, 10)}`;
    const spot = order.marketContext?.spotPrice ?? 53_000;
    const refMarkUsd = order.marketContext?.markUsd ?? 1_850;
    const bidUsd =
      order.marketContext?.bid !== undefined
        ? order.marketContext.bid < 5
          ? order.marketContext.bid * spot
          : order.marketContext.bid
        : refMarkUsd * 0.992;
    const askUsd =
      order.marketContext?.ask !== undefined
        ? order.marketContext.ask < 5
          ? order.marketContext.ask * spot
          : order.marketContext.ask
        : refMarkUsd * 1.008;

    const evalRes = evaluatePaperExecutionRule({
      side: order.side,
      quantity: order.quantity,
      orderType: order.orderType,
      limitPrice: order.limitPrice,
      stopPrice: order.stopPrice,
      timeInForce: order.timeInForce,
      bidUsd,
      askUsd,
      markUsd: refMarkUsd,
      spotPrice: spot,
    });

    if (evalRes.rejectedReason && !evalRes.expiredImmediately) {
      return {
        accepted: false,
        status: 'REJECTED',
        filledQuantity: 0,
        providerRequestId,
        rejectionCode: evalRes.rejectedCode,
        reason: evalRes.rejectedReason,
        timestamp: now,
      };
    }

    if (evalRes.expiredImmediately) {
      return {
        accepted: false,
        status: 'EXPIRED',
        filledQuantity: 0,
        providerRequestId,
        rejectionCode: evalRes.rejectedCode,
        reason: evalRes.rejectedReason,
        timestamp: now,
      };
    }

    if (!evalRes.executableNow) {
      return {
        accepted: true,
        exchangeOrderId: `PAPER-EX-${crypto.randomUUID().slice(0, 8)}`,
        status: 'ACKNOWLEDGED',
        filledQuantity: 0,
        providerRequestId,
        timestamp: now,
      };
    }

    return {
      accepted: true,
      exchangeOrderId: `PAPER-EX-${crypto.randomUUID().slice(0, 8)}`,
      status: evalRes.isPartial ? 'PARTIALLY_FILLED' : 'FILLED',
      filledQuantity: evalRes.filledQuantity,
      avgFillPriceUsd: evalRes.fillPriceUsd,
      feeUsd: evalRes.feeUsd,
      slippageUsd: evalRes.totalSlippageUsd,
      providerRequestId,
      timestamp: now,
    };
  }

  async cancelOrder(orderId: string): Promise<CancelAcknowledgement> {
    const store = getPlatformStore();
    const order = store.orders.get(orderId);
    const reqId = `paper-cxl-${crypto.randomUUID().slice(0, 8)}`;
    if (!order || order.orgId !== this.orgId) {
      return {
        cancelled: false,
        status: 'REJECTED',
        providerRequestId: reqId,
        reason: 'Order not found in organization',
        timestamp: new Date().toISOString(),
      };
    }
    return {
      cancelled: true,
      status: 'CANCELLED',
      providerRequestId: reqId,
      timestamp: new Date().toISOString(),
    };
  }

  async getOpenOrders(): Promise<OrderRecord[]> {
    return (await this.getAccountSnapshot()).openOrders;
  }

  async getPositions(): Promise<PositionRecord[]> {
    return (await this.getAccountSnapshot()).positions;
  }
}

/**
 * Phase 3 Controlled Live Adapter (Deribit single-venue, BTC/ETH options only).
 * Disabled in paper-only deployments unless FEATURE_CONTROLLED_LIVE_TRADING=true and KMS keys exist.
 */
export class ControlledLiveDeribitAdapter implements ExchangeAdapter {
  constructor(private readonly orgId: string) {}

  async getInstruments(params: InstrumentQuery): Promise<Instrument[]> {
    return new DeribitPublicReadOnlyAdapter().getInstruments(params);
  }

  async *subscribeMarketData(): AsyncIterable<MarketEvent> {
    yield* [];
  }

  async getAccountSnapshot(): Promise<AccountSnapshot> {
    const creds = await secretStore.getExchangeCredentials(this.orgId, 'deribit');
    if (!creds) {
      throw new Error('LIVE_CREDENTIALS_UNAVAILABLE: Server KMS has no active Deribit key for organization');
    }
    throw new Error('CONTROLLED_LIVE_RPC_STUB: Configure Deribit private WS/REST endpoint with KMS key');
  }

  async submitOrder(order: OrderRequest): Promise<OrderAcknowledgement> {
    const now = new Date().toISOString();
    const reqId = `live-req-${crypto.randomUUID().slice(0, 10)}`;
    const store = getPlatformStore();
    if (!store.featureFlags.controlledLiveTradingEnabled) {
      return {
        accepted: false,
        status: 'REJECTED',
        filledQuantity: 0,
        providerRequestId: reqId,
        reason: 'FEATURE_CONTROLLED_LIVE_TRADING is disabled on server',
        timestamp: now,
      };
    }

    const creds = await secretStore.getExchangeCredentials(this.orgId, 'deribit');
    if (!creds) {
      return {
        accepted: false,
        status: 'REJECTED',
        filledQuantity: 0,
        providerRequestId: reqId,
        reason: 'No active KMS-backed Deribit credentials configured on server',
        timestamp: now,
      };
    }

    if (!order.instrument.startsWith('BTC-') && !order.instrument.startsWith('ETH-')) {
      return {
        accepted: false,
        status: 'REJECTED',
        filledQuantity: 0,
        providerRequestId: reqId,
        reason: 'Controlled live phase allows BTC/ETH options only',
        timestamp: now,
      };
    }

    return {
      accepted: false,
      status: 'RECONCILIATION_REQUIRED',
      filledQuantity: 0,
      providerRequestId: reqId,
      reason: 'Controlled live venue transport offline / acknowledgement timeout — manual reconciliation required',
      timestamp: now,
    };
  }

  async cancelOrder(): Promise<CancelAcknowledgement> {
    return {
      cancelled: false,
      status: 'RECONCILIATION_REQUIRED',
      providerRequestId: `live-cxl-${crypto.randomUUID().slice(0, 8)}`,
      reason: 'Controlled live venue transport offline — verify open orders on venue',
      timestamp: new Date().toISOString(),
    };
  }

  async getOpenOrders(): Promise<OrderRecord[]> {
    return [];
  }

  async getPositions(): Promise<PositionRecord[]> {
    return [];
  }
}

/**
 * Deterministic test adapter for timeout, partial fill, cancel failure, and mismatch tests.
 */
export class TestFaultExchangeAdapter implements ExchangeAdapter {
  constructor(
    private readonly behavior: {
      submitTimeout?: boolean;
      partialFillRatio?: number;
      cancelFails?: boolean;
      overrideCashBalanceUsd?: number;
    } = {}
  ) {}

  async getInstruments(): Promise<Instrument[]> {
    return [];
  }
  async *subscribeMarketData(): AsyncIterable<MarketEvent> {
    yield* [];
  }

  async getAccountSnapshot(): Promise<AccountSnapshot> {
    const store = getPlatformStore();
    const firstAcct = Array.from(store.accounts.values())[0]!;
    return {
      account: {
        ...firstAcct,
        cashBalanceUsd:
          this.behavior.overrideCashBalanceUsd ?? firstAcct.cashBalanceUsd,
      },
      positions: Array.from(store.positions.values()),
      openOrders: [],
      source: 'test-fault',
      capturedAt: new Date().toISOString(),
    };
  }

  async submitOrder(order: OrderRequest): Promise<OrderAcknowledgement> {
    const now = new Date().toISOString();
    const reqId = `test-req-${crypto.randomUUID().slice(0, 8)}`;
    if (this.behavior.submitTimeout) {
      return {
        accepted: false,
        status: 'RECONCILIATION_REQUIRED',
        filledQuantity: 0,
        providerRequestId: reqId,
        reason: 'Simulated exchange acknowledgement timeout',
        timestamp: now,
      };
    }
    const ratio = this.behavior.partialFillRatio ?? 1;
    const filledQuantity = Number((order.quantity * ratio).toFixed(6));
    return {
      accepted: true,
      exchangeOrderId: `TEST-EX-${crypto.randomUUID().slice(0, 6)}`,
      status: ratio < 1 ? 'PARTIALLY_FILLED' : 'FILLED',
      filledQuantity,
      avgFillPriceUsd: 2000,
      feeUsd: 1.5,
      providerRequestId: reqId,
      timestamp: now,
    };
  }

  async cancelOrder(): Promise<CancelAcknowledgement> {
    const reqId = `test-cxl-${crypto.randomUUID().slice(0, 8)}`;
    if (this.behavior.cancelFails) {
      return {
        cancelled: false,
        status: 'RECONCILIATION_REQUIRED',
        providerRequestId: reqId,
        reason: 'Simulated exchange cancel failure',
        timestamp: new Date().toISOString(),
      };
    }
    return {
      cancelled: true,
      status: 'CANCELLED',
      providerRequestId: reqId,
      timestamp: new Date().toISOString(),
    };
  }

  async getOpenOrders(): Promise<OrderRecord[]> {
    return [];
  }
  async getPositions(): Promise<PositionRecord[]> {
    return [];
  }
}
