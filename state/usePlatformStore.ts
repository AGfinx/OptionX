'use client';

import { create } from 'zustand';
import type {
  AccountRecord,
  AuditEventRecord,
  FillRecord,
  OperatingMode,
  OrderPreviewResponse,
  OrderRecord,
  OrganizationRecord,
  PlatformFeatureFlags,
  PositionRecord,
  ReconciliationReport,
  RiskLimitsConfig,
  StrategyRecord,
  StrategyState,
  UserRole,
} from '@/server/types/domain';

export type ClientSession = {
  sessionId: string;
  userId: string;
  orgId: string;
  role: UserRole;
  email: string;
  displayName: string;
  mfaVerified: boolean;
  expiresAt: string;
};

export type OrderSubmitPayload = {
  idempotencyKey: string;
  clientOrderId?: string;
  strategyId: string;
  strategyTag?: string;
  instrument: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  orderType: 'LIMIT' | 'MARKET' | 'STOP';
  limitPrice?: number;
  stopPrice?: number;
  timeInForce: 'GTC' | 'IOC' | 'FOK';
  reduceOnly?: boolean;
  marketContext?: {
    bid?: number;
    ask?: number;
    markUsd?: number;
    spotPrice?: number;
    tickSize?: number;
    dataAgeMs?: number;
    exchangeConnected?: boolean;
    instrumentActive?: boolean;
    delta?: number;
    gamma?: number;
    theta?: number;
    vega?: number;
  };
};

export type OrderTicketPrefill = {
  instrument?: string;
  side?: 'BUY' | 'SELL';
  quantity?: number;
  orderType?: 'MARKET' | 'LIMIT' | 'STOP';
  reduceOnly?: boolean;
  strategyTag?: string;
  nonce: number;
};

type PlatformStore = {
  authenticated: boolean;
  session: ClientSession | null;
  organization: OrganizationRecord | null;
  operatingMode: OperatingMode;
  modeLabel: string;
  haltReason: string | null;
  featureFlags: PlatformFeatureFlags;

  orders: OrderRecord[];
  account: AccountRecord | null;
  positions: PositionRecord[];
  fills: FillRecord[];
  riskLimits: RiskLimitsConfig | null;
  reconciliationReports: ReconciliationReport[];
  strategies: StrategyRecord[];
  serverAuditEvents: AuditEventRecord[];
  auditChainValid: boolean | null;
  lastBackendSyncAt: string | null;

  authModalOpen: boolean;
  lastApiError: string | null;
  orderPrefill: OrderTicketPrefill | null;

  setAuthModalOpen: (open: boolean) => void;
  clearApiError: () => void;
  setOrderPrefill: (prefill: Omit<OrderTicketPrefill, 'nonce'> | null) => void;

  refreshSessionAndMode: () => Promise<void>;
  refreshWorkspaceBackend: (options?: { evaluateOpen?: boolean }) => Promise<void>;
  applyModeSnapshot: (snap: {
    operatingMode: OperatingMode;
    modeLabel: string;
    featureFlags: PlatformFeatureFlags;
    haltReason: string | null;
  }) => void;
  upsertOrderFromSse: (order: OrderRecord) => void;

  login: (email: string, password: string) => Promise<boolean>;
  verifyMfa: (code: string) => Promise<boolean>;
  logout: () => Promise<void>;
  switchMode: (
    nextMode: OperatingMode,
    options?: { enableControlledLiveFlag?: boolean; reason?: string }
  ) => Promise<boolean>;
  haltSystemServer: (reason: string) => Promise<boolean>;

  previewOrderToBackend: (
    payload: OrderSubmitPayload
  ) => Promise<{ preview?: OrderPreviewResponse; error?: string }>;
  submitOrderToBackend: (
    payload: OrderSubmitPayload
  ) => Promise<{ order?: OrderRecord; error?: string; code?: string }>;
  approveOrder: (orderId: string, approve: boolean, reason?: string) => Promise<void>;
  cancelOrder: (orderId: string) => Promise<void>;
  closePaperPosition: (
    instrument: string
  ) => Promise<{ order?: OrderRecord; error?: string }>;
  flattenPaperAccount: (reason?: string) => Promise<{
    verifiedFlat: boolean;
    cancelledOrderIds: string[];
    closingOrderIds: string[];
    failures: Array<{ target: string; error: string }>;
    durationMs: number;
    error?: string;
  }>;
  resetPaperAccount: (startingCashUsd?: number) => Promise<{ ok: boolean; error?: string }>;
  updateStrategyState: (strategyId: string, nextState: StrategyState) => Promise<void>;
  runReconciliation: (accountId: string) => Promise<void>;
  resolveReconciliation: (reportId: string, note: string) => Promise<void>;
};

export const usePlatformStore = create<PlatformStore>((set, get) => ({
  authenticated: false,
  session: null,
  organization: null,
  operatingMode: 'READ_ONLY',
  modeLabel: 'READ-ONLY MODE',
  haltReason: null,
  featureFlags: {
    paperTradingEnabled: true,
    controlledLiveTradingEnabled: false,
    adminConsoleEnabled: true,
  },

  orders: [],
  account: null,
  positions: [],
  fills: [],
  riskLimits: null,
  reconciliationReports: [],
  strategies: [],
  serverAuditEvents: [],
  auditChainValid: null,
  lastBackendSyncAt: null,

  authModalOpen: false,
  lastApiError: null,
  orderPrefill: null,

  setAuthModalOpen: (open) => set({ authModalOpen: open, lastApiError: null }),
  clearApiError: () => set({ lastApiError: null }),
  setOrderPrefill: (prefill) =>
    set({
      orderPrefill: prefill ? { ...prefill, nonce: Date.now() } : null,
    }),

  applyModeSnapshot: (snap) =>
    set({
      operatingMode: snap.operatingMode,
      modeLabel: snap.modeLabel,
      featureFlags: snap.featureFlags,
      haltReason: snap.haltReason,
    }),

  upsertOrderFromSse: (order) =>
    set((state) => {
      const exists = state.orders.some((o) => o.orderId === order.orderId);
      return {
        orders: exists
          ? state.orders.map((o) => (o.orderId === order.orderId ? order : o))
          : [order, ...state.orders],
      };
    }),

  refreshSessionAndMode: async () => {
    try {
      const res = await fetch('/api/auth/session', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        authenticated: boolean;
        session: ClientSession | null;
        organization: OrganizationRecord | null;
        operatingMode: OperatingMode;
        modeLabel: string;
        featureFlags: PlatformFeatureFlags;
        haltReason: string | null;
      };
      set({
        authenticated: data.authenticated,
        session: data.session,
        organization: data.organization,
        operatingMode: data.operatingMode,
        modeLabel: data.modeLabel,
        featureFlags: data.featureFlags,
        haltReason: data.haltReason,
      });
      if (data.authenticated) {
        await get().refreshWorkspaceBackend();
      }
    } catch {
      // Non-fatal in offline tests
    }
  },

  refreshWorkspaceBackend: async (options) => {
    try {
      const mode = get().operatingMode;
      const ordUrl =
        mode === 'PAPER_TRADING' && options?.evaluateOpen
          ? '/api/paper/orders?evaluateOpen=1'
          : '/api/orders';
      const [ordRes, portRes, stratRes] = await Promise.all([
        fetch(ordUrl, { cache: 'no-store' }),
        fetch('/api/portfolio', { cache: 'no-store' }),
        fetch('/api/strategies', { cache: 'no-store' }),
      ]);
      if (ordRes.ok) {
        const oj = (await ordRes.json()) as { orders: OrderRecord[] };
        set({ orders: oj.orders ?? [] });
      }
      if (portRes.ok) {
        const pj = (await portRes.json()) as {
          account: AccountRecord | null;
          positions: PositionRecord[];
          fills: FillRecord[];
          riskLimits: RiskLimitsConfig | null;
          reports: ReconciliationReport[];
        };
        set({
          account: pj.account ?? null,
          positions: pj.positions ?? [],
          fills: pj.fills ?? [],
          riskLimits: pj.riskLimits ?? null,
          reconciliationReports: pj.reports ?? [],
        });
      }
      if (stratRes.ok) {
        const sj = (await stratRes.json()) as { strategies: StrategyRecord[] };
        set({ strategies: sj.strategies ?? [] });
      }

      const role = get().session?.role;
      const auditUrl =
        role === 'RISK_MANAGER' ||
        role === 'OPERATIONS_ADMIN' ||
        role === 'PLATFORM_ADMIN'
          ? '/api/audit'
          : '/api/paper/audit-events';
      const audRes = await fetch(auditUrl, { cache: 'no-store' });
      if (audRes.ok) {
        const aj = (await audRes.json()) as {
          events: AuditEventRecord[];
          integrity: { valid: boolean };
        };
        set({
          serverAuditEvents: aj.events ?? [],
          auditChainValid: aj.integrity?.valid ?? null,
        });
      }
      set({ lastBackendSyncAt: new Date().toISOString() });
    } catch {
      // Ignore transient failures
    }
  },

  login: async (email, password) => {
    set({ lastApiError: null });
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      set({ lastApiError: json.error ?? 'Login failed' });
      return false;
    }
    await get().refreshSessionAndMode();
    return true;
  },

  verifyMfa: async (code) => {
    set({ lastApiError: null });
    const res = await fetch('/api/auth/mfa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      set({ lastApiError: json.error ?? 'MFA failed' });
      return false;
    }
    await get().refreshSessionAndMode();
    return true;
  },

  logout: async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    set({
      authenticated: false,
      session: null,
      organization: null,
      orders: [],
      account: null,
      positions: [],
      fills: [],
      strategies: [],
      serverAuditEvents: [],
    });
  },

  switchMode: async (nextMode, options) => {
    set({ lastApiError: null });
    const res = await fetch('/api/system/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nextMode,
        enableControlledLiveFlag: options?.enableControlledLiveFlag,
        reason: options?.reason,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      operatingMode?: OperatingMode;
      modeLabel?: string;
      featureFlags?: PlatformFeatureFlags;
      haltReason?: string | null;
    };
    if (!res.ok) {
      set({ lastApiError: json.error ?? 'Operating mode switch denied' });
      return false;
    }
    if (json.operatingMode && json.modeLabel && json.featureFlags) {
      set({
        operatingMode: json.operatingMode,
        modeLabel: json.modeLabel,
        featureFlags: json.featureFlags,
        haltReason: json.haltReason ?? null,
      });
    }
    await get().refreshWorkspaceBackend();
    return true;
  },

  haltSystemServer: async (reason) => {
    const res = await fetch('/api/system/halt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
      operatingMode?: OperatingMode;
      modeLabel?: string;
      featureFlags?: PlatformFeatureFlags;
      haltReason?: string | null;
    };
    if (!res.ok) {
      set({ lastApiError: json.error ?? 'System halt denied' });
      return false;
    }
    if (json.operatingMode && json.modeLabel && json.featureFlags) {
      set({
        operatingMode: json.operatingMode,
        modeLabel: json.modeLabel,
        featureFlags: json.featureFlags,
        haltReason: json.haltReason ?? null,
      });
    }
    await get().refreshWorkspaceBackend();
    return true;
  },

  previewOrderToBackend: async (payload) => {
    const res = await fetch('/api/paper/orders/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as OrderPreviewResponse & {
      error?: string;
    };
    if (!res.ok) {
      return { error: json.error ?? 'Order preview failed' };
    }
    return { preview: json };
  },

  submitOrderToBackend: async (payload) => {
    const endpoint =
      get().operatingMode === 'PAPER_TRADING' ? '/api/paper/orders' : '/api/orders';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as {
      order?: OrderRecord;
      error?: string;
      code?: string;
    };
    if (json.order) {
      get().upsertOrderFromSse(json.order);
    }
    await get().refreshWorkspaceBackend();
    const orderError =
      json.error ??
      (json.order?.status === 'REJECTED' || json.order?.status === 'EXPIRED'
        ? json.order.rejectionReason ?? `Order ${json.order.status.toLowerCase()}`
        : undefined);
    return {
      order: json.order,
      error: res.ok ? undefined : orderError,
      code: json.code ?? json.order?.rejectionCode,
    };
  },

  approveOrder: async (orderId, approve, reason) => {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approve, reason }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      set({ lastApiError: j.error ?? 'Order approval failed' });
    }
    await get().refreshWorkspaceBackend();
  },

  cancelOrder: async (orderId) => {
    const endpoint =
      get().operatingMode === 'PAPER_TRADING'
        ? `/api/paper/orders/${encodeURIComponent(orderId)}/cancel`
        : `/api/orders/${encodeURIComponent(orderId)}/cancel`;
    const res = await fetch(endpoint, { method: 'POST' });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      set({ lastApiError: j.error ?? 'Order cancel failed' });
    }
    await get().refreshWorkspaceBackend();
  },

  closePaperPosition: async (instrument) => {
    const res = await fetch(
      `/api/paper/positions/${encodeURIComponent(instrument)}/close`,
      { method: 'POST' }
    );
    const json = (await res.json().catch(() => ({}))) as {
      order?: OrderRecord;
      error?: string;
    };
    await get().refreshWorkspaceBackend();
    return { order: json.order, error: res.ok ? undefined : json.error };
  },

  flattenPaperAccount: async (reason) => {
    const res = await fetch('/api/paper/account/flatten', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmFlatten: true, reason }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      verifiedFlat?: boolean;
      cancelledOrderIds?: string[];
      closingOrderIds?: string[];
      failures?: Array<{ target: string; error: string }>;
      durationMs?: number;
      error?: string;
    };
    await get().refreshWorkspaceBackend();
    return {
      verifiedFlat: Boolean(json.verifiedFlat),
      cancelledOrderIds: json.cancelledOrderIds ?? [],
      closingOrderIds: json.closingOrderIds ?? [],
      failures: json.failures ?? (json.error ? [{ target: 'account', error: json.error }] : []),
      durationMs: json.durationMs ?? 0,
      error: json.error,
    };
  },

  resetPaperAccount: async (startingCashUsd) => {
    const res = await fetch('/api/paper/account/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startingCashUsd }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    await get().refreshWorkspaceBackend();
    return { ok: res.ok, error: res.ok ? undefined : json.error };
  },

  updateStrategyState: async (strategyId, nextState) => {
    const res = await fetch('/api/strategies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ strategyId, nextState }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      set({ lastApiError: j.error ?? 'Strategy update denied' });
    }
    await get().refreshWorkspaceBackend();
  },

  runReconciliation: async (accountId) => {
    const res = await fetch('/api/portfolio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'RECONCILE', accountId }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      set({ lastApiError: j.error ?? 'Reconciliation failed' });
    }
    await get().refreshWorkspaceBackend();
  },

  resolveReconciliation: async (reportId, note) => {
    const res = await fetch('/api/portfolio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'RESOLVE_RECONCILIATION', reportId, note }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      set({ lastApiError: j.error ?? 'Manual resolve failed' });
    }
    await get().refreshWorkspaceBackend();
  },
}));
