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

  const store = () => useCockpitStore.getState();

  const deribitWs = new DeribitWsClient({
    onStatus: (state, err) => store().updateProviderStatus('deribit', state, err),
    onTicker: (ticker, receivedAt, receiveLatencyMs) => {
      store().ingestDeribitTickerUpdate(
        ticker.instrument_name,
        (prev) => mergeDeribitTicker(prev, ticker, receivedAt, 'connected'),
        receiveLatencyMs
      );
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
      store().updateProviderStatus(
        'binance',
        'degraded',
        err instanceof Error ? err.message : 'Failed to load Binance klines'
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
        store().updateProviderStatus(
          'deribit',
          'error',
          err instanceof Error ? err.message : 'Failed to load Deribit snapshot'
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
  }, 2_000);

  // Periodically refresh surface grid from live accumulated Deribit ticker updates
  surfaceRefreshTimer = setInterval(() => {
    const st = store();
    if (!st.isHalted && st.options.length > 0) {
      st.updateSurfaceConfig({});
    }
  }, 8_000);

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
      if (cgTimer) clearInterval(cgTimer);
      if (klinesTimer) clearInterval(klinesTimer);
      if (staleTimer) clearInterval(staleTimer);
      if (surfaceRefreshTimer) clearInterval(surfaceRefreshTimer);
      deribitWs.disconnect();
      binanceWs.disconnect();
    },
  };
}
