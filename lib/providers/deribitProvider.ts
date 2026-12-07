import {
  DeribitBookSummaryResponseSchema,
  DeribitGetInstrumentsResponseSchema,
  DeribitIndexPriceSchema,
  DeribitOrderBookSchema,
  DeribitTickerPayloadSchema,
  DeribitTradeItemSchema,
  DeribitWsMessageSchema,
  type DeribitBookSummary,
  type DeribitInstrument,
  type DeribitTickerPayload,
} from '@/lib/providers/schemas';
import type {
  ConnectionState,
  Freshness,
  LiveOptionQuote,
  LiveUnderlyingQuote,
  OrderBookSnapshot,
  PublicTradeRecord,
} from '@/lib/schemas/cockpit';
import { z } from 'zod';

export const DERIBIT_REST_BASE = 'https://www.deribit.com/api/v2/public';
export const DERIBIT_WS_URL = 'wss://www.deribit.com/ws/api/v2';
export const DERIBIT_STALE_AFTER_MS = 10_000;

export function parseExpiryFromInstrument(name: string): string {
  const parts = name.split('-');
  return parts[1] ?? 'UNKNOWN';
}

export function normalizeOptionFromSummary(
  inst: DeribitInstrument,
  summary: DeribitBookSummary | undefined,
  receivedAtIso: string,
  state: ConnectionState
): LiveOptionQuote {
  const nowMs = Date.parse(receivedAtIso);
  const maturityYears = Math.max(
    1 / (365 * 24),
    (inst.expiration_timestamp - nowMs) / (365 * 24 * 3600 * 1000)
  );
  const forwardPrice = summary?.underlying_price ?? undefined;
  const indexPrice = summary?.estimated_delivery_price ?? undefined;
  const logMoneyness =
    forwardPrice && forwardPrice > 0
      ? Number(Math.log(inst.strike / forwardPrice).toFixed(4))
      : undefined;

  const bid = summary?.bid_price ?? undefined;
  const ask = summary?.ask_price ?? undefined;
  const mark = summary?.mark_price ?? undefined;
  const last = summary?.last ?? undefined;
  const markIv =
    summary?.mark_iv !== null && summary?.mark_iv !== undefined
      ? summary.mark_iv / 100
      : undefined;

  const emittedMs = summary?.creation_timestamp ?? nowMs;
  const ageMs = Math.max(0, nowMs - emittedMs);

  const refPrice = forwardPrice ?? indexPrice;
  const bidUsd = bid !== undefined && refPrice ? bid * refPrice : undefined;
  const askUsd = ask !== undefined && refPrice ? ask * refPrice : undefined;
  const markUsd = mark !== undefined && refPrice ? mark * refPrice : undefined;
  const bidAskSpreadBps =
    bid !== undefined && ask !== undefined && mark && mark > 0
      ? Number((((ask - bid) / mark) * 10000).toFixed(1))
      : undefined;

  const freshness: Freshness = {
    source: 'deribit',
    receivedAt: receivedAtIso,
    emittedAt: new Date(emittedMs).toISOString(),
    ageMs,
    staleAfterMs: DERIBIT_STALE_AFTER_MS,
    state,
  };

  return {
    source: 'deribit',
    instrumentName: inst.instrument_name,
    underlying: inst.base_currency,
    optionType: inst.option_type,
    strike: inst.strike,
    expiry: parseExpiryFromInstrument(inst.instrument_name),
    expirationTimestamp: inst.expiration_timestamp,
    maturityYears,
    forwardPrice,
    indexPrice,
    logMoneyness,
    bid,
    ask,
    last,
    mark,
    markUsd,
    bidUsd,
    askUsd,
    impliedVolatility: markIv,
    openInterest: summary?.open_interest ?? undefined,
    volume24h: summary?.volume ?? undefined,
    volumeUsd24h: summary?.volume_usd ?? undefined,
    bidAskSpreadBps,
    timestamp: new Date(emittedMs).toISOString(),
    freshness,
  };
}

export function mergeDeribitTicker(
  existing: LiveOptionQuote,
  ticker: DeribitTickerPayload,
  receivedAtIso: string,
  state: ConnectionState
): LiveOptionQuote {
  const nowMs = Date.parse(receivedAtIso);
  const forwardPrice = ticker.underlying_price ?? existing.forwardPrice;
  const indexPrice = ticker.index_price ?? existing.indexPrice;
  const refPrice = forwardPrice ?? indexPrice;

  const bid = ticker.best_bid_price ?? existing.bid;
  const ask = ticker.best_ask_price ?? existing.ask;
  const mark = ticker.mark_price ?? existing.mark;
  const last = ticker.last_price ?? existing.last;

  const iv =
    ticker.mark_iv !== null && ticker.mark_iv !== undefined
      ? ticker.mark_iv / 100
      : existing.impliedVolatility;

  const ageMs = Math.max(0, nowMs - ticker.timestamp);

  return {
    ...existing,
    forwardPrice,
    indexPrice,
    logMoneyness:
      forwardPrice && forwardPrice > 0
        ? Number(Math.log(existing.strike / forwardPrice).toFixed(4))
        : existing.logMoneyness,
    bid,
    ask,
    last,
    mark,
    bidUsd: bid !== undefined && refPrice ? bid * refPrice : existing.bidUsd,
    askUsd: ask !== undefined && refPrice ? ask * refPrice : existing.askUsd,
    markUsd: mark !== undefined && refPrice ? mark * refPrice : existing.markUsd,
    impliedVolatility: iv,
    bidIv:
      ticker.bid_iv !== null && ticker.bid_iv !== undefined
        ? ticker.bid_iv / 100
        : existing.bidIv,
    askIv:
      ticker.ask_iv !== null && ticker.ask_iv !== undefined
        ? ticker.ask_iv / 100
        : existing.askIv,
    delta: ticker.greeks?.delta ?? existing.delta,
    gamma: ticker.greeks?.gamma ?? existing.gamma,
    theta: ticker.greeks?.theta ?? existing.theta,
    vega: ticker.greeks?.vega ?? existing.vega,
    rho: ticker.greeks?.rho ?? existing.rho,
    openInterest: ticker.open_interest ?? existing.openInterest,
    volume24h: ticker.stats?.volume ?? existing.volume24h,
    volumeUsd24h: ticker.stats?.volume_usd ?? existing.volumeUsd24h,
    bidAskSpreadBps:
      bid !== undefined && ask !== undefined && mark && mark > 0
        ? Number((((ask - bid) / mark) * 10000).toFixed(1))
        : existing.bidAskSpreadBps,
    timestamp: new Date(ticker.timestamp).toISOString(),
    freshness: {
      source: 'deribit',
      receivedAt: receivedAtIso,
      emittedAt: new Date(ticker.timestamp).toISOString(),
      ageMs,
      staleAfterMs: DERIBIT_STALE_AFTER_MS,
      state,
    },
  };
}

export async function fetchDeribitInitialSnapshot(): Promise<{
  options: LiveOptionQuote[];
  error?: string;
}> {
  const currencies: Array<'BTC' | 'ETH'> = ['BTC', 'ETH'];
  const allOptions: LiveOptionQuote[] = [];
  const receivedAtIso = new Date().toISOString();

  for (const currency of currencies) {
    const [instRes, sumRes] = await Promise.all([
      fetch(`${DERIBIT_REST_BASE}/get_instruments?currency=${currency}&kind=option&expired=false`),
      fetch(`${DERIBIT_REST_BASE}/get_book_summary_by_currency?currency=${currency}&kind=option`),
    ]);

    if (!instRes.ok || !sumRes.ok) {
      throw new Error(
        `Deribit REST error (${currency}): instruments=${instRes.status}, summary=${sumRes.status}`
      );
    }

    const instJson: unknown = await instRes.json();
    const sumJson: unknown = await sumRes.json();

    const parsedInst = DeribitGetInstrumentsResponseSchema.safeParse(instJson);
    const parsedSum = DeribitBookSummaryResponseSchema.safeParse(sumJson);

    if (!parsedInst.success || !parsedSum.success) {
      throw new Error(`Deribit REST schema validation failed for ${currency}`);
    }

    const summaryByName = new Map<string, DeribitBookSummary>();
    for (const s of parsedSum.data.result) {
      summaryByName.set(s.instrument_name, s);
    }

    for (const inst of parsedInst.data.result) {
      if (!inst.is_active) continue;
      allOptions.push(
        normalizeOptionFromSummary(
          inst,
          summaryByName.get(inst.instrument_name),
          receivedAtIso,
          'connected'
        )
      );
    }
  }

  return { options: allOptions };
}

export async function fetchDeribitOrderBookAndTrades(instrumentName: string): Promise<{
  orderBook: OrderBookSnapshot;
  trades: PublicTradeRecord[];
}> {
  const [obRes, trRes] = await Promise.all([
    fetch(
      `${DERIBIT_REST_BASE}/get_order_book?instrument_name=${encodeURIComponent(instrumentName)}&depth=10`
    ),
    fetch(
      `${DERIBIT_REST_BASE}/get_last_trades_by_instrument?instrument_name=${encodeURIComponent(instrumentName)}&count=15`
    ),
  ]);

  if (!obRes.ok) {
    throw new Error(`Deribit order book HTTP ${obRes.status}`);
  }

  const obJson = (await obRes.json()) as { result?: unknown };
  const parsedOb = DeribitOrderBookSchema.safeParse(obJson.result);
  if (!parsedOb.success) {
    throw new Error('Malformed Deribit order book payload');
  }

  const receivedAt = new Date().toISOString();
  const data = parsedOb.data;
  const maxRows = Math.max(data.bids.length, data.asks.length, 6);
  const levels = [];
  for (let i = 0; i < Math.min(maxRows, 10); i++) {
    const b = data.bids[i];
    const a = data.asks[i];
    levels.push({
      level: i + 1,
      bidPrice: b ? b[0] : null,
      bidSize: b ? b[1] : null,
      askPrice: a ? a[0] : null,
      askSize: a ? a[1] : null,
    });
  }

  const bestBid = data.best_bid_price ?? data.bids[0]?.[0] ?? null;
  const bestAsk = data.best_ask_price ?? data.asks[0]?.[0] ?? null;
  const midpoint = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : null;
  const spreadPct =
    bestBid !== null && bestAsk !== null && midpoint && midpoint > 0
      ? ((bestAsk - bestBid) / midpoint) * 100
      : null;

  const orderBook: OrderBookSnapshot = {
    instrumentName: data.instrument_name,
    source: 'deribit',
    levels,
    bestBid,
    bestAsk,
    midpoint,
    spreadPct,
    timestamp: new Date(data.timestamp).toISOString(),
    freshness: {
      source: 'deribit',
      receivedAt,
      emittedAt: new Date(data.timestamp).toISOString(),
      ageMs: Math.max(0, Date.now() - data.timestamp),
      staleAfterMs: DERIBIT_STALE_AFTER_MS,
      state: 'connected',
    },
  };

  const trades: PublicTradeRecord[] = [];
  if (trRes.ok) {
    const trJson = (await trRes.json()) as { result?: { trades?: unknown } };
    const parsedTrades = z.array(DeribitTradeItemSchema).safeParse(trJson.result?.trades ?? []);
    if (parsedTrades.success) {
      for (const t of parsedTrades.data) {
        trades.push({
          id: t.trade_id,
          source: 'deribit',
          instrumentName: t.instrument_name,
          price: t.price,
          amount: t.amount,
          direction: t.direction,
          iv: t.iv !== undefined ? t.iv / 100 : undefined,
          timestamp: new Date(t.timestamp).toISOString(),
        });
      }
    }
  }

  return { orderBook, trades };
}

export type DeribitCallbacks = {
  onStatus: (state: ConnectionState, error?: string | null) => void;
  onHeartbeat?: (receivedAt: string) => void;
  onTicker: (ticker: DeribitTickerPayload, receivedAt: string, receiveLatencyMs: number) => void;
  onIndexPrice: (quote: LiveUnderlyingQuote) => void;
  onOrderBook: (book: OrderBookSnapshot) => void;
  onTrades: (trades: PublicTradeRecord[]) => void;
  onValidationError: (msg: string) => void;
  onReconnect: () => void;
};

export class DeribitWsClient {
  private ws: WebSocket | null = null;
  private closedByUser = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private rpcId = 1;
  private subscribedChannels = new Set<string>();
  private lastTickerTs = new Map<string, number>();

  constructor(private readonly callbacks: DeribitCallbacks) {}

  connect(initialTickerInstruments: string[], selectedInstrument: string | null) {
    this.closedByUser = false;
    this.subscribedChannels.clear();
    this.subscribedChannels.add('deribit_price_index.btc_usd');
    this.subscribedChannels.add('deribit_price_index.eth_usd');
    for (const inst of initialTickerInstruments.slice(0, 24)) {
      this.subscribedChannels.add(`ticker.${inst}.100ms`);
    }
    if (selectedInstrument) {
      this.subscribedChannels.add(`ticker.${selectedInstrument}.100ms`);
      this.subscribedChannels.add(`book.${selectedInstrument}.none.10.100ms`);
      this.subscribedChannels.add(`trades.${selectedInstrument}.100ms`);
    }
    this.openSocket();
  }

  updateSelectedInstrument(prevInstrument: string | null, nextInstrument: string) {
    if (prevInstrument && prevInstrument !== nextInstrument) {
      const toUnsub = [
        `book.${prevInstrument}.none.10.100ms`,
        `trades.${prevInstrument}.100ms`,
      ];
      for (const ch of toUnsub) this.subscribedChannels.delete(ch);
      this.sendRpc('public/unsubscribe', { channels: toUnsub });
    }

    const toSub = [
      `ticker.${nextInstrument}.100ms`,
      `book.${nextInstrument}.none.10.100ms`,
      `trades.${nextInstrument}.100ms`,
    ];
    for (const ch of toSub) this.subscribedChannels.add(ch);
    this.sendRpc('public/subscribe', { channels: toSub });
  }

  disconnect() {
    this.closedByUser = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN && this.subscribedChannels.size > 0) {
          this.sendRpc('public/unsubscribe', {
            channels: Array.from(this.subscribedChannels),
          });
        }
        this.ws.close();
      } catch {
        // Ignore close errors during teardown
      }
      this.ws = null;
    }
    this.callbacks.onStatus('disconnected', null);
  }

  private openSocket() {
    if (this.closedByUser || typeof WebSocket === 'undefined') return;

    try {
      const ws = new WebSocket(DERIBIT_WS_URL);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.callbacks.onStatus('connected', null);
        this.sendRpc('public/set_heartbeat', { interval: 15 });
        if (this.subscribedChannels.size > 0) {
          this.sendRpc('public/subscribe', {
            channels: Array.from(this.subscribedChannels),
          });
        }
      };

      ws.onmessage = (event) => {
        const receivedAt = new Date().toISOString();
        const nowMs = Date.now();
        let rawJson: unknown;
        try {
          rawJson = JSON.parse(String(event.data));
        } catch {
          this.callbacks.onValidationError('Deribit WS emitted non-JSON frame');
          return;
        }

        const parsedMsg = DeribitWsMessageSchema.safeParse(rawJson);
        if (!parsedMsg.success) {
          this.callbacks.onValidationError('Deribit WS JSON-RPC envelope failed validation');
          return;
        }

        const msg = parsedMsg.data;
        if (msg.method === 'heartbeat') {
          this.callbacks.onHeartbeat?.(receivedAt);
          if (msg.params?.type === 'test_request') {
            this.sendRpc('public/test', {});
          }
          return;
        }

        if (msg.error) {
          this.callbacks.onStatus('degraded', `Deribit RPC ${msg.error.code}: ${msg.error.message}`);
          return;
        }

        if (msg.method !== 'subscription' || !msg.params?.channel) return;
        const channel = msg.params.channel;
        const data = msg.params.data;

        if (channel.startsWith('ticker.')) {
          const parsed = DeribitTickerPayloadSchema.safeParse(data);
          if (!parsed.success) {
            this.callbacks.onValidationError(`Invalid Deribit ticker payload on ${channel}`);
            return;
          }
          const prevTs = this.lastTickerTs.get(parsed.data.instrument_name) ?? 0;
          if (parsed.data.timestamp < prevTs) return; // drop out-of-order stale frame
          this.lastTickerTs.set(parsed.data.instrument_name, parsed.data.timestamp);

          const receiveLatencyMs = Math.max(0, nowMs - parsed.data.timestamp);
          this.callbacks.onTicker(parsed.data, receivedAt, receiveLatencyMs);
          return;
        }

        if (channel.startsWith('deribit_price_index.')) {
          const parsed = DeribitIndexPriceSchema.safeParse(data);
          if (!parsed.success) {
            this.callbacks.onValidationError(`Invalid Deribit index payload on ${channel}`);
            return;
          }
          const isBtc = parsed.data.index_name.startsWith('btc');
          const ageMs = Math.max(0, nowMs - parsed.data.timestamp);
          this.callbacks.onIndexPrice({
            source: 'deribit',
            symbol: isBtc ? 'BTC_USD_INDEX' : 'ETH_USD_INDEX',
            underlying: isBtc ? 'BTC' : 'ETH',
            price: parsed.data.price,
            timestamp: new Date(parsed.data.timestamp).toISOString(),
            freshness: {
              source: 'deribit',
              receivedAt,
              emittedAt: new Date(parsed.data.timestamp).toISOString(),
              ageMs,
              staleAfterMs: DERIBIT_STALE_AFTER_MS,
              state: 'connected',
            },
          });
          return;
        }

        if (channel.startsWith('book.')) {
          const parsed = DeribitOrderBookSchema.safeParse(data);
          if (!parsed.success) {
            this.callbacks.onValidationError(`Invalid Deribit book payload on ${channel}`);
            return;
          }
          const ob = parsed.data;
          const levels = [];
          const count = Math.min(Math.max(ob.bids.length, ob.asks.length, 6), 10);
          for (let i = 0; i < count; i++) {
            const b = ob.bids[i];
            const a = ob.asks[i];
            levels.push({
              level: i + 1,
              bidPrice: b ? b[0] : null,
              bidSize: b ? b[1] : null,
              askPrice: a ? a[0] : null,
              askSize: a ? a[1] : null,
            });
          }
          const bestBid = ob.best_bid_price ?? ob.bids[0]?.[0] ?? null;
          const bestAsk = ob.best_ask_price ?? ob.asks[0]?.[0] ?? null;
          const midpoint = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : null;
          const spreadPct =
            bestBid !== null && bestAsk !== null && midpoint && midpoint > 0
              ? ((bestAsk - bestBid) / midpoint) * 100
              : null;

          this.callbacks.onOrderBook({
            instrumentName: ob.instrument_name,
            source: 'deribit',
            levels,
            bestBid,
            bestAsk,
            midpoint,
            spreadPct,
            timestamp: new Date(ob.timestamp).toISOString(),
            freshness: {
              source: 'deribit',
              receivedAt,
              emittedAt: new Date(ob.timestamp).toISOString(),
              ageMs: Math.max(0, nowMs - ob.timestamp),
              staleAfterMs: DERIBIT_STALE_AFTER_MS,
              state: 'connected',
            },
          });
          return;
        }

        if (channel.startsWith('trades.')) {
          const parsed = z.array(DeribitTradeItemSchema).safeParse(data);
          if (!parsed.success) {
            this.callbacks.onValidationError(`Invalid Deribit trades payload on ${channel}`);
            return;
          }
          this.callbacks.onTrades(
            parsed.data.map((t) => ({
              id: t.trade_id,
              source: 'deribit',
              instrumentName: t.instrument_name,
              price: t.price,
              amount: t.amount,
              direction: t.direction,
              iv: t.iv !== undefined ? t.iv / 100 : undefined,
              timestamp: new Date(t.timestamp).toISOString(),
            }))
          );
        }
      };

      ws.onerror = () => {
        this.callbacks.onStatus('error', 'Deribit WebSocket connection error');
      };

      ws.onclose = () => {
        if (this.closedByUser) return;
        this.scheduleReconnect();
      };
    } catch (err) {
      this.callbacks.onStatus('error', err instanceof Error ? err.message : 'Deribit WS init error');
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.closedByUser) return;
    this.reconnectAttempt += 1;
    const delayMs = Math.min(30_000, 1000 * Math.pow(2, Math.min(this.reconnectAttempt - 1, 5)));
    this.callbacks.onReconnect();
    this.callbacks.onStatus('reconnecting', `Reconnecting Deribit WS in ${Math.round(delayMs / 1000)}s`);
    this.reconnectTimer = setTimeout(() => {
      this.openSocket();
    }, delayMs);
  }

  private sendRpc(method: string, params: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        jsonrpc: '2.0',
        id: this.rpcId++,
        method,
        params,
      })
    );
  }
}
