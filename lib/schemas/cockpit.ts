import { z } from 'zod';

export const UNAVAILABLE_PUBLIC_LABEL =
  'UNAVAILABLE — PUBLIC DATA SOURCE DOES NOT PROVIDE THIS VALUE';

export const ConnectionStateSchema = z.enum([
  'connected',
  'reconnecting',
  'degraded',
  'stale',
  'disconnected',
  'error',
]);
export type ConnectionState = z.infer<typeof ConnectionStateSchema>;

export const ThresholdStateSchema = z.enum([
  'normal',
  'warning',
  'breach',
  'halted',
]);
export type ThresholdState = z.infer<typeof ThresholdStateSchema>;

export const DataViewStateSchema = z.enum([
  'ready',
  'loading',
  'empty',
  'error',
  'stale',
  'disconnected',
]);
export type DataViewState = z.infer<typeof DataViewStateSchema>;

export const ModuleIdSchema = z.enum([
  'dashboard',
  'hyperiv',
  'ophr',
  'pricing',
  'risk',
  'diagnostics',
]);
export type ModuleId = z.infer<typeof ModuleIdSchema>;

export const RoadmapPhaseIdSchema = z.enum([
  'PHASE_1',
  'PHASE_2',
  'PHASE_3',
  'PHASE_4',
]);
export type RoadmapPhaseId = z.infer<typeof RoadmapPhaseIdSchema>;

export const LayoutPresetIdSchema = z.enum([
  'executive_risk',
  'volatility_research',
  'execution_monitor',
]);
export type LayoutPresetId = z.infer<typeof LayoutPresetIdSchema>;

export const TableDensitySchema = z.enum([
  'compact',
  'standard',
  'comfortable',
]);
export type TableDensity = z.infer<typeof TableDensitySchema>;

export const DataSourceNameSchema = z.enum(['deribit', 'binance', 'coingecko']);
export type DataSourceName = z.infer<typeof DataSourceNameSchema>;

export const FreshnessSchema = z.object({
  source: DataSourceNameSchema,
  receivedAt: z.string(),
  emittedAt: z.string().optional(),
  ageMs: z.number(),
  staleAfterMs: z.number(),
  state: ConnectionStateSchema,
  error: z.string().optional(),
});
export type Freshness = z.infer<typeof FreshnessSchema>;

export const LiveOptionQuoteSchema = z.object({
  source: z.literal('deribit'),
  instrumentName: z.string(),
  underlying: z.enum(['BTC', 'ETH']),
  optionType: z.enum(['call', 'put']),
  strike: z.number(),
  expiry: z.string(),
  expirationTimestamp: z.number(),
  maturityYears: z.number(),
  forwardPrice: z.number().optional(),
  indexPrice: z.number().optional(),
  logMoneyness: z.number().optional(),
  bid: z.number().optional(),
  ask: z.number().optional(),
  last: z.number().optional(),
  mark: z.number().optional(),
  markUsd: z.number().optional(),
  bidUsd: z.number().optional(),
  askUsd: z.number().optional(),
  impliedVolatility: z.number().optional(),
  bidIv: z.number().optional(),
  askIv: z.number().optional(),
  delta: z.number().optional(),
  gamma: z.number().optional(),
  theta: z.number().optional(),
  vega: z.number().optional(),
  rho: z.number().optional(),
  openInterest: z.number().optional(),
  volume24h: z.number().optional(),
  volumeUsd24h: z.number().optional(),
  bidAskSpreadBps: z.number().optional(),
  timestamp: z.string(),
  freshness: FreshnessSchema,
});
export type LiveOptionQuote = z.infer<typeof LiveOptionQuoteSchema>;

export const LiveUnderlyingQuoteSchema = z.object({
  source: z.enum(['binance', 'deribit', 'coingecko']),
  symbol: z.string(),
  underlying: z.enum(['BTC', 'ETH']),
  price: z.number().optional(),
  bid: z.number().optional(),
  ask: z.number().optional(),
  volume24h: z.number().optional(),
  change24hPct: z.number().optional(),
  timestamp: z.string(),
  freshness: FreshnessSchema,
});
export type LiveUnderlyingQuote = z.infer<typeof LiveUnderlyingQuoteSchema>;

export type RealizedVolEstimate = {
  underlying: 'BTC' | 'ETH';
  rv: number | null;
  windowLength: string;
  samplingInterval: string;
  sampleCount: number;
  annualizationMethod: string;
  calculatedAt: string | null;
  source: string;
  status: 'READY' | 'INSUFFICIENT_SAMPLES' | 'UNAVAILABLE';
};

export type ChartInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export type ChartMode =
  | 'price'
  | 'option-price'
  | 'implied-volatility'
  | 'iv-rv-spread'
  | 'surface-slice';

export type UnderlyingBar = {
  openTimeMs: number;
  closeTimeMs: number;
  openPrice: number;
  highPrice: number;
  lowPrice: number;
  closePrice: number;
  volume: number;
  label: string;
  rollingRv: number | null;
};

export type OptionObservationPoint = {
  timestampMs: number;
  instrumentName: string;
  markUsd?: number;
  bidUsd?: number;
  askUsd?: number;
  mark?: number;
  bid?: number;
  ask?: number;
  iv?: number;
  rv?: number | null;
  ivRvSpread?: number | null;
};

export type OrderBookLevel = {
  level: number;
  bidPrice: number | null;
  bidSize: number | null;
  askPrice: number | null;
  askSize: number | null;
};

export type OrderBookSnapshot = {
  instrumentName: string;
  source: 'deribit';
  levels: OrderBookLevel[];
  bestBid: number | null;
  bestAsk: number | null;
  midpoint: number | null;
  spreadPct: number | null;
  timestamp: string | null;
  freshness: Freshness | null;
};

export type PublicTradeRecord = {
  id: string;
  source: 'deribit' | 'binance';
  instrumentName: string;
  price: number;
  amount: number;
  direction: 'buy' | 'sell';
  iv?: number;
  timestamp: string;
};

export type ProviderHealthSnapshot = {
  source: DataSourceName;
  endpoint: string;
  state: ConnectionState;
  lastReceivedAt: string | null;
  lastEmittedAt: string | null;
  ageMs: number | null;
  staleAfterMs: number;
  receiveLatencyMs: number | null;
  reconnectCount: number;
  messageCount: number;
  validationErrorCount: number;
  lastError: string | null;
};

export type SurfacePointClass =
  | 'OBSERVED'
  | 'INTERPOLATED'
  | 'EXTRAPOLATED'
  | 'MISSING';

export type InterpolationMode = 'BILINEAR' | 'NEAREST';

export type SurfaceConfig = {
  kMin: number;
  kMax: number;
  tMin: number;
  tMax: number;
  wireframe: boolean;
  showReferences: boolean;
  opacity: number;
  interpolation: InterpolationMode;
  underlyingFilter: 'BTC' | 'ETH';
};

export type SurfaceGridData = {
  kAxis: Float32Array;
  tAxis: Float32Array;
  sigmaFlat: Float32Array; // NaN for MISSING cells
  classFlat: Uint8Array; // 0=MISSING, 1=OBSERVED, 2=INTERPOLATED, 3=EXTRAPOLATED
  nx: number;
  ny: number;
  observedCount: number;
  interpolatedCount: number;
  extrapolatedCount: number;
  missingCount: number;
  observedPoints: Array<{
    instrumentName: string;
    k: number;
    t: number;
    iv: number;
    spreadBps?: number;
  }>;
  calendarSeries: Array<{
    kBucketLabel: string;
    points: Array<{ t: number; expiry: string; iv: number; totalVariance: number }>;
    hasViolation: boolean;
  }>;
  butterflyDensity: {
    expiry: string | null;
    t: number | null;
    points: Array<{ k: number; strike: number; iv: number; density: number }>;
    minDensity: number | null;
    hasViolation: boolean;
    reason?: string;
  };
  coverageBins: Array<{
    kLabel: string;
    tLabel: string;
    kIndex: number;
    tIndex: number;
    avgSpreadBps: number | null;
    avgIv: number | null;
    sampleCount: number;
  }>;
};

export type ModelName =
  | 'Black-Scholes (BSM)'
  | 'Universal LSTM'
  | 'PINN'
  | 'HyperIV';

export type ModelPricingRow = {
  model: ModelName;
  available: boolean;
  roleNote: string;
  theoreticalPriceUsd: number | null;
  impliedVol: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  modelVersion: string;
  confidence: string;
  timestamp: string | null;
};

export type HypotheticalContract = {
  id: string;
  instrumentName: string;
  underlying: 'BTC' | 'ETH';
  optionType: 'call' | 'put';
  strike: number;
  maturityYears: number;
  quantity: number;
  iv: number;
};

export type StressCell = {
  priceShockPct: number;
  volShockPct: number;
  pnlUsd: number;
  isMaxLoss: boolean;
};

export type StressMatrix = {
  priceShocks: number[];
  volShocks: number[];
  cells: StressCell[];
  maxLossUsd: number;
  maxLossPriceShock: number;
  maxLossVolShock: number;
};

export type PipelineStage = {
  stage: number;
  name: string;
  detail: string;
  status: 'LIVE' | 'DEGRADED' | 'UNAVAILABLE' | 'HALTED';
  timestamp: string | null;
  latencyMs: number | null;
  failureReason: string | null;
};

export type AlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export type AlertItem = {
  id: string;
  severity: AlertSeverity;
  stateLabel: 'NORMAL' | 'DEGRADED' | 'BREACH' | 'HALTED' | 'UNAVAILABLE';
  module: ModuleId;
  source: string;
  symbol: string;
  title: string;
  message: string;
  timestamp: string;
  freshnessMs: number | null;
  acknowledged: boolean;
  acknowledgedAt: string | null;
};

export type AuditEvent = {
  id: string;
  timestamp: string;
  category:
    | 'KILL_SWITCH'
    | 'PROVIDER_EVENT'
    | 'VALIDATION_ERROR'
    | 'STRESS_SCENARIO'
    | 'ALERT_ACK'
    | 'LAYOUT_CHANGE';
  actor: string;
  symbol: string;
  summary: string;
  details: string;
  readOnly: true;
};

export type ResearchMetric = {
  id: string;
  label: string;
  currentDisplay: string;
  targetDisplay: string;
  status: 'PASS' | 'WARN' | 'UNAVAILABLE';
  window: string;
  timestamp: string | null;
};

export type WorkspaceLayoutState = {
  preset: LayoutPresetId;
  panelOrder: Record<ModuleId, string[]>;
  collapsedPanels: Record<string, boolean>;
  widePanels: Record<string, boolean>;
  tableDensity: TableDensity;
  chartRange: ChartInterval;
  chartPreset: 'Default' | 'Surface' | 'Coverage' | 'Stress';
  showRvSeries: boolean;
  showSpreadOverlay: boolean;
  normalizeSeries: boolean;
  savedLocallyAt: string | null;
};
