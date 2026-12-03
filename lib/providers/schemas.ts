import { z } from 'zod';

/** Deribit public/get_instruments response item */
export const DeribitInstrumentSchema = z.object({
  instrument_name: z.string().min(1),
  base_currency: z.enum(['BTC', 'ETH']),
  quote_currency: z.string(),
  kind: z.literal('option'),
  option_type: z.enum(['call', 'put']),
  strike: z.number().positive(),
  expiration_timestamp: z.number().positive(),
  is_active: z.boolean(),
});
export type DeribitInstrument = z.infer<typeof DeribitInstrumentSchema>;

export const DeribitGetInstrumentsResponseSchema = z.object({
  result: z.array(DeribitInstrumentSchema),
});

/** Deribit public/get_book_summary_by_currency response item */
export const DeribitBookSummarySchema = z.object({
  instrument_name: z.string().min(1),
  base_currency: z.enum(['BTC', 'ETH']).optional(),
  bid_price: z.number().nullable().optional(),
  ask_price: z.number().nullable().optional(),
  mid_price: z.number().nullable().optional(),
  mark_price: z.number().nullable().optional(),
  mark_iv: z.number().nullable().optional(),
  last: z.number().nullable().optional(),
  open_interest: z.number().nullable().optional(),
  volume: z.number().nullable().optional(),
  volume_usd: z.number().nullable().optional(),
  underlying_price: z.number().nullable().optional(),
  estimated_delivery_price: z.number().nullable().optional(),
  creation_timestamp: z.number().optional(),
});
export type DeribitBookSummary = z.infer<typeof DeribitBookSummarySchema>;

export const DeribitBookSummaryResponseSchema = z.object({
  result: z.array(DeribitBookSummarySchema),
});

/** Deribit ticker notification or REST result */
export const DeribitGreeksSchema = z.object({
  delta: z.number().optional(),
  gamma: z.number().optional(),
  theta: z.number().optional(),
  vega: z.number().optional(),
  rho: z.number().optional(),
});

export const DeribitTickerPayloadSchema = z.object({
  instrument_name: z.string().min(1),
  timestamp: z.number(),
  best_bid_price: z.number().nullable().optional(),
  best_ask_price: z.number().nullable().optional(),
  best_bid_amount: z.number().nullable().optional(),
  best_ask_amount: z.number().nullable().optional(),
  last_price: z.number().nullable().optional(),
  mark_price: z.number().nullable().optional(),
  mark_iv: z.number().nullable().optional(),
  bid_iv: z.number().nullable().optional(),
  ask_iv: z.number().nullable().optional(),
  underlying_price: z.number().nullable().optional(),
  index_price: z.number().nullable().optional(),
  open_interest: z.number().nullable().optional(),
  greeks: DeribitGreeksSchema.optional(),
  stats: z
    .object({
      volume: z.number().nullable().optional(),
      volume_usd: z.number().nullable().optional(),
    })
    .optional(),
});
export type DeribitTickerPayload = z.infer<typeof DeribitTickerPayloadSchema>;

/** Deribit order book snapshot / subscription */
export const DeribitOrderBookSchema = z.object({
  instrument_name: z.string().min(1),
  timestamp: z.number(),
  bids: z.array(z.tuple([z.number(), z.number()])),
  asks: z.array(z.tuple([z.number(), z.number()])),
  best_bid_price: z.number().nullable().optional(),
  best_ask_price: z.number().nullable().optional(),
  mark_price: z.number().nullable().optional(),
});
export type DeribitOrderBook = z.infer<typeof DeribitOrderBookSchema>;

/** Deribit public trade item */
export const DeribitTradeItemSchema = z.object({
  trade_id: z.string(),
  instrument_name: z.string(),
  price: z.number(),
  amount: z.number(),
  direction: z.enum(['buy', 'sell']),
  iv: z.number().optional(),
  timestamp: z.number(),
});
export type DeribitTradeItem = z.infer<typeof DeribitTradeItemSchema>;

export const DeribitIndexPriceSchema = z.object({
  index_name: z.string(),
  price: z.number().positive(),
  timestamp: z.number(),
});

/** Deribit WebSocket JSON-RPC message */
export const DeribitWsMessageSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.number().optional(),
  method: z.string().optional(),
  params: z
    .object({
      channel: z.string().optional(),
      data: z.unknown().optional(),
      type: z.string().optional(),
    })
    .optional(),
  result: z.unknown().optional(),
  error: z
    .object({
      code: z.number(),
      message: z.string(),
    })
    .optional(),
});

/** Binance REST kline tuple: [openTime, open, high, low, close, volume, closeTime, ...] */
export const BinanceKlineTupleSchema = z
  .tuple([
    z.number(),
    z.string(),
    z.string(),
    z.string(),
    z.string(),
    z.string(),
    z.number(),
  ])
  .rest(z.unknown());

export const BinanceKlinesResponseSchema = z.array(BinanceKlineTupleSchema);

/** Binance combined stream wrapper */
export const BinanceCombinedStreamSchema = z.object({
  stream: z.string(),
  data: z.unknown(),
});

/** Binance bookTicker payload */
export const BinanceBookTickerSchema = z.object({
  s: z.string(),
  b: z.string(),
  B: z.string().optional(),
  a: z.string(),
  A: z.string().optional(),
});

/** Binance trade payload */
export const BinanceTradeSchema = z.object({
  e: z.literal('trade'),
  E: z.number(),
  s: z.string(),
  t: z.number(),
  p: z.string(),
  q: z.string(),
  T: z.number(),
  m: z.boolean(),
});

/** CoinGecko simple/price response */
export const CoinGeckoSimplePriceSchema = z.object({
  bitcoin: z
    .object({
      usd: z.number(),
      usd_24h_vol: z.number().optional(),
      usd_24h_change: z.number().optional(),
    })
    .optional(),
  ethereum: z
    .object({
      usd: z.number(),
      usd_24h_vol: z.number().optional(),
      usd_24h_change: z.number().optional(),
    })
    .optional(),
});
