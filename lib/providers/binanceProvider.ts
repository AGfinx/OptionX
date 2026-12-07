import {
  BinanceBookTickerSchema,
  BinanceCombinedStreamSchema,
  BinanceKlinesResponseSchema,
  BinanceTradeSchema,
} from '@/lib/providers/schemas';
import { computeRealizedVolatilityFromCloses } from '@/lib/calculations';
import type {
  ChartInterval,
  ConnectionState,
  LiveUnderlyingQuote,
  PublicTradeRecord,
  UnderlyingBar,
} from '@/lib/schemas/cockpit';

export const BINANCE_REST_BASE = 'https://api.binance.com/api/v3';
export const BINANCE_WS_URL =
  'wss://stream.binance.com:9443/stream?streams=btcusdt@bookTicker/ethusdt@bookTicker/btcusdt@trade/ethusdt@trade';
export const BINANCE_STALE_AFTER_MS = 8_000;

export async function fetchBinanceKlines(
  underlying: 'BTC' | 'ETH',
  interval: ChartInterval = '1h',
  limit = 120
): Promise<UnderlyingBar[]> {
  const symbol = underlying === 'BTC' ? 'BTCUSDT' : 'ETHUSDT';
  const res = await fetch(
    `${BINANCE_REST_BASE}/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`
  );
  if (!res.ok) {
    throw new Error(`Binance klines HTTP ${res.status} for ${symbol}`);
  }
  const json: unknown = await res.json();
  const parsed = BinanceKlinesResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Binance klines schema validation failed for ${symbol}`);
  }

  const bars: UnderlyingBar[] = [];
  const closes: number[] = [];
  const windowSize = 24;

  for (let i = 0; i < parsed.data.length; i++) {
    const row = parsed.data[i]!;
    const openTimeMs = row[0];
    const openPrice = Number(row[1]);
    const highPrice = Number(row[2]);
    const lowPrice = Number(row[3]);
    const closePrice = Number(row[4]);
    const volume = Number(row[5]);
    const closeTimeMs = row[6];
    if (
      !Number.isFinite(openPrice) ||
      !Number.isFinite(highPrice) ||
      !Number.isFinite(lowPrice) ||
      !Number.isFinite(closePrice) ||
      !Number.isFinite(volume) ||
      closePrice <= 0
    ) {
      continue;
    }

    closes.push(closePrice);
    const windowCloses = closes.slice(Math.max(0, closes.length - (windowSize + 1)));
    const rvEst = computeRealizedVolatilityFromCloses(
      windowCloses,
      interval,
      underlying,
      'Binance Spot Klines'
    );

    const d = new Date(openTimeMs);
    const label =
      interval === '4h' || interval === '1d'
        ? `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}h`
        : `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;

    bars.push({
      openTimeMs,
      closeTimeMs,
      openPrice,
      highPrice,
      lowPrice,
      closePrice,
      volume,
      label,
      rollingRv: rvEst.rv,
    });
  }

  return bars;
}

export type BinanceCallbacks = {
  onStatus: (state: ConnectionState, error?: string | null) => void;
  onQuote: (quote: LiveUnderlyingQuote, receiveLatencyMs: number) => void;
  onTrade: (trade: PublicTradeRecord) => void;
  onValidationError: (msg: string) => void;
  onReconnect: () => void;
};

export class BinanceWsClient {
  private ws: WebSocket | null = null;
  private closedByUser = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTradeTs = new Map<string, number>();
  private lastQuoteEmitMs = new Map<string, number>();
  private lastTradeEmitMs = new Map<string, number>();

  private static readonly QUOTE_THROTTLE_MS = 400;
  private static readonly TRADE_THROTTLE_MS = 750;

  constructor(private readonly callbacks: BinanceCallbacks) {}

  connect() {
    this.closedByUser = false;
    this.openSocket();
  }

  disconnect() {
    this.closedByUser = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore teardown errors
      }
      this.ws = null;
    }
    this.callbacks.onStatus('disconnected', null);
  }

  private openSocket() {
    if (this.closedByUser || typeof WebSocket === 'undefined') return;

    try {
      const ws = new WebSocket(BINANCE_WS_URL);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.callbacks.onStatus('connected', null);
      };

      ws.onmessage = (event) => {
        const receivedAt = new Date().toISOString();
        const nowMs = Date.now();
        let rawJson: unknown;
        try {
          rawJson = JSON.parse(String(event.data));
        } catch {
          this.callbacks.onValidationError('Binance WS emitted non-JSON frame');
          return;
        }

        const wrapped = BinanceCombinedStreamSchema.safeParse(rawJson);
        if (!wrapped.success) {
          this.callbacks.onValidationError('Binance WS combined stream envelope invalid');
          return;
        }

        const { stream, data } = wrapped.data;
        if (stream.endsWith('@bookTicker')) {
          const parsed = BinanceBookTickerSchema.safeParse(data);
          if (!parsed.success) {
            this.callbacks.onValidationError(`Invalid Binance bookTicker on ${stream}`);
            return;
          }
          const bid = Number(parsed.data.b);
          const ask = Number(parsed.data.a);
          if (!Number.isFinite(bid) || !Number.isFinite(ask)) return;
          const mid = (bid + ask) / 2;
          const underlying = parsed.data.s.startsWith('BTC') ? 'BTC' : 'ETH';
          const prevEmitMs = this.lastQuoteEmitMs.get(underlying) ?? 0;
          if (nowMs - prevEmitMs < BinanceWsClient.QUOTE_THROTTLE_MS) return;
          this.lastQuoteEmitMs.set(underlying, nowMs);

          this.callbacks.onQuote(
            {
              source: 'binance',
              symbol: parsed.data.s,
              underlying,
              price: mid,
              bid,
              ask,
              timestamp: receivedAt,
              freshness: {
                source: 'binance',
                receivedAt,
                emittedAt: receivedAt,
                ageMs: 0,
                staleAfterMs: BINANCE_STALE_AFTER_MS,
                state: 'connected',
              },
            },
            0
          );
          return;
        }

        if (stream.endsWith('@trade')) {
          const parsed = BinanceTradeSchema.safeParse(data);
          if (!parsed.success) {
            this.callbacks.onValidationError(`Invalid Binance trade on ${stream}`);
            return;
          }
          const t = parsed.data;
          const prevTs = this.lastTradeTs.get(t.s) ?? 0;
          if (t.T < prevTs) return;
          this.lastTradeTs.set(t.s, t.T);

          const price = Number(t.p);
          const amount = Number(t.q);
          if (!Number.isFinite(price) || !Number.isFinite(amount)) return;

          const ageMs = Math.max(0, nowMs - t.T);
          const underlying = t.s.startsWith('BTC') ? 'BTC' : 'ETH';
          const emittedIso = new Date(t.T).toISOString();

          const prevQuoteMs = this.lastQuoteEmitMs.get(underlying) ?? 0;
          if (nowMs - prevQuoteMs >= BinanceWsClient.QUOTE_THROTTLE_MS) {
            this.lastQuoteEmitMs.set(underlying, nowMs);
            this.callbacks.onQuote(
              {
                source: 'binance',
                symbol: t.s,
                underlying,
                price,
                timestamp: emittedIso,
                freshness: {
                  source: 'binance',
                  receivedAt,
                  emittedAt: emittedIso,
                  ageMs,
                  staleAfterMs: BINANCE_STALE_AFTER_MS,
                  state: 'connected',
                },
              },
              ageMs
            );
          }

          const prevTradeEmitMs = this.lastTradeEmitMs.get(underlying) ?? 0;
          if (nowMs - prevTradeEmitMs >= BinanceWsClient.TRADE_THROTTLE_MS) {
            this.lastTradeEmitMs.set(underlying, nowMs);
            this.callbacks.onTrade({
              id: `BN-${t.t}`,
              source: 'binance',
              instrumentName: t.s,
              price,
              amount,
              direction: t.m ? 'sell' : 'buy',
              timestamp: emittedIso,
            });
          }
        }
      };

      ws.onerror = () => {
        this.callbacks.onStatus('error', 'Binance WebSocket error');
      };

      ws.onclose = () => {
        if (this.closedByUser) return;
        this.reconnectAttempt += 1;
        const delayMs = Math.min(30_000, 1000 * Math.pow(2, Math.min(this.reconnectAttempt - 1, 5)));
        this.callbacks.onReconnect();
        this.callbacks.onStatus('reconnecting', `Reconnecting Binance WS in ${Math.round(delayMs / 1000)}s`);
        this.reconnectTimer = setTimeout(() => this.openSocket(), delayMs);
      };
    } catch (err) {
      this.callbacks.onStatus('error', err instanceof Error ? err.message : 'Binance WS init error');
    }
  }
}
