'use client';

import { create } from 'zustand';
import type {
  AccountRecord,
  AuditEventRecord,
  FillRecord,
  OperatingMode,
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

  authModalOpen: boolean;
  lastApiError: string | null;

  setAuthModalOpen: (open: boolean) => void;
  clearApiError: () => void;

  refreshSessionAndMode: () => Promise<void>;
  refreshWorkspaceBackend: () => Promise<void>;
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
  submitOrderToBackend: (payload: {
    idempotencyKey: string;
    strategyId: string;
    instrument: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    orderType: 'LIMIT' | 'MARKET';
    limitPrice?: number;
    timeInForce: 'GTC' | 'IOC' | 'FOK';
    marketContext?: {
      bid?: number;
      ask?: number;
      markUsd?: number;
      spotPrice?: number;
      dataAgeMs?: number;
      exchangeConnected?: boolean;
      instrumentActive?: boolean;
    };
  }) => Promise<{ order?: OrderRecord; error?: string }>;
  approveOrder: (orderId: string, approve: boolean, reason?: string) => Promise<void>;
  cancelOrder: (orderId: string) => Promise<void>;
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

  authModalOpen: false,
  lastApiError: null,

  setAuthModalOpen: (open) => set({ authModalOpen: open, lastApiError: null }),
  clearApiError: () => set({ lastApiError: null }),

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

  refreshWorkspaceBackend: async () => {
    try {
      const [ordRes, portRes, stratRes] = await Promise.all([
        fetch('/api/orders', { cache: 'no-store' }),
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

      const audRes = await fetch('/api/audit', { cache: 'no-store' });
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

  submitOrderToBackend: async (payload) => {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as {
      order?: OrderRecord;
      error?: string;
    };
    if (json.order) {
      get().upsertOrderFromSse(json.order);
    }
    await get().refreshWorkspaceBackend();
    return { order: json.order, error: res.ok ? undefined : json.error };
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
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      set({ lastApiError: j.error ?? 'Order cancel failed' });
    }
    await get().refreshWorkspaceBackend();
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
