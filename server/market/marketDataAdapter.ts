import { computeBsmOption } from '@/lib/calculations';
import { BINANCE_REST_BASE } from '@/lib/providers/binanceProvider';
import { DERIBIT_REST_BASE } from '@/lib/providers/deribitProvider';

export type MarketSourceTag = 'LIVE DATA' | 'PAPER MARKET' | 'DEMO DATA';

export type Quote = {
  symbol: string;
  underlying: 'BTC' | 'ETH';
  instrumentType: 'option' | 'spot';
  bid: number | null;
  ask: number | null;
  last: number | null;
  markPrice: number | null;
  spotPrice: number | null;
  bidCoin?: number | null;
  askCoin?: number | null;
  markCoin?: number | null;
  impliedVolatility: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  tickSize: number;
  volume24h?: number;
  openInterest?: number;
  spreadBps: number | null;
  stale: boolean;
  ageMs: number;
  timestamp: string;
  dataSource: MarketSourceTag;
  providerLabel: string;
  greeksEstimated?: boolean;
};

export type Candle = {
  timeMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  dataSource: MarketSourceTag;
};

export type OptionContract = Quote & {
  strike: number;
  expiry: string;
  expirationTimestamp: number;
  optionType: 'call' | 'put';
  maturityYears: number;
  greeksEstimated: boolean;
};

export type Unsubscribe = () => void;

export interface MarketDataAdapter {
  getQuote(symbol: string): Promise<Quote>;
  getCandles(symbol: string, timeframe: string, limit: number): Promise<Candle[]>;
  getOptionChain(underlying: string): Promise<OptionContract[]>;
  subscribeQuotes(symbols: string[], onUpdate: (quote: Quote) => void): Unsubscribe;
}

const DEFAULT_SPOT: Record<'BTC' | 'ETH', number> = {
  BTC: 96_500,
  ETH: 3_420,
};

const QUOTE_STALE_MS = 15_000;

declare global {
  var __optionxQuoteOverrides: Map<string, Quote> | undefined;
  var __optionxMarketSubscribers: Set<{
    symbols: Set<string>;
    onUpdate: (quote: Quote) => void;
  }> | undefined;
}

function getQuoteOverrides(): Map<string, Quote> {
  if (!globalThis.__optionxQuoteOverrides) {
    globalThis.__optionxQuoteOverrides = new Map();
  }
  return globalThis.__optionxQuoteOverrides;
}

function getSubscribers() {
  if (!globalThis.__optionxMarketSubscribers) {
    globalThis.__optionxMarketSubscribers = new Set();
  }
  return globalThis.__optionxMarketSubscribers;
}

export function setServerQuoteOverride(quote: Quote): void {
  getQuoteOverrides().set(quote.symbol, quote);
  for (const sub of getSubscribers()) {
    if (sub.symbols.size === 0 || sub.symbols.has(quote.symbol)) {
      sub.onUpdate(quote);
    }
  }
}

export function clearServerQuoteOverrides(): void {
  getQuoteOverrides().clear();
}

export function parseOptionSymbol(symbol: string): {
  underlying: 'BTC' | 'ETH';
  expiry: string;
  strike: number;
  optionType: 'call' | 'put';
  instrumentType: 'option' | 'spot';
} | null {
  const clean = symbol.trim().toUpperCase();
  if (clean === 'BTC-USD' || clean === 'BTCUSDT' || clean === 'BTC') {
    return {
      underlying: 'BTC',
      expiry: 'SPOT',
      strike: 0,
      optionType: 'call',
      instrumentType: 'spot',
    };
  }
  if (clean === 'ETH-USD' || clean === 'ETHUSDT' || clean === 'ETH') {
    return {
      underlying: 'ETH',
      expiry: 'SPOT',
      strike: 0,
      optionType: 'call',
      instrumentType: 'spot',
    };
  }
  const match = clean.match(/^(BTC|ETH)-(\d{1,2}[A-Z]{3}\d{2})-(\d+(?:\.\d+)?)-(C|P)$/);
  if (!match) return null;
  return {
    underlying: match[1] as 'BTC' | 'ETH',
    expiry: match[2]!,
    strike: Number(match[3]!),
    optionType: match[4] === 'C' ? 'call' : 'put',
    instrumentType: 'option',
  };
}

function deterministicExpiryLabels(): Array<{ label: string; days: number }> {
  const now = new Date();
  const addDays = (d: number) => {
    const dt = new Date(now.getTime() + d * 86_400_000);
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return `${dt.getUTCDate()}${months[dt.getUTCMonth()]}${String(dt.getUTCFullYear()).slice(-2)}`;
  };
  return [
    { label: addDays(7), days: 7 },
    { label: addDays(14), days: 14 },
    { label: addDays(30), days: 30 },
  ];
}

function buildDeterministicOptionQuote(
  symbol: string,
  sourceTag: MarketSourceTag = 'PAPER MARKET',
  maturityDaysOverride?: number
): OptionContract {
  const parsed = parseOptionSymbol(symbol);
  if (!parsed || parsed.instrumentType !== 'option') {
    throw new Error(`INVALID_INSTRUMENT: Unrecognized symbol ${symbol}`);
  }
  const underlying = parsed.underlying;
  const spot = DEFAULT_SPOT[underlying];
  const days = maturityDaysOverride ?? 14;
  const maturityYears = Math.max(days / 365, 1 / 365);
  const moneyness = Math.abs(Math.log(parsed.strike / spot));
  const iv = Number(Math.min(1.4, Math.max(0.35, 0.54 + moneyness * 0.45)).toFixed(4));

  const bsm = computeBsmOption(
    spot,
    parsed.strike,
    maturityYears,
    iv,
    parsed.optionType,
    0
  );
  const markPrice = Number(Math.max(spot * 0.001, bsm.priceUsd).toFixed(2));
  const halfSpread = Math.max(markPrice * 0.008, spot * 0.00025);
  const bid = Number(Math.max(0.5, markPrice - halfSpread).toFixed(2));
  const ask = Number((markPrice + halfSpread).toFixed(2));
  const spreadBps = Number((((ask - bid) / markPrice) * 10_000).toFixed(1));
  const nowMs = Date.now();

  return {
    symbol: symbol.toUpperCase(),
    underlying,
    instrumentType: 'option',
    strike: parsed.strike,
    expiry: parsed.expiry,
    expirationTimestamp: nowMs + days * 86_400_000,
    optionType: parsed.optionType,
    maturityYears,
    bid,
    ask,
    last: markPrice,
    markPrice,
    spotPrice: spot,
    bidCoin: Number((bid / spot).toFixed(4)),
    askCoin: Number((ask / spot).toFixed(4)),
    markCoin: Number((markPrice / spot).toFixed(4)),
    impliedVolatility: iv,
    delta: Number(bsm.delta.toFixed(4)),
    gamma: Number(bsm.gamma.toFixed(6)),
    theta: Number(bsm.theta.toFixed(2)),
    vega: Number(bsm.vega.toFixed(2)),
    tickSize: 0.0005,
    volume24h: 142,
    openInterest: 680,
    spreadBps,
    stale: false,
    ageMs: 120,
    timestamp: new Date(nowMs).toISOString(),
    dataSource: sourceTag,
    providerLabel:
      sourceTag === 'DEMO DATA'
        ? 'OptionX Demo Deterministic Adapter'
        : 'OptionX Paper Market Adapter (BSM Reference)',
    greeksEstimated: true,
  };
}

/**
 * Deterministic Paper Market Data Adapter.
 * Generates reproducible BSM option quotes, candles, and chains labeled PAPER MARKET / DEMO DATA
 * when live public feeds are unreachable or disabled (e.g. offline CI/tests).
 */
export class PaperMarketDataAdapter implements MarketDataAdapter {
  constructor(private readonly sourceTag: MarketSourceTag = 'PAPER MARKET') {}

  async getQuote(symbol: string): Promise<Quote> {
    const clean = symbol.trim().toUpperCase();
    const override = getQuoteOverrides().get(clean);
    if (override) {
      return {
        ...override,
        stale: override.stale || override.ageMs > QUOTE_STALE_MS,
      };
    }

    const parsed = parseOptionSymbol(clean);
    if (!parsed) {
      throw new Error(`INVALID_INSTRUMENT: Unknown or unsupported symbol "${symbol}"`);
    }

    if (parsed.instrumentType === 'spot') {
      const spot = DEFAULT_SPOT[parsed.underlying];
      const bid = Number((spot - spot * 0.0002).toFixed(2));
      const ask = Number((spot + spot * 0.0002).toFixed(2));
      return {
        symbol: clean,
        underlying: parsed.underlying,
        instrumentType: 'spot',
        bid,
        ask,
        last: spot,
        markPrice: spot,
        spotPrice: spot,
        impliedVolatility: null,
        delta: 1,
        gamma: 0,
        theta: 0,
        vega: 0,
        tickSize: 0.01,
        spreadBps: Number((((ask - bid) / spot) * 10_000).toFixed(1)),
        stale: false,
        ageMs: 80,
        timestamp: new Date().toISOString(),
        dataSource: this.sourceTag,
        providerLabel:
          this.sourceTag === 'DEMO DATA'
            ? 'OptionX Demo Deterministic Spot'
            : 'OptionX Paper Market Spot',
        greeksEstimated: false,
      };
    }

    return buildDeterministicOptionQuote(clean, this.sourceTag);
  }

  async getCandles(symbol: string, timeframe = '1h', limit = 60): Promise<Candle[]> {
    const clean = symbol.trim().toUpperCase();
    const parsed = parseOptionSymbol(clean);
    const underlying = parsed?.underlying ?? (clean.includes('ETH') ? 'ETH' : 'BTC');
    const basePrice =
      parsed?.instrumentType === 'option'
        ? (await this.getQuote(clean)).markPrice ?? 1_500
        : DEFAULT_SPOT[underlying];

    const stepMsMap: Record<string, number> = {
      '1m': 60_000,
      '5m': 300_000,
      '15m': 900_000,
      '1h': 3_600_000,
      '4h': 14_400_000,
      '1d': 86_400_000,
    };
    const stepMs = stepMsMap[timeframe] ?? 3_600_000;
    const count = Math.min(Math.max(limit, 5), 240);
    const nowBucket = Math.floor(Date.now() / stepMs) * stepMs;

    const candles: Candle[] = [];
    let prev = basePrice * 0.985;
    for (let i = count - 1; i >= 0; i--) {
      const idx = count - i;
      const wave = Math.sin(idx * 0.37) * 0.0045 + Math.cos(idx * 0.19) * 0.0025;
      const open = Number(prev.toFixed(2));
      const close = Number((open * (1 + wave)).toFixed(2));
      const high = Number((Math.max(open, close) * 1.003).toFixed(2));
      const low = Number((Math.min(open, close) * 0.997).toFixed(2));
      prev = close;
      candles.push({
        timeMs: nowBucket - i * stepMs,
        open,
        high,
        low,
        close,
        volume: Number((12 + (idx % 9) * 3.5).toFixed(2)),
        dataSource: this.sourceTag,
      });
    }
    return candles;
  }

  async getOptionChain(underlyingInput: string): Promise<OptionContract[]> {
    const underlying = underlyingInput.trim().toUpperCase() === 'ETH' ? 'ETH' : 'BTC';
    const spot = DEFAULT_SPOT[underlying];
    const step = underlying === 'BTC' ? 2_000 : 100;
    const atm = Math.round(spot / step) * step;
    const strikes = [atm - 2 * step, atm - step, atm, atm + step, atm + 2 * step];
    const expiries = deterministicExpiryLabels();

    const chain: OptionContract[] = [];
    for (const exp of expiries) {
      for (const k of strikes) {
        for (const cp of ['C', 'P'] as const) {
          const sym = `${underlying}-${exp.label}-${k}-${cp}`;
          const override = getQuoteOverrides().get(sym);
          if (override && override.instrumentType === 'option') {
            chain.push({
              ...override,
              strike: k,
              expiry: exp.label,
              expirationTimestamp: Date.now() + exp.days * 86_400_000,
              optionType: cp === 'C' ? 'call' : 'put',
              maturityYears: exp.days / 365,
              greeksEstimated: true,
            });
          } else {
            chain.push(buildDeterministicOptionQuote(sym, this.sourceTag, exp.days));
          }
        }
      }
    }
    return chain;
  }

  subscribeQuotes(symbols: string[], onUpdate: (quote: Quote) => void): Unsubscribe {
    const entry = {
      symbols: new Set(symbols.map((s) => s.trim().toUpperCase())),
      onUpdate,
    };
    getSubscribers().add(entry);
    return () => {
      getSubscribers().delete(entry);
    };
  }
}

/**
 * Primary OptionX Server MarketDataAdapter:
 * 1. Uses server quote overrides / freshly ingested live quotes first.
 * 2. When MARKET_DATA_MODE !== 'paper' and network is permitted, attempts live Deribit/Binance public REST.
 * 3. Falls back cleanly to deterministic PaperMarketDataAdapter (labeled PAPER MARKET or DEMO DATA).
 */
export class OptionXMarketDataAdapter implements MarketDataAdapter {
  private readonly paperFallback: PaperMarketDataAdapter;

  constructor() {
    const mode = process.env.MARKET_DATA_MODE?.toLowerCase();
    this.paperFallback = new PaperMarketDataAdapter(
      mode === 'demo' ? 'DEMO DATA' : 'PAPER MARKET'
    );
  }

  private liveNetworkAllowed(): boolean {
    const mode = process.env.MARKET_DATA_MODE?.toLowerCase();
    if (mode === 'paper' || mode === 'demo') return false;
    if (process.env.NODE_ENV === 'test') return false;
    return true;
  }

  async getQuote(symbol: string): Promise<Quote> {
    const clean = symbol.trim().toUpperCase();
    const override = getQuoteOverrides().get(clean);
    if (override) {
      return {
        ...override,
        stale: override.stale || override.ageMs > QUOTE_STALE_MS,
      };
    }

    const parsed = parseOptionSymbol(clean);
    if (!parsed) {
      throw new Error(`INVALID_INSTRUMENT: Unknown or unsupported symbol "${symbol}"`);
    }

    if (this.liveNetworkAllowed()) {
      try {
        if (parsed.instrumentType === 'spot') {
          const binanceSym = parsed.underlying === 'BTC' ? 'BTCUSDT' : 'ETHUSDT';
          const res = await fetch(
            `${BINANCE_REST_BASE}/ticker/bookTicker?symbol=${binanceSym}`,
            { signal: AbortSignal.timeout(3500) }
          );
          if (res.ok) {
            const json = (await res.json()) as {
              bidPrice?: string;
              askPrice?: string;
            };
            const bid = Number(json.bidPrice);
            const ask = Number(json.askPrice);
            if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0) {
              const mid = Number(((bid + ask) / 2).toFixed(2));
              return {
                symbol: clean,
                underlying: parsed.underlying,
                instrumentType: 'spot',
                bid,
                ask,
                last: mid,
                markPrice: mid,
                spotPrice: mid,
                impliedVolatility: null,
                delta: 1,
                gamma: 0,
                theta: 0,
                vega: 0,
                tickSize: 0.01,
                spreadBps: Number((((ask - bid) / mid) * 10_000).toFixed(1)),
                stale: false,
                ageMs: 100,
                timestamp: new Date().toISOString(),
                dataSource: 'LIVE DATA',
                providerLabel: 'Binance Public BookTicker',
                greeksEstimated: false,
              };
            }
          }
        } else {
          const res = await fetch(
            `${DERIBIT_REST_BASE}/ticker?instrument_name=${encodeURIComponent(clean)}`,
            { signal: AbortSignal.timeout(4000) }
          );
          if (res.ok) {
            const json = (await res.json()) as {
              result?: {
                instrument_name: string;
                best_bid_price: number | null;
                best_ask_price: number | null;
                last_price: number | null;
                mark_price: number | null;
                mark_iv: number | null;
                underlying_price: number | null;
                index_price: number | null;
                open_interest: number | null;
                timestamp?: number;
                stats?: { volume?: number | null };
                greeks?: {
                  delta?: number;
                  gamma?: number;
                  theta?: number;
                  vega?: number;
                };
              };
            };
            const r = json.result;
            if (r) {
              const spot = r.underlying_price ?? r.index_price ?? DEFAULT_SPOT[parsed.underlying];
              const markUsd = r.mark_price !== null && r.mark_price !== undefined ? Number((r.mark_price * spot).toFixed(2)) : null;
              const bidUsd = r.best_bid_price !== null && r.best_bid_price !== undefined ? Number((r.best_bid_price * spot).toFixed(2)) : null;
              const askUsd = r.best_ask_price !== null && r.best_ask_price !== undefined ? Number((r.best_ask_price * spot).toFixed(2)) : null;
              const lastUsd = r.last_price !== null && r.last_price !== undefined ? Number((r.last_price * spot).toFixed(2)) : null;
              const emitted = r.timestamp ?? Date.now();
              const ageMs = Math.max(0, Date.now() - emitted);
              const spreadBps =
                bidUsd && askUsd && markUsd && markUsd > 0
                  ? Number((((askUsd - bidUsd) / markUsd) * 10_000).toFixed(1))
                  : null;
              return {
                symbol: r.instrument_name,
                underlying: parsed.underlying,
                instrumentType: 'option',
                bid: bidUsd,
                ask: askUsd,
                last: lastUsd,
                markPrice: markUsd,
                spotPrice: spot,
                bidCoin: r.best_bid_price,
                askCoin: r.best_ask_price,
                markCoin: r.mark_price,
                impliedVolatility:
                  r.mark_iv !== null && r.mark_iv !== undefined ? r.mark_iv / 100 : null,
                delta: r.greeks?.delta ?? null,
                gamma: r.greeks?.gamma ?? null,
                theta: r.greeks?.theta ?? null,
                vega: r.greeks?.vega ?? null,
                tickSize: 0.0005,
                volume24h: r.stats?.volume ?? undefined,
                openInterest: r.open_interest ?? undefined,
                spreadBps,
                stale: ageMs > QUOTE_STALE_MS,
                ageMs,
                timestamp: new Date(emitted).toISOString(),
                dataSource: 'LIVE DATA',
                providerLabel: 'Deribit Public Ticker',
                greeksEstimated: false,
              };
            }
          }
        }
      } catch {
        // Fall through cleanly to deterministic PaperMarketDataAdapter
      }
    }

    return this.paperFallback.getQuote(clean);
  }

  async getCandles(symbol: string, timeframe = '1h', limit = 60): Promise<Candle[]> {
    const clean = symbol.trim().toUpperCase();
    const parsed = parseOptionSymbol(clean);
    const underlying = parsed?.underlying ?? (clean.includes('ETH') ? 'ETH' : 'BTC');

    if (this.liveNetworkAllowed() && parsed?.instrumentType !== 'option') {
      try {
        const binanceSym = underlying === 'BTC' ? 'BTCUSDT' : 'ETHUSDT';
        const res = await fetch(
          `${BINANCE_REST_BASE}/klines?symbol=${binanceSym}&interval=${encodeURIComponent(timeframe)}&limit=${Math.min(limit, 240)}`,
          { signal: AbortSignal.timeout(4000) }
        );
        if (res.ok) {
          const rows = (await res.json()) as Array<[number, string, string, string, string, string]>;
          return rows.map((r) => ({
            timeMs: r[0],
            open: Number(r[1]),
            high: Number(r[2]),
            low: Number(r[3]),
            close: Number(r[4]),
            volume: Number(r[5]),
            dataSource: 'LIVE DATA' as const,
          }));
        }
      } catch {
        // Fall through to deterministic paper candles
      }
    }

    return this.paperFallback.getCandles(clean, timeframe, limit);
  }

  async getOptionChain(underlyingInput: string): Promise<OptionContract[]> {
    const underlying = underlyingInput.trim().toUpperCase() === 'ETH' ? 'ETH' : 'BTC';
    if (this.liveNetworkAllowed()) {
      try {
        const [instRes, sumRes] = await Promise.all([
          fetch(`${DERIBIT_REST_BASE}/get_instruments?currency=${underlying}&kind=option&expired=false`, {
            signal: AbortSignal.timeout(4500),
          }),
          fetch(`${DERIBIT_REST_BASE}/get_book_summary_by_currency?currency=${underlying}&kind=option`, {
            signal: AbortSignal.timeout(4500),
          }),
        ]);
        if (instRes.ok && sumRes.ok) {
          const instJson = (await instRes.json()) as {
            result?: Array<{
              instrument_name: string;
              strike: number;
              option_type: 'call' | 'put';
              expiration_timestamp: number;
              tick_size?: number;
            }>;
          };
          const sumJson = (await sumRes.json()) as {
            result?: Array<{
              instrument_name: string;
              bid_price?: number | null;
              ask_price?: number | null;
              mark_price?: number | null;
              last?: number | null;
              mark_iv?: number | null;
              underlying_price?: number | null;
              open_interest?: number | null;
              volume?: number | null;
              creation_timestamp?: number;
            }>;
          };
          const sumMap = new Map((sumJson.result ?? []).map((s) => [s.instrument_name, s]));
          const nowMs = Date.now();
          const contracts: OptionContract[] = (instJson.result ?? []).slice(0, 80).map((inst) => {
            const sum = sumMap.get(inst.instrument_name);
            const spot = sum?.underlying_price ?? DEFAULT_SPOT[underlying];
            const maturityYears = Math.max(
              1 / (365 * 24),
              (inst.expiration_timestamp - nowMs) / (365 * 24 * 3600 * 1000)
            );
            const markCoin = sum?.mark_price ?? null;
            const bidCoin = sum?.bid_price ?? null;
            const askCoin = sum?.ask_price ?? null;
            const markPrice = markCoin !== null ? Number((markCoin * spot).toFixed(2)) : null;
            const bid = bidCoin !== null ? Number((bidCoin * spot).toFixed(2)) : null;
            const ask = askCoin !== null ? Number((askCoin * spot).toFixed(2)) : null;
            const last = sum?.last !== null && sum?.last !== undefined ? Number((sum.last * spot).toFixed(2)) : null;
            const iv = sum?.mark_iv !== null && sum?.mark_iv !== undefined ? sum.mark_iv / 100 : null;
            const bsm = iv && spot ? computeBsmOption(spot, inst.strike, maturityYears, iv, inst.option_type) : null;
            const emitted = sum?.creation_timestamp ?? nowMs;
            const ageMs = Math.max(0, nowMs - emitted);
            return {
              symbol: inst.instrument_name,
              underlying,
              instrumentType: 'option',
              strike: inst.strike,
              expiry: inst.instrument_name.split('-')[1] ?? 'UNKNOWN',
              expirationTimestamp: inst.expiration_timestamp,
              optionType: inst.option_type,
              maturityYears,
              bid,
              ask,
              last,
              markPrice,
              spotPrice: spot,
              bidCoin,
              askCoin,
              markCoin,
              impliedVolatility: iv,
              delta: bsm ? Number(bsm.delta.toFixed(4)) : null,
              gamma: bsm ? Number(bsm.gamma.toFixed(6)) : null,
              theta: bsm ? Number(bsm.theta.toFixed(2)) : null,
              vega: bsm ? Number(bsm.vega.toFixed(2)) : null,
              tickSize: inst.tick_size ?? 0.0005,
              volume24h: sum?.volume ?? undefined,
              openInterest: sum?.open_interest ?? undefined,
              spreadBps:
                bid && ask && markPrice && markPrice > 0
                  ? Number((((ask - bid) / markPrice) * 10_000).toFixed(1))
                  : null,
              stale: ageMs > QUOTE_STALE_MS,
              ageMs,
              timestamp: new Date(emitted).toISOString(),
              dataSource: 'LIVE DATA',
              providerLabel: 'Deribit Public REST + Estimated BSM Greeks',
              greeksEstimated: true,
            };
          });
          if (contracts.length > 0) return contracts;
        }
      } catch {
        // Fall through cleanly
      }
    }

    return this.paperFallback.getOptionChain(underlying);
  }

  subscribeQuotes(symbols: string[], onUpdate: (quote: Quote) => void): Unsubscribe {
    return this.paperFallback.subscribeQuotes(symbols, onUpdate);
  }
}

export const marketDataAdapter = new OptionXMarketDataAdapter();
export const paperMarketDataAdapter = new PaperMarketDataAdapter('PAPER MARKET');
