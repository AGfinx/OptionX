import { z } from 'zod';

export const ConnectionStateSchema = z.enum([
  'connected',
  'degraded',
  'reconnecting',
  'disconnected',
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

export type StreamEnvelope<T> = {
  topic: string;
  sequence: number;
  emittedAt: string;
  receivedAt: string;
  source: string;
  staleAfterMs: number;
  payload: T;
};

export const TelemetrySnapshotSchema = z.object({
  feedLatencyUs: z.number(),
  udpMulticastUs: z.number(),
  hyperIvLatencyMs: z.number(),
  ophrLatencyMs: z.number(),
  gpuUtilization: z.number(),
  packetRate: z.number(),
  jitterUs: z.number(),
  reconnectCount: z.number().int(),
  droppedMessages: z.number().int(),
  staleDurationMs: z.number(),
  dpdkRdmaStatus: z.enum(['NORMAL', 'DEGRADED', 'BREACH']),
  dmaRoutingStatus: z.enum(['NORMAL', 'DEGRADED', 'BREACH']),
  fpgaNicStatus: z.enum(['NORMAL', 'DEGRADED', 'BREACH']),
  cppRustEngineStatus: z.enum(['NORMAL', 'DEGRADED', 'HALTED']),
  deribitFeed: ConnectionStateSchema,
  cboeFeed: ConnectionStateSchema,
  perpFeed: ConnectionStateSchema,
  connectionState: ConnectionStateSchema,
});
export type TelemetrySnapshot = z.infer<typeof TelemetrySnapshotSchema>;

export const RiskSnapshotSchema = z.object({
  portfolioNetValue: z.number(),
  cashAvailable: z.number(),
  dailyPnl: z.number(),
  unrealizedGammaPnl: z.number(),
  realizedGammaPnl: z.number(),
  maintenanceMargin: z.number(),
  contingencyMargin: z.number(),
  cashMarginRatio: z.number(),
  maximumLoss: z.number(),
  maxLossScenarioLabel: z.string(),
  drawdown: z.number(),
  maxDrawdownLimit: z.number(),
  deleverageThreshold: z.number(),
  cashMarginStrictLimit: z.number(),
  drawdownCircuitLimit: z.number(),
  thresholdState: ThresholdStateSchema,
  triggerReason: z.string(),
  lastUpdated: z.string(),
});
export type RiskSnapshot = z.infer<typeof RiskSnapshotSchema>;

export const StraddlePositionSchema = z.object({
  symbol: z.string(),
  underlying: z.enum(['BTC', 'ETH']),
  expiry: z.string(),
  strike: z.number(),
  forwardPrice: z.number(),
  logMoneyness: z.number(),
  maturityYears: z.number(),
  side: z.enum(['LONG_STRADDLE', 'SHORT_STRADDLE']),
  quantity: z.number(),
  iv: z.number(),
  rv: z.number(),
  predictedRv: z.number(),
  ivRvSpread: z.number(),
  delta: z.number(),
  gamma: z.number(),
  theta: z.number(),
  vega: z.number(),
  vanna: z.number(),
  volga: z.number(),
  liquidityScore: z.number(),
  bidAskSpreadBps: z.number(),
  markPriceUsd: z.number(),
  dailyPnlUsd: z.number(),
  gammaPnlUsd: z.number(),
  status: z.enum(['ACTIVE', 'HEDGING', 'DEGRADED', 'PAUSED']),
  isReference: z.boolean(),
});
export type StraddlePosition = z.infer<typeof StraddlePositionSchema>;

export const ReferenceStatusSchema = z.enum([
  'PRESENT',
  'MISSING',
  'STALE',
  'REJECTED',
]);
export type ReferenceStatus = z.infer<typeof ReferenceStatusSchema>;

export const ReferenceContractSchema = z.object({
  index: z.number().int().min(1).max(9),
  symbol: z.string(),
  strike: z.number(),
  logMoneyness: z.number(),
  maturityDays: z.number(),
  maturityYears: z.number(),
  iv: z.number(),
  bidIv: z.number(),
  askIv: z.number(),
  status: ReferenceStatusSchema,
  ageMs: z.number(),
  embeddingWeight: z.number(),
});
export type ReferenceContract = z.infer<typeof ReferenceContractSchema>;

export type CalibrationStatus =
  | '9/9 REFERENCES'
  | '8/9 REFERENCES'
  | 'STALE'
  | 'CALIBRATION BLOCKED';

export type InterpolationMode = 'SURFACE_NET' | 'BILINEAR' | 'CUBIC_SPLINE';

export type SurfaceConfig = {
  kMin: number;
  kMax: number;
  tMin: number;
  tMax: number;
  wireframe: boolean;
  showReferences: boolean;
  opacity: number;
  interpolation: InterpolationMode;
};

export type SurfacePointSummary = {
  modelVersion: string;
  calibrationTimestamp: string;
  dataFreshnessMs: number;
  cpuGenerationMs: number;
  status: CalibrationStatus;
  activeReferences: number;
  callSurfaceR2: number;
  callOptionMae: number;
};

export type SurfaceGridData = {
  kAxis: Float32Array;
  tAxis: Float32Array;
  sigmaFlat: Float32Array;
  nx: number;
  ny: number;
  calendarSeries: Array<{
    k: number;
    label: string;
    points: Array<{ t: number; totalVariance: number }>;
    hasViolation: boolean;
  }>;
  butterflyDensity: Array<{
    maturityLabel: string;
    t: number;
    points: Array<{ k: number; density: number }>;
    minDensity: number;
    hasViolation: boolean;
  }>;
  residualBins: Array<{
    kLabel: string;
    tLabel: string;
    kIndex: number;
    tIndex: number;
    maeVolPts: number;
    sampleCount: number;
  }>;
};

export type OpSignalValue = 1 | -1 | 0;

export type OpTradeRecord = {
  id: string;
  timestamp: string;
  symbol: string;
  signal: OpSignalValue;
  entrySpread: number;
  holdingHours: number;
  realizedContributionUsd: number;
  status: 'CLOSED' | 'OPEN' | 'SIMULATED';
};

export type OpAgentState = {
  signal: OpSignalValue;
  signalLabel: 'Long Gamma (+1)' | 'Short Gamma (-1)' | 'Neutral (0)';
  currentIvRvSpread: number;
  predictedRv: number;
  confidence: number;
  regime: 'Vol Compression' | 'Vol Expansion' | 'Mean-Reverting' | 'Fat-Tail Regime';
  targetInstruments: string[];
  holdingTimeHours: number;
  realizedContributionUsd: number;
  policyVersion: string;
  tdContext: string;
  nStepHorizon: number;
  tradeHistory: OpTradeRecord[];
};

export type HedgeExecutionRecord = {
  id: string;
  timestamp: string;
  instrument: string;
  perpSymbol: string;
  deltaBefore: number;
  deltaAfter: number;
  hedgeQty: number;
  execPrice: number;
  slippageBps: number;
  policy: 'Price-based' | 'Delta-based' | 'Deep Hedger';
  simulated: true;
};

export type HrAgentState = {
  activePolicy: 'Price-based' | 'Delta-based' | 'Deep Hedger';
  candidateModelCount: number;
  routingIntervalMs: number;
  lastDecisionTimestamp: string;
  currentDelta: number;
  targetDelta: number;
  riskAversionLambda: number;
  tdContext: string;
  hedgeExecutions: HedgeExecutionRecord[];
};

export type PnlAttribution = {
  deltaVega: number;
  realizedGamma: number;
  unrealizedGamma: number;
  theta: number;
  transactionCosts: number;
  slippageMisspecification: number;
  residual: number;
  total: number;
  volArbitrageAlpha: number;
  unhedgedDirectionalExposure: number;
};

export type ModelName = 'Black-Scholes (BSM)' | 'Universal LSTM' | 'PINN' | 'HyperIV';

export type ModelPricingRow = {
  model: ModelName;
  roleNote: string;
  theoreticalPriceUsd: number;
  impliedVol: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  modelVersion: string;
  confidence: number;
  timestamp: string;
};

export type ArbitrageOpportunity = {
  id: string;
  contract: string;
  underlying: 'BTC' | 'ETH';
  iv: number;
  predictedRv: number;
  discrepancy: number;
  direction: 'SHORT VOL' | 'LONG VOL';
  confidence: number;
  expectedEdgeBps: number;
  winRate: number;
  profitLossRatio: number;
  liquidityScore: number;
  transactionCostBps: number;
  slippageBps: number;
  marginImpactUsd: number;
  simulationTag: 'SIMULATED' | 'RESEARCH ONLY';
};

export type StressCell = {
  priceShockPct: number;
  volShockPct: number;
  pnlUsd: number;
  marginImpactUsd: number;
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
  status: 'NORMAL' | 'DEGRADED' | 'BREACH' | 'HALTED';
  timestamp: string;
  latencyMs: number;
  targetMs: number;
  failureReason: string | null;
};

export type AlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export type AlertItem = {
  id: string;
  severity: AlertSeverity;
  stateLabel: 'NORMAL' | 'DEGRADED' | 'BREACH' | 'HALTED';
  module: ModuleId;
  source: string;
  symbol: string;
  title: string;
  message: string;
  timestamp: string;
  freshnessMs: number;
  acknowledged: boolean;
  acknowledgedAt: string | null;
};

export type AuditEvent = {
  id: string;
  timestamp: string;
  category:
    | 'KILL_SWITCH'
    | 'SIM_HEDGE'
    | 'STRATEGY_PAUSE'
    | 'RESEARCH_TICKET'
    | 'ALERT_ACK'
    | 'ROADMAP_CHANGE'
    | 'LAYOUT_CHANGE'
    | 'RISK_EVENT';
  actor: string;
  symbol: string;
  summary: string;
  details: string;
  simulationOnly: true;
};

export type ResearchMetric = {
  id: string;
  label: string;
  currentDisplay: string;
  targetDisplay: string;
  numericValue: number;
  targetValue: number;
  comparator: '>' | '<' | '=';
  status: 'PASS' | 'WARN' | 'BREACH';
  window: string;
  timestamp: string;
};

export type ValidationCheckStatus = 'PASS' | 'WARN' | 'BLOCK';

export type ValidationCheckItem = {
  id: string;
  label: string;
  status: ValidationCheckStatus;
  explanation: string;
};

export type InstrumentTickPoint = {
  ts: string;
  label: string;
  iv: number;
  rv: number;
  markPrice: number;
  spreadBps: number;
};

export type LiquidityLevel = {
  level: number;
  bidVol: number;
  bidPrice: number;
  bidSize: number;
  askVol: number;
  askPrice: number;
  askSize: number;
};

export type PanelDescriptor = {
  id: string;
  title: string;
  critical?: boolean;
};

export type WorkspaceLayoutState = {
  preset: LayoutPresetId;
  panelOrder: Record<ModuleId, string[]>;
  collapsedPanels: Record<string, boolean>;
  widePanels: Record<string, boolean>;
  tableDensity: TableDensity;
  chartRange: '1H' | '1D' | '1W';
  chartPreset: 'Default' | 'Surface' | 'Residual' | 'Stress';
  showRvSeries: boolean;
  showSpreadOverlay: boolean;
  normalizeSeries: boolean;
  savedLocallyAt: string | null;
};
