import { CoinGeckoSimplePriceSchema } from '@/lib/providers/schemas';
import type { LiveUnderlyingQuote } from '@/lib/schemas/cockpit';

export const COINGECKO_SIMPLE_PRICE_URL =
  'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true';
export const COINGECKO_STALE_AFTER_MS = 180_000;

export async function fetchCoinGeckoReference(): Promise<{
  btc: LiveUnderlyingQuote | null;
  eth: LiveUnderlyingQuote | null;
  rateLimited?: boolean;
}> {
  const res = await fetch(COINGECKO_SIMPLE_PRICE_URL);
  if (res.status === 429) {
    return { btc: null, eth: null, rateLimited: true };
  }
  if (!res.ok) {
    throw new Error(`CoinGecko HTTP ${res.status}`);
  }
  const json: unknown = await res.json();
  const parsed = CoinGeckoSimplePriceSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error('CoinGecko simple/price schema validation failed');
  }

  const nowIso = new Date().toISOString();
  const btc = parsed.data.bitcoin
    ? {
        source: 'coingecko' as const,
        symbol: 'BTC-USD',
        underlying: 'BTC' as const,
        price: parsed.data.bitcoin.usd,
        volume24h: parsed.data.bitcoin.usd_24h_vol,
        change24hPct: parsed.data.bitcoin.usd_24h_change,
        timestamp: nowIso,
        freshness: {
          source: 'coingecko' as const,
          receivedAt: nowIso,
          emittedAt: nowIso,
          ageMs: 0,
          staleAfterMs: COINGECKO_STALE_AFTER_MS,
          state: 'connected' as const,
        },
      }
    : null;

  const eth = parsed.data.ethereum
    ? {
        source: 'coingecko' as const,
        symbol: 'ETH-USD',
        underlying: 'ETH' as const,
        price: parsed.data.ethereum.usd,
        volume24h: parsed.data.ethereum.usd_24h_vol,
        change24hPct: parsed.data.ethereum.usd_24h_change,
        timestamp: nowIso,
        freshness: {
          source: 'coingecko' as const,
          receivedAt: nowIso,
          emittedAt: nowIso,
          ageMs: 0,
          staleAfterMs: COINGECKO_STALE_AFTER_MS,
          state: 'connected' as const,
        },
      }
    : null;

  return { btc, eth };
}
