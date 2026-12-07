'use client';

import {
  BinanceWsClient,
  fetchBinanceKlines,
} from '@/lib/providers/binanceProvider';
import { fetchCoinGeckoReference } from '@/lib/providers/coingeckoProvider';
import {
  DeribitWsClient,
  fetchDeribitInitialSnapshot,
  fetchDeribitOrderBookAndTrades,
  mergeDeribitTicker,
} from '@/lib/providers/deribitProvider';
import { useCockpitStore } from '@/state/useCockpitStore';
import type { ChartInterval } from '@/lib/schemas/cockpit';

/**
 * Coordinates lifecycle of real, unauthenticated public data providers:
 * - Deribit REST snapshot + WebSocket (options tickers, order book, public trades, index)
 * - Binance REST klines + WebSocket (spot bookTicker, public trades, RV derivation)
 * - CoinGecko slow reference poll (>= 75s)
 *
 * Cleans up all sockets and timers on unmount.
 */
export function startPublicDataConnections(): {
  updateSelectedInstrument: (prev: string | null, next: string) => void;
  refreshKlines: (interval: ChartInterval) => void;
  stop: () => void;
} {
  let stopped = false;
  let cgTimer: ReturnType<typeof setInterval> | null = null;
  let klinesTimer: ReturnType<typeof setInterval> | null = null;
  let staleTimer: ReturnType<typeof setInterval> | null = null;
  let surfaceRefreshTimer: ReturnType<typeof setInterval> | null = null;
  let tickerFlushTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSurfaceMsgCount = 0;

  const pendingTickers = new Map<
    string,
    {
      ticker: Parameters<typeof mergeDeribitTicker>[1];
      receivedAt: string;
      receiveLatencyMs: number;
    }
  >();

  const store = () => useCockpitStore.getState();

  const flushPendingTickers = () => {
    tickerFlushTimer = null;
    if (stopped || pendingTickers.size === 0) return;
    const batch = Array.from(pendingTickers.entries()).map(([instrumentName, item]) => ({
      instrumentName,
      receiveLatencyMs: item.receiveLatencyMs,
      updater: (prev: Parameters<typeof mergeDeribitTicker>[0]) =>
        mergeDeribitTicker(prev, item.ticker, item.receivedAt, 'connected'),
    }));
    pendingTickers.clear();
    store().ingestDeribitTickerBatch(batch);
  };

  const deribitWs = new DeribitWsClient({
    onStatus: (state, err) => store().updateProviderStatus('deribit', state, err),
    onHeartbeat: () => store().touchProviderHeartbeat('deribit'),
    onTicker: (ticker, receivedAt, receiveLatencyMs) => {
      pendingTickers.set(ticker.instrument_name, {
        ticker,
        receivedAt,
        receiveLatencyMs,
      });
      if (!tickerFlushTimer) {
        tickerFlushTimer = setTimeout(flushPendingTickers, 350);
      }
    },
    onIndexPrice: (quote) => store().ingestUnderlyingQuote(quote),
    onOrderBook: (book) => store().ingestOrderBook(book),
    onTrades: (trades) => store().ingestPublicTrades(trades, false),
    onValidationError: (msg) => store().recordProviderValidationError('deribit', msg),
    onReconnect: () => store().recordProviderReconnect('deribit'),
  });

  const binanceWs = new BinanceWsClient({
    onStatus: (state, err) => store().updateProviderStatus('binance', state, err),
    onQuote: (quote, lat) => store().ingestUnderlyingQuote(quote, lat),
    onTrade: (trade) => store().ingestPublicTrades([trade], false),
    onValidationError: (msg) => store().recordProviderValidationError('binance', msg),
    onReconnect: () => store().recordProviderReconnect('binance'),
  });

  const loadKlines = async (interval: ChartInterval) => {
    try {
      const [btcBars, ethBars] = await Promise.all([
        fetchBinanceKlines('BTC', interval, 120),
        fetchBinanceKlines('ETH', interval, 120),
      ]);
      if (stopped) return;
      store().ingestUnderlyingBars('BTC', interval, btcBars);
      store().ingestUnderlyingBars('ETH', interval, ethBars);
    } catch (err) {
      try {
        // Fallback to server deterministic/cached candles (/api/market/candles)
        const [btcRes, ethRes] = await Promise.all([
          fetch(`/api/market/candles/BTC-USD?timeframe=${encodeURIComponent(interval)}&limit=90`),
          fetch(`/api/market/candles/ETH-USD?timeframe=${encodeURIComponent(interval)}&limit=90`),
        ]);
        if (stopped) return;
        if (btcRes.ok && ethRes.ok) {
          const btcJson = (await btcRes.json()) as {
            candles?: Array<{
              timeMs: number;
              open: number;
              high: number;
              low: number;
              close: number;
              volume: number;
            }>;
          };
          const ethJson = (await ethRes.json()) as typeof btcJson;
          const mapBars = (rows: NonNullable<typeof btcJson.candles>) =>
            rows.map((r) => {
              const d = new Date(r.timeMs);
              return {
                openTimeMs: r.timeMs,
                closeTimeMs: r.timeMs + 3_600_000,
                openPrice: r.open,
                highPrice: r.high,
                lowPrice: r.low,
                closePrice: r.close,
                volume: r.volume,
                label: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`,
                rollingRv: null,
              };
            });
          if (btcJson.candles?.length) {
            store().ingestUnderlyingBars('BTC', interval, mapBars(btcJson.candles));
            const last = btcJson.candles[btcJson.candles.length - 1]!;
            store().ingestUnderlyingQuote({
              source: 'binance',
              symbol: 'BTCUSDT',
              underlying: 'BTC',
              price: last.close,
              timestamp: new Date().toISOString(),
              freshness: {
                source: 'binance',
                receivedAt: new Date().toISOString(),
                ageMs: 120,
                staleAfterMs: 8000,
                state: 'degraded',
              },
            });
          }
          if (ethJson.candles?.length) {
            store().ingestUnderlyingBars('ETH', interval, mapBars(ethJson.candles));
            const last = ethJson.candles[ethJson.candles.length - 1]!;
            store().ingestUnderlyingQuote({
              source: 'binance',
              symbol: 'ETHUSDT',
              underlying: 'ETH',
              price: last.close,
              timestamp: new Date().toISOString(),
              freshness: {
                source: 'binance',
                receivedAt: new Date().toISOString(),
                ageMs: 120,
                staleAfterMs: 8000,
                state: 'degraded',
              },
            });
          }
        }
      } catch {
        // Ignore fallback failure
      }
      store().updateProviderStatus(
        'binance',
        'degraded',
        err instanceof Error ? err.message : 'Binance live feed unavailable — using server fallback'
      );
    }
  };

  const loadCoinGecko = async () => {
    try {
      const res = await fetchCoinGeckoReference();
      if (stopped) return;
      if (res.rateLimited) {
        store().updateProviderStatus(
          'coingecko',
          'degraded',
          'CoinGecko HTTP 429 rate limit — backing off to next poll'
        );
        return;
      }
      if (res.btc) store().ingestUnderlyingQuote(res.btc);
      if (res.eth) store().ingestUnderlyingQuote(res.eth);
    } catch (err) {
      store().updateProviderStatus(
        'coingecko',
        'degraded',
        err instanceof Error ? err.message : 'CoinGecko reference fetch failed'
      );
    }
  };

  const loadSelectedBookAndTrades = async (instrumentName: string) => {
    if (!instrumentName) return;
    try {
      const { orderBook, trades } = await fetchDeribitOrderBookAndTrades(instrumentName);
      if (stopped) return;
      store().ingestOrderBook(orderBook);
      store().ingestPublicTrades(trades, false);
    } catch {
      // Non-fatal; WS book subscription still delivers updates
    }
  };

  // Boot sequence
  (async () => {
    binanceWs.connect();
    await loadKlines(store().layout.chartRange);

    try {
      const { options } = await fetchDeribitInitialSnapshot();
      if (stopped) return;
      store().ingestInitialOptions(options);

      const selected = store().selectedSymbol;
      const topLiquid = options
        .filter((o) => o.impliedVolatility !== undefined)
        .sort((a, b) => (b.volumeUsd24h ?? 0) - (a.volumeUsd24h ?? 0))
        .slice(0, 22)
        .map((o) => o.instrumentName);

      deribitWs.connect(topLiquid, selected || null);
      if (selected) {
        void loadSelectedBookAndTrades(selected);
      }
    } catch (err) {
      if (!stopped) {
        try {
          const [btcOptRes, ethOptRes] = await Promise.all([
            fetch('/api/market/options/BTC'),
            fetch('/api/market/options/ETH'),
          ]);
          if (!stopped && (btcOptRes.ok || ethOptRes.ok)) {
            const parseContracts = async (res: Response) => {
              if (!res.ok) return [];
              const j = (await res.json()) as {
                contracts?: Array<{
                  symbol: string;
                  underlying: 'BTC' | 'ETH';
                  optionType: 'call' | 'put';
                  strike: number;
                  expiry: string;
                  expirationTimestamp: number;
                  maturityYears: number;
                  spotPrice: number | null;
                  bid: number | null;
                  ask: number | null;
                  last: number | null;
                  markPrice: number | null;
                  bidCoin?: number | null;
                  askCoin?: number | null;
                  markCoin?: number | null;
                  impliedVolatility: number | null;
                  delta: number | null;
                  gamma: number | null;
                  theta: number | null;
                  vega: number | null;
                  openInterest?: number;
                  volume24h?: number;
                  spreadBps: number | null;
                  timestamp: string;
                }>;
              };
              return (j.contracts ?? []).map((c) => ({
                source: 'deribit' as const,
                instrumentName: c.symbol,
                underlying: c.underlying,
                optionType: c.optionType,
                strike: c.strike,
                expiry: c.expiry,
                expirationTimestamp: c.expirationTimestamp,
                maturityYears: c.maturityYears,
                forwardPrice: c.spotPrice ?? undefined,
                indexPrice: c.spotPrice ?? undefined,
                logMoneyness:
                  c.spotPrice && c.spotPrice > 0
                    ? Number(Math.log(c.strike / c.spotPrice).toFixed(4))
                    : undefined,
                bid: c.bidCoin ?? undefined,
                ask: c.askCoin ?? undefined,
                last: c.markCoin ?? undefined,
                mark: c.markCoin ?? undefined,
                markUsd: c.markPrice ?? undefined,
                bidUsd: c.bid ?? undefined,
                askUsd: c.ask ?? undefined,
                impliedVolatility: c.impliedVolatility ?? undefined,
                delta: c.delta ?? undefined,
                gamma: c.gamma ?? undefined,
                theta: c.theta ?? undefined,
                vega: c.vega ?? undefined,
                openInterest: c.openInterest,
                volume24h: c.volume24h,
                bidAskSpreadBps: c.spreadBps ?? undefined,
                timestamp: c.timestamp,
                freshness: {
                  source: 'deribit' as const,
                  receivedAt: new Date().toISOString(),
                  emittedAt: c.timestamp,
                  ageMs: 120,
                  staleAfterMs: 10_000,
                  state: 'degraded' as const,
                },
              }));
            };
            const [btcOpts, ethOpts] = await Promise.all([
              parseContracts(btcOptRes),
              parseContracts(ethOptRes),
            ]);
            const merged = [...btcOpts, ...ethOpts];
            if (merged.length > 0 && !stopped) {
              store().ingestInitialOptions(merged);
            }
          }
        } catch {
          // Ignore server fallback failure
        }
        store().updateProviderStatus(
          'deribit',
          'degraded',
          err instanceof Error
            ? `${err.message} (using PAPER MARKET fallback)`
            : 'Deribit live unavailable — using PAPER MARKET fallback'
        );
      }
    }

    await loadCoinGecko();
  })();

  cgTimer = setInterval(() => {
    void loadCoinGecko();
  }, 75_000);

  klinesTimer = setInterval(() => {
    void loadKlines(store().layout.chartRange);
  }, 60_000);

  staleTimer = setInterval(() => {
    store().tickFreshnessAges();
  }, 4_000);

  // Periodically refresh surface grid from live accumulated Deribit ticker updates
  surfaceRefreshTimer = setInterval(() => {
    const st = store();
    const msgCount = st.providerHealth.deribit.messageCount;
    if (!st.isHalted && st.options.length > 0 && msgCount !== lastSurfaceMsgCount) {
      lastSurfaceMsgCount = msgCount;
      st.updateSurfaceConfig({});
    }
  }, 20_000);

  return {
    updateSelectedInstrument: (prev, next) => {
      if (!next || stopped) return;
      deribitWs.updateSelectedInstrument(prev, next);
      void loadSelectedBookAndTrades(next);
    },
    refreshKlines: (interval) => {
      void loadKlines(interval);
    },
    stop: () => {
      stopped = true;
      if (tickerFlushTimer) {
        clearTimeout(tickerFlushTimer);
        tickerFlushTimer = null;
      }
      pendingTickers.clear();
      if (cgTimer) clearInterval(cgTimer);
      if (klinesTimer) clearInterval(klinesTimer);
      if (staleTimer) clearInterval(staleTimer);
      if (surfaceRefreshTimer) clearInterval(surfaceRefreshTimer);
      deribitWs.disconnect();
      binanceWs.disconnect();
    },
  };
}
