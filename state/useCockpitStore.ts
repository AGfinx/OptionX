'use client';

import { create } from 'zustand';
import {
  buildSurfaceGrid,
  computeStressMatrix,
  deriveCalibrationStatus,
  reconcilePnlAttribution,
} from '@/lib/calculations';
import {
  BASE_TIMESTAMP,
  INITIAL_ALERTS,
  INITIAL_AUDIT_EVENTS,
  INITIAL_HR_AGENT,
  INITIAL_NINE_REFERENCES,
  INITIAL_OP_AGENT,
  INITIAL_OPPORTUNITIES,
  INITIAL_PIPELINE_STAGES,
  INITIAL_PNL_ATTRIBUTION,
  INITIAL_RESEARCH_METRICS,
  INITIAL_RISK,
  INITIAL_STRADDLES,
  INITIAL_TELEMETRY,
} from '@/lib/mock/seedData';
import type {
  AlertItem,
  ArbitrageOpportunity,
  AuditEvent,
  CalibrationStatus,
  DataViewState,
  HrAgentState,
  LayoutPresetId,
  ModuleId,
  OpAgentState,
  PipelineStage,
  PnlAttribution,
  ReferenceContract,
  ReferenceStatus,
  ResearchMetric,
  RiskSnapshot,
  RoadmapPhaseId,
  StraddlePosition,
  SurfaceConfig,
  SurfaceGridData,
  TableDensity,
  TelemetrySnapshot,
  WorkspaceLayoutState,
} from '@/lib/schemas/cockpit';

const LAYOUT_STORAGE_KEY = 'hyperiv.cockpit.display.v1';

export const DEFAULT_PANEL_ORDERS: Record<ModuleId, string[]> = {
  dashboard: ['summary-cards', 'greeks-strip', 'straddles-table', 'instrument-workbench', 'agent-signals', 'dashboard-alerts'],
  hyperiv: ['surface-3d', 'reference-set', 'surface-verification'],
  ophr: ['op-agent', 'hr-agent', 'pnl-attribution'],
  pricing: ['pricing-matrix', 'opportunity-screener'],
  risk: ['margin-formulas', 'stress-matrix', 'circuit-breaker-card'],
  diagnostics: ['infra-telemetry', 'six-stage-pipeline', 'roadmap-phases', 'audit-log'],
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
    description: 'Prioritizes margin thresholds, drawdown alerts, PnL attribution, and portfolio straddles',
    collapsedPanels: {},
    widePanels: {
      'straddles-table': true,
      'stress-matrix': true,
      'pnl-attribution': true,
    },
    tableDensity: 'standard',
    panelOrder: {
      ...DEFAULT_PANEL_ORDERS,
      dashboard: ['summary-cards', 'greeks-strip', 'dashboard-alerts', 'straddles-table', 'instrument-workbench', 'agent-signals'],
    },
  },
  volatility_research: {
    label: 'Volatility Research',
    description: 'Highlights 3D HyperIV surface, 9-reference embedding, verification diagnostics, and pricing models',
    collapsedPanels: {},
    widePanels: {
      'surface-3d': true,
      'pricing-matrix': true,
      'instrument-workbench': true,
    },
    tableDensity: 'compact',
    panelOrder: {
      ...DEFAULT_PANEL_ORDERS,
      dashboard: ['summary-cards', 'instrument-workbench', 'straddles-table', 'greeks-strip', 'agent-signals', 'dashboard-alerts'],
    },
  },
  execution_monitor: {
    label: 'Execution Monitor',
    description: 'Focuses on dense straddle rows, HR/OP agent routing, 6-stage pipeline, and telemetry health',
    collapsedPanels: {},
    widePanels: {
      'straddles-table': true,
      'six-stage-pipeline': true,
      'opportunity-screener': true,
    },
    tableDensity: 'compact',
    panelOrder: {
      ...DEFAULT_PANEL_ORDERS,
      dashboard: ['greeks-strip', 'straddles-table', 'agent-signals', 'instrument-workbench', 'summary-cards', 'dashboard-alerts'],
    },
  },
};

export function createDefaultLayout(preset: LayoutPresetId = 'executive_risk'): WorkspaceLayoutState {
  const config = PRESET_LAYOUTS[preset];
  return {
    preset,
    panelOrder: structuredClone(config.panelOrder),
    collapsedPanels: { ...config.collapsedPanels },
    widePanels: { ...config.widePanels },
    tableDensity: config.tableDensity,
    chartRange: '1D',
    chartPreset: 'Default',
    showRvSeries: true,
    showSpreadOverlay: true,
    normalizeSeries: false,
    savedLocallyAt: null,
  };
}

export type SimulatedActionType =
  | 'INSPECT_SPREAD'
  | 'SIMULATE_HEDGE'
  | 'OPEN_STRESS_TEST'
  | 'PREPARE_RESEARCH_TICKET'
  | 'PAUSE_SIMULATED_STRATEGY';

export type CockpitStore = {
  // Core selection & simulation controls
  selectedSymbol: string;
  symbolSearchQuery: string;
  roadmapPhase: RoadmapPhaseId;
  dataViewState: DataViewState;
  sidebarCollapsed: boolean;
  isHalted: boolean;
  lastSequence: number;
  streamTickStep: number;

  // Domain entities
  straddles: StraddlePosition[];
  references: ReferenceContract[];
  surfaceConfig: SurfaceConfig;
  surfaceStatus: CalibrationStatus;
  surfaceFreshnessMs: number;
  surfaceCpuMs: number;
  surfaceModelVersion: string;
  surfaceCalibrationTimestamp: string;
  injectButterflyViolation: boolean;
  surfaceGrid: SurfaceGridData;
  telemetry: TelemetrySnapshot;
  risk: RiskSnapshot;
  opAgent: OpAgentState;
  hrAgent: HrAgentState;
  pnlAttribution: PnlAttribution;
  opportunities: ArbitrageOpportunity[];
  pipelineStages: PipelineStage[];
  alerts: AlertItem[];
  auditEvents: AuditEvent[];
  researchMetrics: ResearchMetric[];

  // UI overlays & modals
  killSwitchDialogOpen: boolean;
  alertDrawerOpen: boolean;
  shortcutHelpOpen: boolean;
  researchMetricsOpen: boolean;
  actionModal: {
    open: boolean;
    actionType: SimulatedActionType;
    symbol: string;
    note?: string;
  };
  surfaceResetNonce: number;
  searchFocusNonce: number;

  // Persistent display layout
  layout: WorkspaceLayoutState;

  // Actions
  selectSymbol: (symbol: string) => void;
  setSymbolSearchQuery: (q: string) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setDataViewState: (state: DataViewState) => void;
  setRoadmapPhase: (phase: RoadmapPhaseId) => void;
  applyTelemetryEnvelope: (payload: Partial<TelemetrySnapshot>, sequence: number) => void;
  applyMarketTick: (payload: {
    btcSpotDeltaPct: number;
    ethSpotDeltaPct: number;
    ivJitter: number;
    rvJitter: number;
    seedStep: number;
  }) => void;

  // Surface controls
  updateSurfaceConfig: (patch: Partial<SurfaceConfig>) => void;
  resetSurfaceView: () => void;
  setReferenceStatus: (index: number, status: ReferenceStatus) => void;
  restoreAllReferences: () => void;
  toggleButterflyViolation: () => void;

  // OPHR controls
  setHrPolicy: (policy: HrAgentState['activePolicy']) => void;
  setHrRiskAversion: (lambda: number) => void;

  // Risk controls
  simulateDrawdownBreach: () => void;
  clearSimulatedBreach: () => void;

  // Alerts & Audit
  acknowledgeAlert: (id: string) => void;
  acknowledgeAllAlerts: () => void;
  triggerSimulatedDislocationAlert: (symbol?: string) => void;
  addAuditEvent: (event: Omit<AuditEvent, 'id' | 'timestamp' | 'simulationOnly'>) => void;

  // Kill Switch
  setKillSwitchDialogOpen: (open: boolean) => void;
  triggerKillSwitch: (reason: string) => void;
  recoverFromKillSwitch: () => void;

  // Overlays & Action checklist
  setAlertDrawerOpen: (open: boolean) => void;
  setShortcutHelpOpen: (open: boolean) => void;
  setResearchMetricsOpen: (open: boolean) => void;
  openSimulatedAction: (actionType: SimulatedActionType, symbol?: string) => void;
  closeSimulatedAction: () => void;
  confirmSimulatedAction: (note: string) => void;
  requestSearchFocus: () => void;

  // Layout persistence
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

const DEFAULT_SURFACE_CONFIG: SurfaceConfig = {
  kMin: -0.35,
  kMax: 0.35,
  tMin: 0.02,
  tMax: 0.85,
  wireframe: true,
  showReferences: true,
  opacity: 0.86,
  interpolation: 'SURFACE_NET',
};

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

export const useCockpitStore = create<CockpitStore>((set, get) => ({
  selectedSymbol: 'BTC-30DEC26-100K',
  symbolSearchQuery: '',
  roadmapPhase: 'PHASE_4',
  dataViewState: 'ready',
  sidebarCollapsed: false,
  isHalted: false,
  lastSequence: 1,
  streamTickStep: 0,

  straddles: INITIAL_STRADDLES,
  references: INITIAL_NINE_REFERENCES,
  surfaceConfig: DEFAULT_SURFACE_CONFIG,
  surfaceStatus: '9/9 REFERENCES',
  surfaceFreshnessMs: 145,
  surfaceCpuMs: 1.42,
  surfaceModelVersion: 'hyperiv-set9-v3.2.0',
  surfaceCalibrationTimestamp: BASE_TIMESTAMP,
  injectButterflyViolation: false,
  surfaceGrid: buildSurfaceGrid(DEFAULT_SURFACE_CONFIG, INITIAL_NINE_REFERENCES, 0, false),
  telemetry: INITIAL_TELEMETRY,
  risk: INITIAL_RISK,
  opAgent: INITIAL_OP_AGENT,
  hrAgent: INITIAL_HR_AGENT,
  pnlAttribution: INITIAL_PNL_ATTRIBUTION,
  opportunities: INITIAL_OPPORTUNITIES,
  pipelineStages: INITIAL_PIPELINE_STAGES,
  alerts: INITIAL_ALERTS,
  auditEvents: INITIAL_AUDIT_EVENTS,
  researchMetrics: INITIAL_RESEARCH_METRICS,

  killSwitchDialogOpen: false,
  alertDrawerOpen: false,
  shortcutHelpOpen: false,
  researchMetricsOpen: false,
  actionModal: {
    open: false,
    actionType: 'SIMULATE_HEDGE',
    symbol: 'BTC-30DEC26-100K',
  },
  surfaceResetNonce: 0,
  searchFocusNonce: 0,

  layout: createDefaultLayout('executive_risk'),

  selectSymbol: (symbol) => set({ selectedSymbol: symbol }),
  setSymbolSearchQuery: (q) => set({ symbolSearchQuery: q }),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),

  setDataViewState: (viewState) => {
    const state = get();
    let connectionState = state.telemetry.connectionState;
    let surfaceStatus = deriveCalibrationStatus(state.references, viewState === 'stale');

    if (viewState === 'disconnected') {
      connectionState = 'disconnected';
    } else if (viewState === 'stale') {
      connectionState = 'degraded';
      surfaceStatus = 'STALE';
    } else if (viewState === 'ready') {
      connectionState = 'connected';
    }

    set({
      dataViewState: viewState,
      surfaceStatus,
      surfaceFreshnessMs: viewState === 'stale' ? 4850 : 145,
      telemetry: {
        ...state.telemetry,
        connectionState,
        deribitFeed: viewState === 'disconnected' ? 'disconnected' : viewState === 'stale' ? 'degraded' : 'connected',
        cboeFeed: viewState === 'disconnected' ? 'disconnected' : 'connected',
        perpFeed: viewState === 'disconnected' ? 'disconnected' : 'connected',
        staleDurationMs: viewState === 'stale' ? 4850 : 0,
      },
    });
  },

  setRoadmapPhase: (phase) => {
    const state = get();
    const nextAudit: AuditEvent = {
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: new Date().toISOString(),
      category: 'ROADMAP_CHANGE',
      actor: 'Desk Operator',
      symbol: 'PORTFOLIO',
      summary: `Switched simulation roadmap context to ${phase}`,
      details: 'Updated product roadmap demonstration envelope without changing live state.',
      simulationOnly: true,
    };
    set({
      roadmapPhase: phase,
      auditEvents: [nextAudit, ...state.auditEvents].slice(0, 60),
    });
  },

  applyTelemetryEnvelope: (payload, sequence) => {
    const state = get();
    if (state.dataViewState !== 'ready' || state.isHalted) return;
    set({
      lastSequence: sequence,
      surfaceCpuMs: payload.hyperIvLatencyMs ?? state.surfaceCpuMs,
      telemetry: {
        ...state.telemetry,
        ...payload,
      },
      pipelineStages: state.pipelineStages.map((stage) => {
        if (stage.stage === 2 && payload.hyperIvLatencyMs !== undefined) {
          return { ...stage, latencyMs: payload.hyperIvLatencyMs, timestamp: new Date().toISOString() };
        }
        if (stage.stage === 4 && payload.ophrLatencyMs !== undefined) {
          return {
            ...stage,
            latencyMs: Number((payload.ophrLatencyMs * 0.56).toFixed(2)),
            timestamp: new Date().toISOString(),
          };
        }
        return { ...stage, timestamp: new Date().toISOString() };
      }),
    });
  },

  applyMarketTick: (payload) => {
    const state = get();
    if (state.dataViewState !== 'ready' || state.isHalted) return;

    const updatedStraddles = state.straddles.map((pos) => {
      const spotMult = pos.underlying === 'BTC' ? 1 + payload.btcSpotDeltaPct : 1 + payload.ethSpotDeltaPct;
      const newForward = Number((pos.forwardPrice * spotMult).toFixed(2));
      const newIv = Number(Math.max(0.28, pos.iv + payload.ivJitter).toFixed(4));
      const newRv = Number(Math.max(0.24, pos.rv + payload.rvJitter).toFixed(4));
      const newSpread = Number((newIv - pos.predictedRv).toFixed(4));
      const pnlDelta = Math.round(pos.theta * 0.02 + (pos.iv - newIv) * pos.vega * 0.4);

      return {
        ...pos,
        forwardPrice: newForward,
        iv: newIv,
        rv: newRv,
        ivRvSpread: newSpread,
        dailyPnlUsd: pos.dailyPnlUsd + pnlDelta,
      };
    });

    const totalDaily = updatedStraddles.reduce((acc, p) => acc + p.dailyPnlUsd, 0);
    const totalGamma = updatedStraddles.reduce((acc, p) => acc + p.gammaPnlUsd, 0);
    const stress = computeStressMatrix(
      updatedStraddles,
      state.risk.portfolioNetValue,
      state.risk.contingencyMargin
    );
    const maintenanceMargin = Math.abs(stress.maxLossUsd) + state.risk.contingencyMargin;
    const cashMarginRatio = maintenanceMargin / state.risk.cashAvailable;

    const nowIso = new Date().toISOString();
    const nextReferences = state.references.map((ref) => ({
      ...ref,
      iv: Number(Math.max(0.3, ref.iv + payload.ivJitter * 0.5).toFixed(4)),
      ageMs: ref.status === 'PRESENT' ? 85 + ((payload.seedStep * 17 + ref.index * 23) % 160) : ref.ageMs,
    }));

    set({
      streamTickStep: payload.seedStep,
      straddles: updatedStraddles,
      references: nextReferences,
      surfaceCalibrationTimestamp: nowIso,
      surfaceGrid: buildSurfaceGrid(
        state.surfaceConfig,
        nextReferences,
        payload.seedStep * 0.15,
        state.injectButterflyViolation
      ),
      pnlAttribution: reconcilePnlAttribution({
        ...state.pnlAttribution,
        realizedGamma: state.pnlAttribution.realizedGamma + Math.round((payload.seedStep % 3 - 1) * 45),
        unrealizedGamma: totalGamma,
      }),
      risk: {
        ...state.risk,
        dailyPnl: totalDaily,
        unrealizedGammaPnl: totalGamma,
        maintenanceMargin,
        cashMarginRatio,
        maximumLoss: stress.maxLossUsd,
        maxLossScenarioLabel: `Spot ${stress.maxLossPriceShock > 0 ? '+' : ''}${stress.maxLossPriceShock}% / Vol ${stress.maxLossVolShock > 0 ? '+' : ''}${stress.maxLossVolShock}%`,
        lastUpdated: nowIso,
      },
    });
  },

  updateSurfaceConfig: (patch) => {
    const state = get();
    const nextConfig = { ...state.surfaceConfig, ...patch };
    set({
      surfaceConfig: nextConfig,
      surfaceGrid: buildSurfaceGrid(
        nextConfig,
        state.references,
        state.streamTickStep * 0.15,
        state.injectButterflyViolation
      ),
    });
  },

  resetSurfaceView: () =>
    set((state) => ({
      surfaceConfig: DEFAULT_SURFACE_CONFIG,
      surfaceResetNonce: state.surfaceResetNonce + 1,
      surfaceGrid: buildSurfaceGrid(
        DEFAULT_SURFACE_CONFIG,
        state.references,
        state.streamTickStep * 0.15,
        state.injectButterflyViolation
      ),
    })),

  setReferenceStatus: (index, status) => {
    const state = get();
    const nextRefs = state.references.map((r) =>
      r.index === index
        ? {
            ...r,
            status,
            ageMs: status === 'STALE' ? 3800 : status === 'PRESENT' ? 120 : r.ageMs,
          }
        : r
    );
    const nextStatus = deriveCalibrationStatus(nextRefs, state.dataViewState === 'stale');
    set({
      references: nextRefs,
      surfaceStatus: nextStatus,
      surfaceGrid: buildSurfaceGrid(
        state.surfaceConfig,
        nextRefs,
        state.streamTickStep * 0.15,
        state.injectButterflyViolation
      ),
    });
  },

  restoreAllReferences: () => {
    const state = get();
    const nextRefs = state.references.map((r) => ({
      ...r,
      status: 'PRESENT' as const,
      ageMs: 110 + r.index * 14,
    }));
    set({
      references: nextRefs,
      surfaceStatus: deriveCalibrationStatus(nextRefs, state.dataViewState === 'stale'),
      surfaceGrid: buildSurfaceGrid(
        state.surfaceConfig,
        nextRefs,
        state.streamTickStep * 0.15,
        state.injectButterflyViolation
      ),
    });
  },

  toggleButterflyViolation: () => {
    const state = get();
    const nextFlag = !state.injectButterflyViolation;
    set({
      injectButterflyViolation: nextFlag,
      surfaceGrid: buildSurfaceGrid(
        state.surfaceConfig,
        state.references,
        state.streamTickStep * 0.15,
        nextFlag
      ),
    });
  },

  setHrPolicy: (policy) => {
    const state = get();
    const nextAudit: AuditEvent = {
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: new Date().toISOString(),
      category: 'SIM_HEDGE',
      actor: 'HR-Agent Config',
      symbol: state.selectedSymbol,
      summary: `Switched HR-Agent hedging policy to ${policy}`,
      details: `1-step TD router selected ${policy} from 30 candidate models (simulation only).`,
      simulationOnly: true,
    };
    set({
      hrAgent: {
        ...state.hrAgent,
        activePolicy: policy,
        lastDecisionTimestamp: new Date().toISOString(),
      },
      auditEvents: [nextAudit, ...state.auditEvents].slice(0, 60),
    });
  },

  setHrRiskAversion: (lambda) =>
    set((state) => ({
      hrAgent: {
        ...state.hrAgent,
        riskAversionLambda: lambda,
      },
    })),

  simulateDrawdownBreach: () => {
    const state = get();
    const now = new Date().toISOString();
    const breachAlert: AlertItem = {
      id: `ALT-${Date.now().toString().slice(-4)}`,
      severity: 'CRITICAL',
      stateLabel: 'BREACH',
      module: 'risk',
      source: 'Drawdown Circuit Monitor',
      symbol: state.selectedSymbol,
      title: 'Simulated 5.34% Drawdown Breach (>5.0% Threshold)',
      message:
        'Simulated intraday portfolio drawdown reached 5.34%, triggering automated de-leveraging review.',
      timestamp: now,
      freshnessMs: 42,
      acknowledged: false,
      acknowledgedAt: null,
    };
    const nextAudit: AuditEvent = {
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: now,
      category: 'RISK_EVENT',
      actor: 'Risk Simulator',
      symbol: 'PORTFOLIO',
      summary: 'Simulated 5.34% drawdown breach triggered',
      details: 'Exceeds 5.00% drawdown circuit-breaker threshold (simulation only).',
      simulationOnly: true,
    };
    set({
      risk: {
        ...state.risk,
        drawdown: 0.0534,
        thresholdState: 'breach',
        triggerReason: 'Simulated drawdown 5.34% exceeded 5.00% circuit threshold',
        lastUpdated: now,
      },
      alerts: [breachAlert, ...state.alerts],
      auditEvents: [nextAudit, ...state.auditEvents].slice(0, 60),
    });
  },

  clearSimulatedBreach: () => {
    const state = get();
    const now = new Date().toISOString();
    set({
      risk: {
        ...state.risk,
        drawdown: 0.0124,
        thresholdState: state.isHalted ? 'halted' : 'normal',
        triggerReason: state.isHalted
          ? 'System HALTED via Master Kill Switch'
          : 'Within strict 50% cash-margin & 5% drawdown envelopes',
        lastUpdated: now,
      },
    });
  },

  acknowledgeAlert: (id) => {
    const state = get();
    const target = state.alerts.find((a) => a.id === id);
    if (!target || target.acknowledged) return;
    const now = new Date().toISOString();
    const audit: AuditEvent = {
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: now,
      category: 'ALERT_ACK',
      actor: 'Desk Operator',
      symbol: target.symbol,
      summary: `Acknowledged alert ${target.id}: ${target.title}`,
      details: `Source: ${target.source} | Severity: ${target.severity}`,
      simulationOnly: true,
    };
    set({
      alerts: state.alerts.map((a) =>
        a.id === id ? { ...a, acknowledged: true, acknowledgedAt: now } : a
      ),
      auditEvents: [audit, ...state.auditEvents].slice(0, 60),
    });
  },

  acknowledgeAllAlerts: () => {
    const state = get();
    const unacked = state.alerts.filter((a) => !a.acknowledged);
    if (unacked.length === 0) return;
    const now = new Date().toISOString();
    const audit: AuditEvent = {
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: now,
      category: 'ALERT_ACK',
      actor: 'Desk Operator',
      symbol: 'PORTFOLIO',
      summary: `Acknowledged ${unacked.length} active alerts`,
      details: 'Bulk acknowledgement retained in simulated audit trail.',
      simulationOnly: true,
    };
    set({
      alerts: state.alerts.map((a) =>
        a.acknowledged ? a : { ...a, acknowledged: true, acknowledgedAt: now }
      ),
      auditEvents: [audit, ...state.auditEvents].slice(0, 60),
    });
  },

  triggerSimulatedDislocationAlert: (symbol) => {
    const state = get();
    const sym = symbol ?? state.selectedSymbol;
    const now = new Date().toISOString();
    const newAlert: AlertItem = {
      id: `ALT-${Date.now().toString().slice(-4)}`,
      severity: 'WARNING',
      stateLabel: 'DEGRADED',
      module: 'pricing',
      source: 'OP-Agent / Dislocation Scanner',
      symbol: sym,
      title: `Simulated Vol Dislocation Detected on ${sym}`,
      message:
        'IV/RV spread widened beyond transaction-cost + slippage threshold. Inspect HyperIV surface and model comparison.',
      timestamp: now,
      freshnessMs: 65,
      acknowledged: false,
      acknowledgedAt: null,
    };
    set({
      alerts: [newAlert, ...state.alerts],
      alertDrawerOpen: true,
    });
  },

  addAuditEvent: (event) => {
    const state = get();
    const full: AuditEvent = {
      ...event,
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: new Date().toISOString(),
      simulationOnly: true,
    };
    set({
      auditEvents: [full, ...state.auditEvents].slice(0, 60),
    });
  },

  setKillSwitchDialogOpen: (open) => set({ killSwitchDialogOpen: open }),

  triggerKillSwitch: (reason) => {
    const state = get();
    const now = new Date().toISOString();
    const haltAlert: AlertItem = {
      id: `ALT-HALT-${Date.now().toString().slice(-3)}`,
      severity: 'CRITICAL',
      stateLabel: 'HALTED',
      module: 'risk',
      source: 'Master Circuit Breaker',
      symbol: 'ALL',
      title: 'MASTER CIRCUIT BREAKER ENGAGED — SYSTEM HALTED',
      message: `Simulated execution pipelines frozen. Reason: ${reason}. Use Demo Recovery to resume simulation.`,
      timestamp: now,
      freshnessMs: 0,
      acknowledged: false,
      acknowledgedAt: null,
    };
    const audit: AuditEvent = {
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: now,
      category: 'KILL_SWITCH',
      actor: 'Desk Operator (Confirmed)',
      symbol: 'ALL',
      summary: 'Engaged Master Circuit Breaker (HALTED)',
      details: `Reason: ${reason}. All simulated OPHR routing and action checklists blocked.`,
      simulationOnly: true,
    };
    set({
      isHalted: true,
      killSwitchDialogOpen: false,
      risk: {
        ...state.risk,
        thresholdState: 'halted',
        triggerReason: reason,
        lastUpdated: now,
      },
      telemetry: {
        ...state.telemetry,
        cppRustEngineStatus: 'HALTED',
      },
      pipelineStages: state.pipelineStages.map((s) =>
        s.stage >= 3 ? { ...s, status: 'HALTED', failureReason: 'Master circuit breaker HALTED' } : s
      ),
      alerts: [haltAlert, ...state.alerts],
      auditEvents: [audit, ...state.auditEvents].slice(0, 60),
    });
  },

  recoverFromKillSwitch: () => {
    const state = get();
    const now = new Date().toISOString();
    const audit: AuditEvent = {
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: now,
      category: 'KILL_SWITCH',
      actor: 'Desk Operator (Demo Recovery)',
      symbol: 'ALL',
      summary: 'Recovered simulation state from HALTED to NORMAL',
      details: 'Demo recovery executed; simulated streams and OPHR pipeline restored.',
      simulationOnly: true,
    };
    set({
      isHalted: false,
      risk: {
        ...state.risk,
        thresholdState: state.risk.drawdown >= 0.05 ? 'breach' : 'normal',
        triggerReason: 'Demo recovery completed — within simulation thresholds',
        lastUpdated: now,
      },
      telemetry: {
        ...state.telemetry,
        cppRustEngineStatus: 'NORMAL',
      },
      pipelineStages: state.pipelineStages.map((s) => ({
        ...s,
        status: 'NORMAL',
        failureReason: null,
      })),
      auditEvents: [audit, ...state.auditEvents].slice(0, 60),
    });
  },

  setAlertDrawerOpen: (open) => set({ alertDrawerOpen: open }),
  setShortcutHelpOpen: (open) => set({ shortcutHelpOpen: open }),
  setResearchMetricsOpen: (open) => set({ researchMetricsOpen: open }),

  openSimulatedAction: (actionType, symbol) =>
    set((state) => ({
      actionModal: {
        open: true,
        actionType,
        symbol: symbol ?? state.selectedSymbol,
      },
    })),

  closeSimulatedAction: () =>
    set((state) => ({
      actionModal: { ...state.actionModal, open: false },
    })),

  confirmSimulatedAction: (note) => {
    const state = get();
    const { actionType, symbol } = state.actionModal;
    const now = new Date().toISOString();
    const categoryMap: Record<SimulatedActionType, AuditEvent['category']> = {
      INSPECT_SPREAD: 'RESEARCH_TICKET',
      SIMULATE_HEDGE: 'SIM_HEDGE',
      OPEN_STRESS_TEST: 'RISK_EVENT',
      PREPARE_RESEARCH_TICKET: 'RESEARCH_TICKET',
      PAUSE_SIMULATED_STRATEGY: 'STRATEGY_PAUSE',
    };

    const nextStraddles =
      actionType === 'PAUSE_SIMULATED_STRATEGY'
        ? state.straddles.map((s) =>
            s.symbol === symbol
              ? { ...s, status: s.status === 'PAUSED' ? ('ACTIVE' as const) : ('PAUSED' as const) }
              : s
          )
        : state.straddles;

    const nextHedges =
      actionType === 'SIMULATE_HEDGE'
        ? [
            {
              id: `HR-${Date.now().toString().slice(-4)}`,
              timestamp: now,
              instrument: symbol,
              perpSymbol: symbol.startsWith('ETH') ? 'ETH-PERPETUAL' : 'BTC-PERPETUAL',
              deltaBefore:
                state.straddles.find((s) => s.symbol === symbol)?.delta ?? state.hrAgent.currentDelta,
              deltaAfter: 0.0,
              hedgeQty: Number(
                (-(state.straddles.find((s) => s.symbol === symbol)?.delta ?? -0.042)).toFixed(3)
              ),
              execPrice: symbol.startsWith('ETH') ? 3565.0 : 99420.0,
              slippageBps: 0.8,
              policy: state.hrAgent.activePolicy,
              simulated: true as const,
            },
            ...state.hrAgent.hedgeExecutions,
          ].slice(0, 12)
        : state.hrAgent.hedgeExecutions;

    const audit: AuditEvent = {
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: now,
      category: categoryMap[actionType],
      actor: 'Desk Operator (Simulated)',
      symbol,
      summary: `${actionType.replaceAll('_', ' ')} confirmed for ${symbol} (NO LIVE ORDER)`,
      details:
        note.trim().length > 0
          ? `${note} — Simulation-only checklist verified; zero exchange order transmitted.`
          : 'Simulation-only checklist verified; zero exchange order transmitted.',
      simulationOnly: true,
    };

    set({
      straddles: nextStraddles,
      hrAgent: {
        ...state.hrAgent,
        hedgeExecutions: nextHedges,
        lastDecisionTimestamp: now,
      },
      actionModal: { ...state.actionModal, open: false },
      auditEvents: [audit, ...state.auditEvents].slice(0, 60),
    });
  },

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

  applyLayoutPreset: (preset) => {
    const state = get();
    const nextLayout = persistLayout(createDefaultLayout(preset));
    const audit: AuditEvent = {
      id: `AUD-${Date.now().toString().slice(-5)}`,
      timestamp: new Date().toISOString(),
      category: 'LAYOUT_CHANGE',
      actor: 'Desk Operator',
      symbol: 'WORKSPACE',
      summary: `Applied saved demo layout: ${PRESET_LAYOUTS[preset].label}`,
      details: 'Non-destructive UI display settings persisted locally.',
      simulationOnly: true,
    };
    set({
      layout: nextLayout,
      auditEvents: [audit, ...state.auditEvents].slice(0, 60),
    });
  },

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
      const list = [...(state.layout.panelOrder[moduleId] ?? DEFAULT_PANEL_ORDERS[moduleId])];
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
