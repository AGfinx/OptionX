import crypto from 'node:crypto';
import { getPlatformEnvironmentConfig } from '@/server/config/platformConfig';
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
  SessionRecord,
  StrategyRecord,
  UserRecord,
} from '@/server/types/domain';

export function hashPassword(password: string, saltHex?: string): string {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actualHex = crypto.scryptSync(password, salt, 32).toString('hex');
  const a = Buffer.from(actualHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export type PlatformState = {
  operatingMode: OperatingMode;
  featureFlags: PlatformFeatureFlags;
  haltReason: string | null;
  organizations: Map<string, OrganizationRecord>;
  users: Map<string, UserRecord>;
  sessions: Map<string, SessionRecord>;
  passwordResetTokens: Map<string, { userId: string; expiresAt: number }>;
  accounts: Map<string, AccountRecord>;
  riskLimits: Map<string, RiskLimitsConfig>;
  orders: Map<string, OrderRecord>;
  fills: FillRecord[];
  positions: Map<string, PositionRecord>;
  strategies: Map<string, StrategyRecord>;
  reconciliationReports: ReconciliationReport[];
  auditEvents: AuditEventRecord[];
  lastAuditHash: string;
  sseListeners: Set<(event: { type: string; payload: unknown }) => void>;
};

const DEV_DEMO_PASSWORD_HASH = hashPassword('HyperIV-Dev!2026', 'a1b2c3d4e5f60718');

function createInitialState(): PlatformState {
  const envCfg = getPlatformEnvironmentConfig();
  const now = new Date().toISOString();

  const organizations = new Map<string, OrganizationRecord>([
    [
      'org-hyperiv-alpha',
      {
        orgId: 'org-hyperiv-alpha',
        name: 'OptionX Alpha Desk',
        tier: 'INSTITUTIONAL',
        liveTradingAllowlisted: true,
        billingStatus: 'ACTIVE_TRIAL',
        dataRetentionDays: 2555,
        createdAt: now,
      },
    ],
    [
      'org-beta-quant',
      {
        orgId: 'org-beta-quant',
        name: 'Beta Quant Research',
        tier: 'STANDARD',
        liveTradingAllowlisted: false,
        billingStatus: 'INACTIVE',
        dataRetentionDays: 365,
        createdAt: now,
      },
    ],
  ]);

  const users = new Map<string, UserRecord>([
    [
      'usr-viewer',
      {
        userId: 'usr-viewer',
        orgId: 'org-hyperiv-alpha',
        email: 'viewer@hyperiv.local',
        displayName: 'Desk Viewer',
        passwordHash: DEV_DEMO_PASSWORD_HASH,
        role: 'VIEWER',
        mfaEnabled: false,
        liveTradingAllowlisted: false,
        isActive: true,
        createdAt: now,
      },
    ],
    [
      'usr-researcher',
      {
        userId: 'usr-researcher',
        orgId: 'org-hyperiv-alpha',
        email: 'researcher@hyperiv.local',
        displayName: 'Quant Researcher',
        passwordHash: DEV_DEMO_PASSWORD_HASH,
        role: 'RESEARCHER',
        mfaEnabled: true,
        liveTradingAllowlisted: false,
        isActive: true,
        createdAt: now,
      },
    ],
    [
      'usr-trader',
      {
        userId: 'usr-trader',
        orgId: 'org-hyperiv-alpha',
        email: 'trader@hyperiv.local',
        displayName: 'Options Trader',
        passwordHash: DEV_DEMO_PASSWORD_HASH,
        role: 'TRADER',
        mfaEnabled: true,
        liveTradingAllowlisted: true,
        isActive: true,
        createdAt: now,
      },
    ],
    [
      'usr-risk',
      {
        userId: 'usr-risk',
        orgId: 'org-hyperiv-alpha',
        email: 'risk@hyperiv.local',
        displayName: 'Chief Risk Officer',
        passwordHash: DEV_DEMO_PASSWORD_HASH,
        role: 'RISK_MANAGER',
        mfaEnabled: true,
        liveTradingAllowlisted: true,
        isActive: true,
        createdAt: now,
      },
    ],
    [
      'usr-ops',
      {
        userId: 'usr-ops',
        orgId: 'org-hyperiv-alpha',
        email: 'ops@hyperiv.local',
        displayName: 'Operations Admin',
        passwordHash: DEV_DEMO_PASSWORD_HASH,
        role: 'OPERATIONS_ADMIN',
        mfaEnabled: true,
        liveTradingAllowlisted: true,
        isActive: true,
        createdAt: now,
      },
    ],
    [
      'usr-admin',
      {
        userId: 'usr-admin',
        orgId: 'org-hyperiv-alpha',
        email: 'admin@hyperiv.local',
        displayName: 'Platform Admin',
        passwordHash: DEV_DEMO_PASSWORD_HASH,
        role: 'PLATFORM_ADMIN',
        mfaEnabled: true,
        liveTradingAllowlisted: true,
        isActive: true,
        createdAt: now,
      },
    ],
    [
      'usr-beta-trader',
      {
        userId: 'usr-beta-trader',
        orgId: 'org-beta-quant',
        email: 'beta@quant.local',
        displayName: 'Beta Org Trader',
        passwordHash: DEV_DEMO_PASSWORD_HASH,
        role: 'TRADER',
        mfaEnabled: true,
        liveTradingAllowlisted: false,
        isActive: true,
        createdAt: now,
      },
    ],
  ]);

  const accounts = new Map<string, AccountRecord>([
    [
      'acct-paper-alpha',
      {
        accountId: 'acct-paper-alpha',
        orgId: 'org-hyperiv-alpha',
        accountType: 'PAPER',
        venue: 'deribit-paper',
        status: 'ACTIVE',
        cashBalanceUsd: 1_000_000,
        startingCashUsd: 1_000_000,
        availableCashUsd: 1_000_000,
        buyingPowerUsd: 1_000_000,
        usedMarginUsd: 0,
        netLiquidationValueUsd: 1_000_000,
        realizedPnlUsd: 0,
        unrealizedPnlUsd: 0,
        todayFeesUsd: 0,
        initialEquityUsd: 1_000_000,
        peakEquityUsd: 1_000_000,
        dailyPnlUsd: 0,
        maintenanceMarginUsd: 0,
        reconciliationStatus: 'SYNCED',
        killSwitchActive: false,
        lastSnapshotAt: now,
      },
    ],
    [
      'acct-paper-beta',
      {
        accountId: 'acct-paper-beta',
        orgId: 'org-beta-quant',
        accountType: 'PAPER',
        venue: 'deribit-paper',
        status: 'ACTIVE',
        cashBalanceUsd: 500_000,
        startingCashUsd: 500_000,
        availableCashUsd: 500_000,
        buyingPowerUsd: 500_000,
        usedMarginUsd: 0,
        netLiquidationValueUsd: 500_000,
        realizedPnlUsd: 0,
        unrealizedPnlUsd: 0,
        todayFeesUsd: 0,
        initialEquityUsd: 500_000,
        peakEquityUsd: 500_000,
        dailyPnlUsd: 0,
        maintenanceMarginUsd: 0,
        reconciliationStatus: 'SYNCED',
        killSwitchActive: false,
        lastSnapshotAt: now,
      },
    ],
  ]);

  const riskLimits = new Map<string, RiskLimitsConfig>([
    [
      'org-hyperiv-alpha',
      {
        orgId: 'org-hyperiv-alpha',
        maxOrderNotionalUsd: 50_000,
        maxPositionContracts: 15,
        maxSymbolExposureUsd: 100_000,
        maxNetDelta: 3.0,
        maxNetGamma: 0.05,
        maxDrawdownPct: 0.05,
        maxCashMarginRatio: 0.5,
        maxDailyLossUsd: 25_000,
        maxSpreadBps: 450,
        maxPriceCollarBps: 100,
        requireManualApprovalLive: true,
        updatedBy: 'system',
        updatedAt: now,
      },
    ],
    [
      'org-beta-quant',
      {
        orgId: 'org-beta-quant',
        maxOrderNotionalUsd: 20_000,
        maxPositionContracts: 5,
        maxSymbolExposureUsd: 40_000,
        maxNetDelta: 1.5,
        maxNetGamma: 0.02,
        maxDrawdownPct: 0.05,
        maxCashMarginRatio: 0.5,
        maxDailyLossUsd: 10_000,
        maxSpreadBps: 300,
        maxPriceCollarBps: 100,
        requireManualApprovalLive: true,
        updatedBy: 'system',
        updatedAt: now,
      },
    ],
  ]);

  const strategies = new Map<string, StrategyRecord>([
    [
      'strat-op-agent',
      {
        strategyId: 'strat-op-agent',
        orgId: 'org-hyperiv-alpha',
        name: 'OP-Agent (n=12 TD Vol Timing)',
        modelArtifactVersion: 'op-td12-v4.3.2',
        state: 'RESEARCH_ONLY',
        riskBudgetUsd: 50_000,
        updatedBy: 'system',
        updatedAt: now,
      },
    ],
    [
      'strat-hr-agent',
      {
        strategyId: 'strat-hr-agent',
        orgId: 'org-hyperiv-alpha',
        name: 'HR-Agent (1-step TD Deep Hedger)',
        modelArtifactVersion: 'hr-deep-v2.1.0',
        state: 'RESEARCH_ONLY',
        riskBudgetUsd: 50_000,
        updatedBy: 'system',
        updatedAt: now,
      },
    ],
    [
      'strat-manual-options',
      {
        strategyId: 'strat-manual-options',
        orgId: 'org-hyperiv-alpha',
        name: 'Manual Volatility Desk',
        modelArtifactVersion: 'manual-desk-v1.0',
        state: 'PAPER_ENABLED',
        riskBudgetUsd: 50_000,
        updatedBy: 'system',
        updatedAt: now,
      },
    ],
    [
      'strat-beta-manual',
      {
        strategyId: 'strat-beta-manual',
        orgId: 'org-beta-quant',
        name: 'Beta Manual Paper Desk',
        modelArtifactVersion: 'manual-desk-v1.0',
        state: 'PAPER_ENABLED',
        riskBudgetUsd: 20_000,
        updatedBy: 'system',
        updatedAt: now,
      },
    ],
  ]);

  return {
    operatingMode: envCfg.defaultOperatingMode, // ALWAYS READ_ONLY by default
    featureFlags: { ...envCfg.featureFlags },
    haltReason: null,
    organizations,
    users,
    sessions: new Map(),
    passwordResetTokens: new Map(),
    accounts,
    riskLimits,
    orders: new Map(),
    fills: [],
    positions: new Map(),
    strategies,
    reconciliationReports: [],
    auditEvents: [],
    lastAuditHash: 'GENESIS_HASH_0000000000000000',
    sseListeners: new Set(),
  };
}

declare global {
  var __hyperivPlatformStore: PlatformState | undefined;
}

export function getPlatformStore(): PlatformState {
  if (!globalThis.__hyperivPlatformStore) {
    globalThis.__hyperivPlatformStore = createInitialState();
  }
  return globalThis.__hyperivPlatformStore;
}

export function resetPlatformStoreForTests(): void {
  globalThis.__hyperivPlatformStore = createInitialState();
}

export function broadcastPlatformEvent(type: string, payload: unknown): void {
  const store = getPlatformStore();
  for (const listener of store.sseListeners) {
    try {
      listener({ type, payload });
    } catch {
      // Ignore closed SSE clients
    }
  }
}
