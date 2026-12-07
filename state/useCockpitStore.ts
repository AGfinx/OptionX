'use client';

import { create } from 'zustand';
import {
  buildMarketSurfaceGrid,
  computeRealizedVolatilityFromCloses,
} from '@/lib/calculations';
import type {
  AlertItem,
  AuditEvent,
  ChartInterval,
  ConnectionState,
  DataSourceName,
  DataViewState,
  HypotheticalContract,
  LayoutPresetId,
  LiveOptionQuote,
  LiveUnderlyingQuote,
  ModuleId,
  OptionObservationPoint,
  OrderBookSnapshot,
  PipelineStage,
  ProviderHealthSnapshot,
  PublicTradeRecord,
  RealizedVolEstimate,
  ResearchMetric,
  RoadmapPhaseId,
  SurfaceConfig,
  SurfaceGridData,
  TableDensity,
  UnderlyingBar,
  WorkspaceLayoutState,
} from '@/lib/schemas/cockpit';

const LAYOUT_STORAGE_KEY = 'hyperiv.cockpit.display.v1';

export const DEFAULT_PANEL_ORDERS: Record<ModuleId, string[]> = {
  dashboard: [
    'summary-cards',
    'greeks-strip',
    'straddles-table',
    'instrument-workbench',
    'agent-signals',
    'dashboard-alerts',
  ],
  hyperiv: ['surface-3d', 'reference-set', 'surface-verification'],
  ophr: ['op-agent', 'hr-agent', 'pnl-attribution'],
  pricing: ['pricing-matrix', 'opportunity-screener'],
  risk: ['margin-formulas', 'stress-matrix', 'circuit-breaker-card'],
  diagnostics: [
    'infra-telemetry',
    'six-stage-pipeline',
    'roadmap-phases',
    'audit-log',
  ],
};

export const PRESET_LAYOUTS: Record<
  LayoutPresetId,
  {
    label: string;
    description: string;
    collapsedPanels: Record<string, boolean>;
    widePanels: Record<string, boolean>;
    tableDensity: TableDensity;
    panelOrder: Record<ModuleId, string[]>;
  }
> = {
  executive_risk: {
    label: 'Executive Risk',
    description:
      'Prioritizes risk/account connection status, alerts, active Deribit options, and hypothetical stress',
    collapsedPanels: {},
    widePanels: {
      'straddles-table': true,
      'stress-matrix': true,
      'pnl-attribution': true,
    },
    tableDensity: 'standard',
    panelOrder: {
      ...DEFAULT_PANEL_ORDERS,
      dashboard: [
        'summary-cards',
        'greeks-strip',
        'dashboard-alerts',
        'straddles-table',
        'instrument-workbench',
        'agent-signals',
      ],
    },
  },
  volatility_research: {
    label: 'Volatility Research',
    description:
      'Highlights 3D observed/interpolated IV surface, market coverage checks, and live BSM pricing',
    collapsedPanels: {},
    widePanels: {
      'surface-3d': true,
      'pricing-matrix': true,
      'instrument-workbench': true,
    },
    tableDensity: 'compact',
    panelOrder: {
      ...DEFAULT_PANEL_ORDERS,
      dashboard: [
        'summary-cards',
        'instrument-workbench',
        'straddles-table',
        'greeks-strip',
        'agent-signals',
        'dashboard-alerts',
      ],
    },
  },
  execution_monitor: {
    label: 'Execution Monitor',
    description:
      'Focuses on dense live Deribit option rows, order book depth, public trades, and feed telemetry',
    collapsedPanels: {},
    widePanels: {
      'straddles-table': true,
      'six-stage-pipeline': true,
      'opportunity-screener': true,
    },
    tableDensity: 'compact',
    panelOrder: {
      ...DEFAULT_PANEL_ORDERS,
      dashboard: [
        'greeks-strip',
        'straddles-table',
        'agent-signals',
        'instrument-workbench',
        'summary-cards',
        'dashboard-alerts',
      ],
    },
  },
};

export function createDefaultLayout(
  preset: LayoutPresetId = 'executive_risk'
): WorkspaceLayoutState {
  const config = PRESET_LAYOUTS[preset];
  return {
    preset,
    panelOrder: structuredClone(config.panelOrder),
    collapsedPanels: { ...config.collapsedPanels },
    widePanels: { ...config.widePanels },
    tableDensity: config.tableDensity,
    chartRange: '1h',
    chartPreset: 'Default',
    showRvSeries: true,
    showSpreadOverlay: true,
    normalizeSeries: false,
    savedLocallyAt: null,
  };
}

const DEFAULT_SURFACE_CONFIG: SurfaceConfig = {
  kMin: -0.45,
  kMax: 0.45,
  tMin: 0.01,
  tMax: 0.85,
  wireframe: true,
  showReferences: true,
  opacity: 0.86,
  interpolation: 'BILINEAR',
  underlyingFilter: 'BTC',
};

function createInitialProviderHealth(): Record<DataSourceName, ProviderHealthSnapshot> {
  return {
    deribit: {
      source: 'deribit',
      endpoint: 'wss://www.deribit.com/ws/api/v2',
      state: 'disconnected',
      lastReceivedAt: null,
      lastEmittedAt: null,
      ageMs: null,
      staleAfterMs: 10_000,
      receiveLatencyMs: null,
      reconnectCount: 0,
      messageCount: 0,
      validationErrorCount: 0,
      lastError: null,
    },
    binance: {
      source: 'binance',
      endpoint: 'wss://stream.binance.com:9443/stream',
      state: 'disconnected',
      lastReceivedAt: null,
      lastEmittedAt: null,
      ageMs: null,
      staleAfterMs: 8_000,
      receiveLatencyMs: null,
      reconnectCount: 0,
      messageCount: 0,
      validationErrorCount: 0,
      lastError: null,
    },
    coingecko: {
      source: 'coingecko',
      endpoint: 'https://api.coingecko.com/api/v3/simple/price',
      state: 'disconnected',
      lastReceivedAt: null,
      lastEmittedAt: null,
      ageMs: null,
      staleAfterMs: 180_000,
      receiveLatencyMs: null,
      reconnectCount: 0,
      messageCount: 0,
      validationErrorCount: 0,
      lastError: null,
    },
  };
}

function createInitialPipelineStages(): PipelineStage[] {
  return [
    {
      stage: 1,
      name: 'Public Feed Ingestion (Deribit & Binance)',
      detail: 'Unauthenticated Deribit WS/REST options & Binance WS spot streams',
      status: 'DEGRADED',
      timestamp: null,
      latencyMs: null,
      failureReason: 'Connecting to public endpoints...',
    },
    {
      stage: 2,
      name: 'Schema Validation & Market Surface',
      detail: 'Zod payload verification & Observed/Interpolated IV grid construction',
      status: 'DEGRADED',
      timestamp: null,
      latencyMs: null,
      failureReason: null,
    },
    {
      stage: 3,
      name: 'OP-Agent Volatility Timing',
      detail: 'UNAVAILABLE — PUBLIC DATA SOURCE DOES NOT PROVIDE THIS VALUE',
      status: 'UNAVAILABLE',
      timestamp: null,
      latencyMs: null,
      failureReason: 'No model service connected',
    },
    {
      stage: 4,
      name: 'HR-Agent Dynamic Hedging',
      detail: 'UNAVAILABLE — PUBLIC DATA SOURCE DOES NOT PROVIDE THIS VALUE',
      status: 'UNAVAILABLE',
      timestamp: null,
      latencyMs: null,
      failureReason: 'No hedging engine connected',
    },
    {
      stage: 5,
      name: 'Order Execution Routing',
      detail: 'UNAVAILABLE — READ-ONLY PUBLIC MARKET DATA (NO LIVE ORDER EXECUTION)',
      status: 'UNAVAILABLE',
      timestamp: null,
      latencyMs: null,
      failureReason: 'Execution disabled by read-only policy',
    },
    {
      stage: 6,
      name: 'Private Portfolio Margin',
      detail: 'PORTFOLIO ACCOUNT DATA NOT CONNECTED',
      status: 'UNAVAILABLE',
      timestamp: null,
      latencyMs: null,
      failureReason: 'No private account credentials',
    },
  ];
}

function persistLayout(layout: WorkspaceLayoutState): WorkspaceLayoutState {
  const updated: WorkspaceLayoutState = {
    ...layout,
    savedLocallyAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota or restricted-mode errors
    }
  }
  return updated;
}

export type CockpitStore = {
  // Core selection & read-only state
  selectedSymbol: string;
  symbolSearchQuery: string;
  favoriteSymbols: string[];
  recentSymbols: string[];
  roadmapPhase: RoadmapPhaseId;
  dataViewState: DataViewState;
  sidebarCollapsed: boolean;
  isHalted: boolean;
  riskFreeRateAssumption: number;

  // Live public data
  options: LiveOptionQuote[];
  underlyings: {
    BTC: LiveUnderlyingQuote | null;
    ETH: LiveUnderlyingQuote | null;
    BTC_CG: LiveUnderlyingQuote | null;
    ETH_CG: LiveUnderlyingQuote | null;
  };
  bars: {
    BTC: UnderlyingBar[];
    ETH: UnderlyingBar[];
  };
  optionHistory: Record<string, OptionObservationPoint[]>;
  rvEstimates: {
    BTC: RealizedVolEstimate;
    ETH: RealizedVolEstimate;
  };
  orderBook: OrderBookSnapshot | null;
  publicTrades: PublicTradeRecord[];
  providerHealth: Record<DataSourceName, ProviderHealthSnapshot>;

  // Market surface (real observed / interpolated / extrapolated / missing)
  surfaceConfig: SurfaceConfig;
  surfaceBuildMs: number | null;
  surfaceUpdatedAt: string | null;
  surfaceGrid: SurfaceGridData;

  // Hypothetical stress contracts (user-entered only; never fake account balances)
  hypotheticalContracts: HypotheticalContract[];

  // Diagnostics & Alerts
  pipelineStages: PipelineStage[];
  alerts: AlertItem[];
  auditEvents: AuditEvent[];

  // UI Overlays & Modals
  killSwitchDialogOpen: boolean;
  alertDrawerOpen: boolean;
  shortcutHelpOpen: boolean;
  researchMetricsOpen: boolean;
  surfaceResetNonce: number;
  searchFocusNonce: number;
  layout: WorkspaceLayoutState;

  // Actions
  selectSymbol: (symbol: string) => void;
  toggleFavoriteSymbol: (symbol: string) => void;
  setSymbolSearchQuery: (q: string) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setDataViewState: (state: DataViewState) => void;
  setRoadmapPhase: (phase: RoadmapPhaseId) => void;
  setRiskFreeRateAssumption: (rate: number) => void;

  // Real provider ingestion actions
  ingestInitialOptions: (options: LiveOptionQuote[]) => void;
  ingestDeribitTickerUpdate: (
    instrumentName: string,
    updater: (prev: LiveOptionQuote) => LiveOptionQuote,
    receiveLatencyMs: number
  ) => void;
  ingestDeribitTickerBatch: (
    updates: Array<{
      instrumentName: string;
      updater: (prev: LiveOptionQuote) => LiveOptionQuote;
      receiveLatencyMs: number;
    }>
  ) => void;
  touchProviderHeartbeat: (source: DataSourceName) => void;
  ingestUnderlyingQuote: (
    quote: LiveUnderlyingQuote,
    receiveLatencyMs?: number
  ) => void;
  ingestUnderlyingBars: (
    underlying: 'BTC' | 'ETH',
    interval: ChartInterval,
    bars: UnderlyingBar[]
  ) => void;
  ingestOrderBook: (book: OrderBookSnapshot) => void;
  ingestPublicTrades: (trades: PublicTradeRecord[], replace?: boolean) => void;
  updateProviderStatus: (
    source: DataSourceName,
    state: ConnectionState,
    error?: string | null
  ) => void;
  recordProviderReconnect: (source: DataSourceName) => void;
  recordProviderValidationError: (source: DataSourceName, message: string) => void;
  tickFreshnessAges: () => void;

  // Surface controls
  updateSurfaceConfig: (patch: Partial<SurfaceConfig>) => void;
  resetSurfaceView: () => void;

  // Hypothetical stress controls
  addHypotheticalContract: (contract: Omit<HypotheticalContract, 'id'>) => void;
  removeHypotheticalContract: (id: string) => void;
  updateHypotheticalQuantity: (id: string, quantity: number) => void;

  // Alerts & Audit
  acknowledgeAlert: (id: string) => void;
  acknowledgeAllAlerts: () => void;
  addAuditEvent: (event: Omit<AuditEvent, 'id' | 'timestamp' | 'readOnly'>) => void;

  // Local stream freeze (Kill Switch in read-only mode)
  setKillSwitchDialogOpen: (open: boolean) => void;
  triggerKillSwitch: (reason: string) => void;
  recoverFromKillSwitch: () => void;

  // Overlays & Layout persistence
  setAlertDrawerOpen: (open: boolean) => void;
  setShortcutHelpOpen: (open: boolean) => void;
  setResearchMetricsOpen: (open: boolean) => void;
  requestSearchFocus: () => void;
  hydrateLayoutFromStorage: () => void;
  applyLayoutPreset: (preset: LayoutPresetId) => void;
  setTableDensity: (density: TableDensity) => void;
  togglePanelCollapsed: (panelId: string) => void;
  togglePanelWide: (panelId: string) => void;
  movePanel: (moduleId: ModuleId, panelId: string, direction: 'up' | 'down') => void;
  restoreAllPanels: (moduleId: ModuleId) => void;
  resetWorkspaceLayout: () => void;
  updateChartSettings: (
    patch: Partial<
      Pick<
        WorkspaceLayoutState,
        'chartRange' | 'chartPreset' | 'showRvSeries' | 'showSpreadOverlay' | 'normalizeSeries'
      >
    >
  ) => void;
};

function computeCombinedViewState(
  health: Record<DataSourceName, ProviderHealthSnapshot>,
  optionCount: number
): DataViewState {
  const deribit = health.deribit.state;
  const binance = health.binance.state;

  if (deribit === 'error' && binance === 'error' && optionCount === 0) {
    return 'error';
  }
  if (deribit === 'disconnected' && binance === 'disconnected' && optionCount === 0) {
    return 'loading';
  }
  if (deribit === 'stale' || binance === 'stale') {
    return 'stale';
  }
  if (deribit === 'disconnected' && binance === 'disconnected') {
    return 'disconnected';
  }
  if (optionCount === 0 && (deribit === 'connected' || binance === 'connected')) {
    return 'empty';
  }
  return 'ready';
}

export function getResearchMetricsSummary(state: {
  options: LiveOptionQuote[];
  surfaceBuildMs: number | null;
  providerHealth: Record<DataSourceName, ProviderHealthSnapshot>;
}): ResearchMetric[] {
  const nowIso = state.providerHealth.deribit.lastReceivedAt;
  return [
    {
      id: 'rm-r2',
      label: 'Call-surface R^2',
      currentDisplay: 'UNAVAILABLE (NO MODEL)',
      targetDisplay: '> 0.89',
      status: 'UNAVAILABLE',
      window: 'Public feed only',
      timestamp: null,
    },
    {
      id: 'rm-mae',
      label: 'Call-option MAE',
      currentDisplay: 'UNAVAILABLE (NO MODEL)',
      targetDisplay: '< 1.6',
      status: 'UNAVAILABLE',
      window: 'Public feed only',
      timestamp: null,
    },
    {
      id: 'rm-long-wr',
      label: 'Long-position win rate',
      currentDisplay: 'UNAVAILABLE (NO EXEC)',
      targetDisplay: '> 45%',
      status: 'UNAVAILABLE',
      window: 'Execution disabled',
      timestamp: null,
    },
    {
      id: 'rm-short-wr',
      label: 'Short-position win rate',
      currentDisplay: 'UNAVAILABLE (NO EXEC)',
      targetDisplay: '> 55%',
      status: 'UNAVAILABLE',
      window: 'Execution disabled',
      timestamp: null,
    },
    {
      id: 'rm-pl',
      label: 'Execution profit-to-loss ratio',
      currentDisplay: 'UNAVAILABLE (NO EXEC)',
      targetDisplay: '> 1.8',
      status: 'UNAVAILABLE',
      window: 'Execution disabled',
      timestamp: null,
    },
    {
      id: 'rm-surface-gen',
      label: 'Market surface interpolation',
      currentDisplay:
        state.surfaceBuildMs !== null
          ? `${state.surfaceBuildMs.toFixed(2)} ms`
          : 'PENDING',
      targetDisplay: '< 2 ms (surface grid)',
      status:
        state.surfaceBuildMs === null
          ? 'UNAVAILABLE'
          : state.surfaceBuildMs < 2
            ? 'PASS'
            : 'WARN',
      window: `${state.options.length} Deribit quotes`,
      timestamp: nowIso,
    },
    {
      id: 'rm-ophr-lat',
      label: 'OPHR action selection',
      currentDisplay: 'UNAVAILABLE (NO AGENT)',
      targetDisplay: '12 ms target',
      status: 'UNAVAILABLE',
      window: 'No OPHR engine',
      timestamp: null,
    },
    {
      id: 'rm-cash-margin',
      label: 'Cash margin usage',
      currentDisplay: 'ACCOUNT NOT CONNECTED',
      targetDisplay: '< 50% of cash',
      status: 'UNAVAILABLE',
      window: 'No private account',
      timestamp: null,
    },
    {
      id: 'rm-dd',
      label: 'Drawdown circuit breaker',
      currentDisplay: 'ACCOUNT NOT CONNECTED',
      targetDisplay: '5% breach',
      status: 'UNAVAILABLE',
      window: 'No private account',
      timestamp: null,
    },
  ];
}

export const useCockpitStore = create<CockpitStore>((set, get) => ({
  selectedSymbol: '',
  symbolSearchQuery: '',
  favoriteSymbols: [],
  recentSymbols: [],
  roadmapPhase: 'PHASE_4',
  dataViewState: 'loading',
  sidebarCollapsed: false,
  isHalted: false,
  riskFreeRateAssumption: 0,

  options: [],
  underlyings: {
    BTC: null,
    ETH: null,
    BTC_CG: null,
    ETH_CG: null,
  },
  bars: {
    BTC: [],
    ETH: [],
  },
  optionHistory: {},
  rvEstimates: {
    BTC: {
      underlying: 'BTC',
      rv: null,
      windowLength: '0 bars',
      samplingInterval: '1h',
      sampleCount: 0,
      annualizationMethod: 'sqrt(8760) (365d x 24h continuous)',
      calculatedAt: null,
      source: 'Binance Spot Klines',
      status: 'UNAVAILABLE',
    },
    ETH: {
      underlying: 'ETH',
      rv: null,
      windowLength: '0 bars',
      samplingInterval: '1h',
      sampleCount: 0,
      annualizationMethod: 'sqrt(8760) (365d x 24h continuous)',
      calculatedAt: null,
      source: 'Binance Spot Klines',
      status: 'UNAVAILABLE',
    },
  },
  orderBook: null,
  publicTrades: [],
  providerHealth: createInitialProviderHealth(),

  surfaceConfig: DEFAULT_SURFACE_CONFIG,
  surfaceBuildMs: null,
  surfaceUpdatedAt: null,
  surfaceGrid: buildMarketSurfaceGrid(DEFAULT_SURFACE_CONFIG, []),

  hypotheticalContracts: [],

  pipelineStages: createInitialPipelineStages(),
  alerts: [],
  auditEvents: [],

  killSwitchDialogOpen: false,
  alertDrawerOpen: false,
  shortcutHelpOpen: false,
  researchMetricsOpen: false,
  surfaceResetNonce: 0,
  searchFocusNonce: 0,
  layout: createDefaultLayout('executive_risk'),

  selectSymbol: (symbol) =>
    set((state) => {
      const nextRecent = symbol
        ? [symbol, ...state.recentSymbols.filter((s) => s !== symbol)].slice(0, 10)
        : state.recentSymbols;
      return {
        selectedSymbol: symbol,
        recentSymbols: nextRecent,
        orderBook: null,
      };
    }),
  toggleFavoriteSymbol: (symbol) =>
    set((state) => {
      if (!symbol) return state;
      const exists = state.favoriteSymbols.includes(symbol);
      return {
        favoriteSymbols: exists
          ? state.favoriteSymbols.filter((s) => s !== symbol)
          : [symbol, ...state.favoriteSymbols].slice(0, 20),
      };
    }),
  setSymbolSearchQuery: (q) => set({ symbolSearchQuery: q }),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  setDataViewState: (dataViewState) => set({ dataViewState }),
  setRoadmapPhase: (roadmapPhase) => set({ roadmapPhase }),
  setRiskFreeRateAssumption: (rate) => set({ riskFreeRateAssumption: rate }),

  ingestInitialOptions: (options) => {
    const state = get();
    if (state.isHalted) return;
    const nowIso = new Date().toISOString();

    // Pick a clean default active liquid BTC near-ATM option if none selected yet
    let nextSelected = state.selectedSymbol;
    if (!nextSelected || !options.some((o) => o.instrumentName === nextSelected)) {
      const liquidBtc = options
        .filter(
          (o) =>
            o.underlying === 'BTC' &&
            o.impliedVolatility !== undefined &&
            o.logMoneyness !== undefined
        )
        .sort(
          (a, b) =>
            Math.abs(a.logMoneyness ?? 1) +
            (a.volumeUsd24h ? -0.05 : 0.2) -
            (Math.abs(b.logMoneyness ?? 1) + (b.volumeUsd24h ? -0.05 : 0.2))
        );
      nextSelected = liquidBtc[0]?.instrumentName ?? options[0]?.instrumentName ?? '';
    }

    const t0 = performance.now();
    const surfaceGrid = buildMarketSurfaceGrid(state.surfaceConfig, options);
    const buildMs = Number((performance.now() - t0).toFixed(2));

    const nextHealth = {
      ...state.providerHealth,
      deribit: {
        ...state.providerHealth.deribit,
        state: 'connected' as ConnectionState,
        lastReceivedAt: nowIso,
        ageMs: 0,
        messageCount: state.providerHealth.deribit.messageCount + 1,
        lastError: null,
      },
    };

    const nextStages = state.pipelineStages.map((st) => {
      if (st.stage === 1) {
        return {
          ...st,
          status: 'LIVE' as const,
          timestamp: nowIso,
          failureReason: null,
        };
      }
      if (st.stage === 2) {
        return {
          ...st,
          status: 'LIVE' as const,
          timestamp: nowIso,
          latencyMs: buildMs,
          failureReason: null,
        };
      }
      return st;
    });

    const initAudit: AuditEvent = {
      id: `AUD-INIT-${Date.now().toString().slice(-4)}`,
      timestamp: nowIso,
      category: 'PROVIDER_EVENT',
      actor: 'Deribit Public REST',
      symbol: 'BTC/ETH',
      summary: `Discovered ${options.length} active non-expired Deribit option contracts`,
      details: 'Read-only public market snapshot validated via Zod.',
      readOnly: true,
    };

    const nextHistory = { ...state.optionHistory };
    for (const o of options) {
      if (o.instrumentName === nextSelected || o.volumeUsd24h) {
        const rvVal = state.rvEstimates[o.underlying]?.rv ?? null;
        const spread =
          o.impliedVolatility !== undefined && rvVal !== null
            ? o.impliedVolatility - rvVal
            : null;
        const pt: OptionObservationPoint = {
          timestampMs: Date.parse(o.timestamp) || Date.now(),
          instrumentName: o.instrumentName,
          markUsd: o.markUsd,
          bidUsd: o.bidUsd,
          askUsd: o.askUsd,
          mark: o.mark,
          bid: o.bid,
          ask: o.ask,
          iv: o.impliedVolatility,
          rv: rvVal,
          ivRvSpread: spread,
        };
        const prevList = nextHistory[o.instrumentName] ?? [];
        nextHistory[o.instrumentName] = [...prevList, pt].slice(-300);
      }
    }

    set({
      options,
      optionHistory: nextHistory,
      selectedSymbol: nextSelected,
      surfaceGrid,
      surfaceBuildMs: buildMs,
      surfaceUpdatedAt: nowIso,
      providerHealth: nextHealth,
      pipelineStages: nextStages,
      dataViewState: computeCombinedViewState(nextHealth, options.length),
      auditEvents: [initAudit, ...state.auditEvents].slice(0, 80),
    });
  },

  ingestDeribitTickerUpdate: (instrumentName, updater, receiveLatencyMs) => {
    get().ingestDeribitTickerBatch([{ instrumentName, updater, receiveLatencyMs }]);
  },

  ingestDeribitTickerBatch: (updates) => {
    if (updates.length === 0) return;
    const state = get();
    if (state.isHalted) return;
    const nowIso = new Date().toISOString();

    let nextOptions: LiveOptionQuote[] | null = null;
    const indexByInstrument = new Map<string, number>();
    for (let i = 0; i < state.options.length; i++) {
      indexByInstrument.set(state.options[i]!.instrumentName, i);
    }

    let nextHistory: Record<string, OptionObservationPoint[]> | null = null;
    let latestLatency = state.providerHealth.deribit.receiveLatencyMs;
    let appliedCount = 0;

    for (const item of updates) {
      const idx = indexByInstrument.get(item.instrumentName);
      if (idx === undefined) continue;
      if (!nextOptions) nextOptions = state.options.slice();
      const prevOpt = nextOptions[idx]!;
      const updatedOpt = item.updater(prevOpt);
      nextOptions[idx] = updatedOpt;
      latestLatency = item.receiveLatencyMs;
      appliedCount += 1;

      const valuesChanged =
        prevOpt.markUsd !== updatedOpt.markUsd ||
        prevOpt.bidUsd !== updatedOpt.bidUsd ||
        prevOpt.askUsd !== updatedOpt.askUsd ||
        prevOpt.impliedVolatility !== updatedOpt.impliedVolatility;

      if (valuesChanged || item.instrumentName === state.selectedSymbol) {
        if (!nextHistory) nextHistory = { ...state.optionHistory };
        const rvVal = state.rvEstimates[updatedOpt.underlying]?.rv ?? null;
        const spread =
          updatedOpt.impliedVolatility !== undefined && rvVal !== null
            ? updatedOpt.impliedVolatility - rvVal
            : null;
        const pt: OptionObservationPoint = {
          timestampMs: Date.parse(updatedOpt.timestamp) || Date.now(),
          instrumentName: updatedOpt.instrumentName,
          markUsd: updatedOpt.markUsd,
          bidUsd: updatedOpt.bidUsd,
          askUsd: updatedOpt.askUsd,
          mark: updatedOpt.mark,
          bid: updatedOpt.bid,
          ask: updatedOpt.ask,
          iv: updatedOpt.impliedVolatility,
          rv: rvVal,
          ivRvSpread: spread,
        };
        const prevList = nextHistory[item.instrumentName] ?? [];
        nextHistory[item.instrumentName] = [...prevList, pt].slice(-300);
      }
    }

    if (!nextOptions || appliedCount === 0) return;

    const nextHealth = {
      ...state.providerHealth,
      deribit: {
        ...state.providerHealth.deribit,
        state: 'connected' as ConnectionState,
        lastReceivedAt: nowIso,
        lastEmittedAt: nowIso,
        ageMs: 0,
        receiveLatencyMs: latestLatency,
        messageCount: state.providerHealth.deribit.messageCount + appliedCount,
        lastError: null,
      },
    };

    set({
      options: nextOptions,
      ...(nextHistory ? { optionHistory: nextHistory } : {}),
      providerHealth: nextHealth,
      dataViewState: 'ready',
    });
  },

  touchProviderHeartbeat: (source) => {
    const state = get();
    if (state.isHalted) return;
    const nowIso = new Date().toISOString();
    const prev = state.providerHealth[source];
    if (prev.state === 'connected' && prev.ageMs !== null && prev.ageMs < 5_000) return;
    set({
      providerHealth: {
        ...state.providerHealth,
        [source]: {
          ...prev,
          state: 'connected',
          lastReceivedAt: nowIso,
          ageMs: 0,
          lastError: null,
        },
      },
    });
  },

  ingestUnderlyingQuote: (quote, receiveLatencyMs) => {
    const state = get();
    if (state.isHalted) return;
    const nowIso = new Date().toISOString();

    const nextUnderlyings = { ...state.underlyings };
    if (quote.source === 'coingecko') {
      if (quote.underlying === 'BTC') nextUnderlyings.BTC_CG = quote;
      else nextUnderlyings.ETH_CG = quote;
    } else if (quote.source === 'binance') {
      if (quote.underlying === 'BTC') nextUnderlyings.BTC = quote;
      else nextUnderlyings.ETH = quote;
    } else {
      // Deribit index fallback if Binance not yet present
      if (quote.underlying === 'BTC' && !nextUnderlyings.BTC) nextUnderlyings.BTC = quote;
      if (quote.underlying === 'ETH' && !nextUnderlyings.ETH) nextUnderlyings.ETH = quote;
    }

    const src = quote.source;
    const prevHealth = state.providerHealth[src];
    const nextHealth = {
      ...state.providerHealth,
      [src]: {
        ...prevHealth,
        state: 'connected' as ConnectionState,
        lastReceivedAt: nowIso,
        lastEmittedAt: quote.timestamp,
        ageMs: 0,
        receiveLatencyMs: receiveLatencyMs ?? prevHealth.receiveLatencyMs,
        messageCount: prevHealth.messageCount + 1,
        lastError: null,
      },
    };

    let nextBars = state.bars;
    // Only update the latest real existing kline close/high/low from Binance spot trades; never invent a new OHLC bar from a single ticker
    if (
      quote.source === 'binance' &&
      quote.price !== undefined &&
      quote.price > 0
    ) {
      const list = state.bars[quote.underlying];
      const last = list[list.length - 1];
      if (
        last &&
        Date.now() <= last.closeTimeMs + 60_000 &&
        last.closePrice !== quote.price
      ) {
        const updatedLast: UnderlyingBar = {
          ...last,
          closePrice: quote.price,
          highPrice: Math.max(last.highPrice, quote.price),
          lowPrice: Math.min(last.lowPrice, quote.price),
        };
        nextBars = {
          ...state.bars,
          [quote.underlying]: [...list.slice(0, -1), updatedLast],
        };
      }
    }

    set({
      underlyings: nextUnderlyings,
      ...(nextBars !== state.bars ? { bars: nextBars } : {}),
      providerHealth: nextHealth,
    });
  },

  ingestUnderlyingBars: (underlying, interval, bars) => {
    const state = get();
    const closes = bars.map((b) => b.closePrice);
    const rvEstimate = computeRealizedVolatilityFromCloses(
      closes,
      interval,
      underlying,
      'Binance Spot Klines'
    );
    set({
      bars: {
        ...state.bars,
        [underlying]: bars,
      },
      rvEstimates: {
        ...state.rvEstimates,
        [underlying]: rvEstimate,
      },
    });
  },

  ingestOrderBook: (book) => {
    const state = get();
    if (state.isHalted) return;
    if (book.instrumentName !== state.selectedSymbol) return;
    set({ orderBook: book });
  },

  ingestPublicTrades: (trades, replace = false) => {
    const state = get();
    if (state.isHalted || trades.length === 0) return;
    if (replace) {
      set({ publicTrades: trades.slice(0, 40) });
      return;
    }
    const seen = new Set<string>();
    const deduped: PublicTradeRecord[] = [];
    for (const item of trades) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        deduped.push(item);
      }
    }
    for (const item of state.publicTrades) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        deduped.push(item);
        if (deduped.length >= 40) break;
      }
    }
    set({ publicTrades: deduped });
  },

  updateProviderStatus: (source, connState, error) => {
    const state = get();
    const prev = state.providerHealth[source];
    const nextHealth = {
      ...state.providerHealth,
      [source]: {
        ...prev,
        state: connState,
        lastError: error === undefined ? prev.lastError : error,
      },
    };

    let nextAlerts = state.alerts;
    if ((connState === 'error' || connState === 'reconnecting') && error) {
      const alert: AlertItem = {
        id: `ALT-${source}-${Date.now().toString().slice(-5)}`,
        severity: connState === 'error' ? 'CRITICAL' : 'WARNING',
        stateLabel: connState === 'error' ? 'BREACH' : 'DEGRADED',
        module: 'diagnostics',
        source: `${source.toUpperCase()} Feed`,
        symbol: 'ALL',
        title: `${source.toUpperCase()} ${connState.toUpperCase()}`,
        message: error,
        timestamp: new Date().toISOString(),
        freshnessMs: prev.ageMs,
        acknowledged: false,
        acknowledgedAt: null,
      };
      nextAlerts = [alert, ...state.alerts].slice(0, 40);
    }

    set({
      providerHealth: nextHealth,
      alerts: nextAlerts,
      dataViewState: state.isHalted
        ? state.dataViewState
        : computeCombinedViewState(nextHealth, state.options.length),
    });
  },

  recordProviderReconnect: (source) => {
    const state = get();
    const prev = state.providerHealth[source];
    set({
      providerHealth: {
        ...state.providerHealth,
        [source]: {
          ...prev,
          reconnectCount: prev.reconnectCount + 1,
        },
      },
    });
  },

  recordProviderValidationError: (source, message) => {
    const state = get();
    const nowIso = new Date().toISOString();
    const prev = state.providerHealth[source];
    const nextHealth = {
      ...state.providerHealth,
      [source]: {
        ...prev,
        validationErrorCount: prev.validationErrorCount + 1,
        lastError: message,
      },
    };
    const audit: AuditEvent = {
      id: `AUD-VAL-${Date.now().toString().slice(-5)}`,
      timestamp: nowIso,
      category: 'VALIDATION_ERROR',
      actor: `${source.toUpperCase()} Zod Validator`,
      symbol: 'FEED',
      summary: `Rejected malformed payload from ${source}`,
      details: message,
      readOnly: true,
    };
    set({
      providerHealth: nextHealth,
      auditEvents: [audit, ...state.auditEvents].slice(0, 80),
    });
  },

  tickFreshnessAges: () => {
    const state = get();
    if (state.isHalted) return;
    const nowMs = Date.now();
    let changed = false;
    const nextHealth = { ...state.providerHealth };

    for (const key of ['deribit', 'binance', 'coingecko'] as const) {
      const h = nextHealth[key];
      if (!h.lastReceivedAt) continue;
      const ageMs = Math.max(0, nowMs - Date.parse(h.lastReceivedAt));
      const isStale = ageMs > h.staleAfterMs;
      const nextState: ConnectionState =
        isStale && h.state === 'connected' ? 'stale' : h.state;
      if (ageMs !== h.ageMs || nextState !== h.state) {
        changed = true;
        nextHealth[key] = {
          ...h,
          ageMs,
          state: nextState,
        };
      }
    }

    if (changed) {
      set({
        providerHealth: nextHealth,
        dataViewState: computeCombinedViewState(nextHealth, state.options.length),
      });
    }
  },

  updateSurfaceConfig: (patch) => {
    const state = get();
    const nextConfig = { ...state.surfaceConfig, ...patch };
    const t0 = performance.now();
    const surfaceGrid = buildMarketSurfaceGrid(nextConfig, state.options);
    const buildMs = Number((performance.now() - t0).toFixed(2));
    set({
      surfaceConfig: nextConfig,
      surfaceGrid,
      surfaceBuildMs: buildMs,
      surfaceUpdatedAt: new Date().toISOString(),
    });
  },

  resetSurfaceView: () =>
    set((state) => {
      const t0 = performance.now();
      const surfaceGrid = buildMarketSurfaceGrid(DEFAULT_SURFACE_CONFIG, state.options);
      const buildMs = Number((performance.now() - t0).toFixed(2));
      return {
        surfaceConfig: DEFAULT_SURFACE_CONFIG,
        surfaceResetNonce: state.surfaceResetNonce + 1,
        surfaceGrid,
        surfaceBuildMs: buildMs,
      };
    }),

  addHypotheticalContract: (contract) => {
    const state = get();
    const id = `HYP-${Date.now().toString().slice(-5)}`;
    const audit: AuditEvent = {
      id: `AUD-HYP-${Date.now().toString().slice(-4)}`,
      timestamp: new Date().toISOString(),
      category: 'STRESS_SCENARIO',
      actor: 'Hypothetical Stress Builder',
      symbol: contract.instrumentName,
      summary: `Added hypothetical ${contract.quantity >= 0 ? '+' : ''}${contract.quantity} ${contract.instrumentName}`,
      details: 'User-entered hypothetical stress test — NOT account margin or live position.',
      readOnly: true,
    };
    set({
      hypotheticalContracts: [...state.hypotheticalContracts, { ...contract, id }],
      auditEvents: [audit, ...state.auditEvents].slice(0, 80),
    });
  },

  removeHypotheticalContract: (id) =>
    set((state) => ({
      hypotheticalContracts: state.hypotheticalContracts.filter((c) => c.id !== id),
    })),

  updateHypotheticalQuantity: (id, quantity) =>
    set((state) => ({
      hypotheticalContracts: state.hypotheticalContracts.map((c) =>
        c.id === id ? { ...c, quantity } : c
      ),
    })),

  acknowledgeAlert: (id) => {
    const state = get();
    const target = state.alerts.find((a) => a.id === id);
    if (!target || target.acknowledged) return;
    const now = new Date().toISOString();
    const audit: AuditEvent = {
      id: `AUD-ACK-${Date.now().toString().slice(-5)}`,
      timestamp: now,
      category: 'ALERT_ACK',
      actor: 'Operator',
      symbol: target.symbol,
      summary: `Acknowledged alert ${target.id}: ${target.title}`,
      details: target.message,
      readOnly: true,
    };
    set({
      alerts: state.alerts.map((a) =>
        a.id === id ? { ...a, acknowledged: true, acknowledgedAt: now } : a
      ),
      auditEvents: [audit, ...state.auditEvents].slice(0, 80),
    });
  },

  acknowledgeAllAlerts: () => {
    const state = get();
    const now = new Date().toISOString();
    set({
      alerts: state.alerts.map((a) =>
        a.acknowledged ? a : { ...a, acknowledged: true, acknowledgedAt: now }
      ),
    });
  },

  addAuditEvent: (event) => {
    const state = get();
    const full: AuditEvent = {
      ...event,
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: new Date().toISOString(),
      readOnly: true,
    };
    set({ auditEvents: [full, ...state.auditEvents].slice(0, 80) });
  },

  setKillSwitchDialogOpen: (open) => set({ killSwitchDialogOpen: open }),

  triggerKillSwitch: (reason) => {
    const state = get();
    const now = new Date().toISOString();
    const haltAlert: AlertItem = {
      id: `ALT-HALT-${Date.now().toString().slice(-3)}`,
      severity: 'CRITICAL',
      stateLabel: 'HALTED',
      module: 'diagnostics',
      source: 'Local Stream Freeze',
      symbol: 'ALL',
      title: 'LOCAL STREAM INGESTION FROZEN (HALTED)',
      message: `Public WebSocket/REST UI ingestion paused locally. Reason: ${reason}. Read-only mode: no live orders exist.`,
      timestamp: now,
      freshnessMs: 0,
      acknowledged: false,
      acknowledgedAt: null,
    };
    const audit: AuditEvent = {
      id: `AUD-HALT-${Date.now().toString().slice(-5)}`,
      timestamp: now,
      category: 'KILL_SWITCH',
      actor: 'Operator (Confirmed)',
      symbol: 'ALL',
      summary: 'Engaged Local Stream Freeze (HALTED)',
      details: `Reason: ${reason}. Read-only mode; zero exchange orders exist.`,
      readOnly: true,
    };
    set({
      isHalted: true,
      killSwitchDialogOpen: false,
      pipelineStages: state.pipelineStages.map((s) =>
        s.stage <= 2
          ? { ...s, status: 'HALTED', failureReason: 'Paused locally by operator' }
          : s
      ),
      alerts: [haltAlert, ...state.alerts].slice(0, 40),
      auditEvents: [audit, ...state.auditEvents].slice(0, 80),
    });
  },

  recoverFromKillSwitch: () => {
    const state = get();
    const now = new Date().toISOString();
    const audit: AuditEvent = {
      id: `AUD-REC-${Date.now().toString().slice(-5)}`,
      timestamp: now,
      category: 'KILL_SWITCH',
      actor: 'Operator',
      symbol: 'ALL',
      summary: 'Resumed Read-Only Public Data Ingestion',
      details: 'Local stream freeze cleared; live public feeds resumed.',
      readOnly: true,
    };
    set({
      isHalted: false,
      pipelineStages: state.pipelineStages.map((s) =>
        s.stage <= 2 ? { ...s, status: 'LIVE', failureReason: null } : s
      ),
      auditEvents: [audit, ...state.auditEvents].slice(0, 80),
    });
  },

  setAlertDrawerOpen: (open) => set({ alertDrawerOpen: open }),
  setShortcutHelpOpen: (open) => set({ shortcutHelpOpen: open }),
  setResearchMetricsOpen: (open) => set({ researchMetricsOpen: open }),
  requestSearchFocus: () =>
    set((state) => ({ searchFocusNonce: state.searchFocusNonce + 1 })),

  hydrateLayoutFromStorage: () => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<WorkspaceLayoutState>;
      if (parsed && parsed.preset && parsed.panelOrder && parsed.tableDensity) {
        set((state) => ({
          layout: {
            ...state.layout,
            ...parsed,
          },
        }));
      }
    } catch {
      // Ignore malformed stored state
    }
  },

  applyLayoutPreset: (preset) =>
    set(() => ({
      layout: persistLayout(createDefaultLayout(preset)),
    })),

  setTableDensity: (density) =>
    set((state) => ({
      layout: persistLayout({ ...state.layout, tableDensity: density }),
    })),

  togglePanelCollapsed: (panelId) =>
    set((state) => ({
      layout: persistLayout({
        ...state.layout,
        collapsedPanels: {
          ...state.layout.collapsedPanels,
          [panelId]: !state.layout.collapsedPanels[panelId],
        },
      }),
    })),

  togglePanelWide: (panelId) =>
    set((state) => ({
      layout: persistLayout({
        ...state.layout,
        widePanels: {
          ...state.layout.widePanels,
          [panelId]: !state.layout.widePanels[panelId],
        },
      }),
    })),

  movePanel: (moduleId, panelId, direction) =>
    set((state) => {
      const list = [
        ...(state.layout.panelOrder[moduleId] ?? DEFAULT_PANEL_ORDERS[moduleId]),
      ];
      const idx = list.indexOf(panelId);
      if (idx === -1) return state;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= list.length) return state;
      const tmp = list[idx]!;
      list[idx] = list[swapIdx]!;
      list[swapIdx] = tmp;
      return {
        layout: persistLayout({
          ...state.layout,
          panelOrder: {
            ...state.layout.panelOrder,
            [moduleId]: list,
          },
        }),
      };
    }),

  restoreAllPanels: (moduleId) =>
    set((state) => {
      const nextCollapsed = { ...state.layout.collapsedPanels };
      for (const id of DEFAULT_PANEL_ORDERS[moduleId]) {
        delete nextCollapsed[id];
      }
      return {
        layout: persistLayout({
          ...state.layout,
          collapsedPanels: nextCollapsed,
        }),
      };
    }),

  resetWorkspaceLayout: () =>
    set(() => ({
      layout: persistLayout(createDefaultLayout('executive_risk')),
    })),

  updateChartSettings: (patch) =>
    set((state) => ({
      layout: persistLayout({
        ...state.layout,
        ...patch,
      }),
    })),
}));
