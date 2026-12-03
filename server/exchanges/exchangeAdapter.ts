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
  orderType: 'LIMIT' | 'MARKET';
  limitPrice?: number;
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
  status: 'ACKNOWLEDGED' | 'PARTIALLY_FILLED' | 'FILLED' | 'REJECTED' | 'RECONCILIATION_REQUIRED';
  filledQuantity: number;
  avgFillPriceUsd?: number;
  feeUsd?: number;
  providerRequestId: string;
  reason?: string;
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
    // Browser/gateway stream handled by DeribitWsClient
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
 * Phase 2 Deterministic Paper Trading Adapter.
 * Executes simulated fills using real market prices and explicit simulation rules.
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
        ? order.marketContext.bid * spot
        : refMarkUsd * 0.992;
    const askUsd =
      order.marketContext?.ask !== undefined
        ? order.marketContext.ask * spot
        : refMarkUsd * 1.008;

    const isMarket = order.orderType === 'MARKET';
    const limitUsd =
      order.limitPrice !== undefined
        ? order.limitPrice < 5
          ? order.limitPrice * spot
          : order.limitPrice
        : refMarkUsd;

    const isMarketable =
      isMarket ||
      (order.side === 'BUY' ? limitUsd >= askUsd : limitUsd <= bidUsd);

    if (!isMarketable) {
      // Non-marketable passive limit rests as ACKNOWLEDGED
      return {
        accepted: true,
        exchangeOrderId: `PAPER-EX-${crypto.randomUUID().slice(0, 8)}`,
        status: 'ACKNOWLEDGED',
        filledQuantity: 0,
        providerRequestId,
        timestamp: now,
      };
    }

    const fillPriceUsd = Number(
      (order.side === 'BUY' ? askUsd : bidUsd).toFixed(2)
    );
    const feeUsd = Number((fillPriceUsd * order.quantity * 0.0005).toFixed(2));

    // IOC/FOK or MARKET fill immediately; large orders (> 5) simulate deterministic 60% partial fill on LIMIT GTC
    const isPartial =
      order.orderType === 'LIMIT' &&
      order.timeInForce === 'GTC' &&
      order.quantity > 5;

    const filledQuantity = isPartial
      ? Number((order.quantity * 0.6).toFixed(4))
      : order.quantity;

    return {
      accepted: true,
      exchangeOrderId: `PAPER-EX-${crypto.randomUUID().slice(0, 8)}`,
      status: isPartial ? 'PARTIALLY_FILLED' : 'FILLED',
      filledQuantity,
      avgFillPriceUsd: fillPriceUsd,
      feeUsd,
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
 * Disabled unless FEATURE_CONTROLLED_LIVE_TRADING=true, org+user allowlisted, and KMS credentials exist.
 * Handles acknowledgement timeouts by returning RECONCILIATION_REQUIRED instead of losing order state.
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
    // Live private REST integration point; returns explicit error if no live key is provisioned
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

    // Never transmit live exchange orders without explicit external venue transport;
    // return RECONCILIATION_REQUIRED if transport is unconfigured or times out.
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
