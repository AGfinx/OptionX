import { z } from 'zod';

export const OperatingModeSchema = z.enum([
  'READ_ONLY',
  'PAPER_TRADING',
  'CONTROLLED_LIVE_TRADING',
  'HALTED',
]);
export type OperatingMode = z.infer<typeof OperatingModeSchema>;

export const OPERATING_MODE_LABELS: Record<OperatingMode, string> = {
  READ_ONLY: 'READ-ONLY MODE',
  PAPER_TRADING: 'PAPER TRADING MODE',
  CONTROLLED_LIVE_TRADING: 'CONTROLLED LIVE TRADING',
  HALTED: 'SYSTEM HALTED',
};

export const UserRoleSchema = z.enum([
  'VIEWER',
  'RESEARCHER',
  'TRADER',
  'RISK_MANAGER',
  'OPERATIONS_ADMIN',
  'PLATFORM_ADMIN',
]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export type PermissionAction =
  | 'view_market_data'
  | 'view_risk'
  | 'create_paper_order'
  | 'request_live_order'
  | 'approve_live_order'
  | 'change_risk_limits'
  | 'enable_live_trading'
  | 'halt_system'
  | 'manage_strategies'
  | 'view_audit'
  | 'manage_admin';

export const StrategyStateSchema = z.enum([
  'DISABLED',
  'RESEARCH_ONLY',
  'PAPER_ENABLED',
  'LIVE_PENDING_APPROVAL',
  'LIVE_ENABLED',
  'PAUSED',
  'HALTED',
]);
export type StrategyState = z.infer<typeof StrategyStateSchema>;

export const OrderStatusSchema = z.enum([
  'DRAFT',
  'VALIDATING',
  'PENDING_APPROVAL',
  'APPROVED',
  'SUBMITTING',
  'ACKNOWLEDGED',
  'PARTIALLY_FILLED',
  'FILLED',
  'CANCEL_REQUESTED',
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
  'RECONCILIATION_REQUIRED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export type RiskCheckResult = {
  approved: boolean;
  checkedAt: string;
  checks: Array<{
    name: string;
    status: 'pass' | 'warn' | 'block';
    value?: string | number;
    limit?: string | number;
    reason?: string;
  }>;
  requiresApproval: boolean;
};

export type OrderRecord = {
  orderId: string;
  idempotencyKey: string;
  orgId: string;
  userId: string;
  accountId: string;
  strategyId: string;
  instrument: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  filledQuantity: number;
  orderType: 'LIMIT' | 'MARKET';
  limitPrice?: number;
  timeInForce: 'GTC' | 'IOC' | 'FOK';
  operatingMode: 'PAPER_TRADING' | 'CONTROLLED_LIVE_TRADING';
  status: OrderStatus;
  riskCheckResult?: RiskCheckResult;
  approvalResult?: {
    approved: boolean;
    approvedBy?: string;
    approvedAt?: string;
    reason?: string;
  };
  exchangeOrderId?: string;
  correlationId: string;
  createdAt: string;
  submittedAt?: string;
  acknowledgedAt?: string;
  filledAt?: string;
  finalizedAt?: string;
};

export type FillRecord = {
  fillId: string;
  orderId: string;
  orgId: string;
  instrument: string;
  side: 'BUY' | 'SELL';
  fillQty: number;
  fillPriceUsd: number;
  feeUsd: number;
  isPaper: boolean;
  exchangeFillId?: string;
  executedAt: string;
};

export type PositionRecord = {
  positionId: string;
  accountId: string;
  orgId: string;
  instrument: string;
  netQuantity: number;
  avgEntryPriceUsd: number;
  markPriceUsd: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
  delta: number;
  gamma: number;
  updatedAt: string;
};

export type AccountRecord = {
  accountId: string;
  orgId: string;
  accountType: 'PAPER' | 'CONTROLLED_LIVE';
  venue: string;
  cashBalanceUsd: number;
  initialEquityUsd: number;
  peakEquityUsd: number;
  dailyPnlUsd: number;
  maintenanceMarginUsd: number;
  reconciliationStatus: 'SYNCED' | 'RECONCILIATION_REQUIRED';
  lastSnapshotAt: string;
};

export type RiskLimitsConfig = {
  orgId: string;
  maxOrderNotionalUsd: number;
  maxPositionContracts: number;
  maxSymbolExposureUsd: number;
  maxNetDelta: number;
  maxNetGamma: number;
  maxDrawdownPct: number; // default 0.05 (5%)
  maxCashMarginRatio: number; // default 0.50 (50%)
  maxDailyLossUsd: number;
  maxSpreadBps: number;
  requireManualApprovalLive: boolean;
  updatedBy: string;
  updatedAt: string;
};

export type StrategyRecord = {
  strategyId: string;
  orgId: string;
  name: string;
  modelArtifactVersion: string;
  state: StrategyState;
  riskBudgetUsd: number;
  circuitBreakerReason?: string;
  updatedBy: string;
  updatedAt: string;
  latestSignal?: {
    signalId: string;
    modelVersion: string;
    inputTimestamp: string;
    outputTimestamp: string;
    dataFreshnessMs: number;
    confidence: number;
    direction: 'LONG_VOL' | 'SHORT_VOL' | 'NEUTRAL';
    approvalState: 'APPROVED' | 'PENDING' | 'REJECTED';
    correlationId: string;
  };
};

export type ReconciliationDifference = {
  field: string;
  localValue: string | number;
  exchangeValue: string | number;
  severity: 'WARN' | 'MISMATCH';
};

export type ReconciliationReport = {
  reportId: string;
  orgId: string;
  accountId: string;
  status: 'SYNCED' | 'RECONCILIATION_REQUIRED' | 'RESOLVED';
  differences: ReconciliationDifference[];
  resolvedBy?: string;
  resolvedNote?: string;
  createdAt: string;
  resolvedAt?: string;
};

export type AuditEventRecord = {
  eventId: string;
  orgId: string;
  actorId: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  target: string;
  beforeState?: unknown;
  afterState?: unknown;
  correlationId: string;
  sourceIp?: string;
  deviceMetadata?: string;
  result: 'SUCCESS' | 'DENIED' | 'FAILED';
  prevHash: string;
  eventHash: string;
  createdAt: string;
};

export type OrganizationRecord = {
  orgId: string;
  name: string;
  tier: 'STANDARD' | 'INSTITUTIONAL';
  liveTradingAllowlisted: boolean;
  billingStatus: 'INACTIVE' | 'ACTIVE_TRIAL' | 'SUSPENDED';
  dataRetentionDays: number;
  createdAt: string;
};

export type UserRecord = {
  userId: string;
  orgId: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: UserRole;
  mfaEnabled: boolean;
  passkeyCredentialId?: string;
  liveTradingAllowlisted: boolean;
  isActive: boolean;
  createdAt: string;
};

export type SessionRecord = {
  sessionId: string;
  userId: string;
  orgId: string;
  role: UserRole;
  email: string;
  displayName: string;
  refreshTokenHash: string;
  deviceLabel: string;
  sourceIp?: string;
  mfaVerified: boolean;
  expiresAt: string;
  revokedAt?: string;
  createdAt: string;
  lastSeenAt: string;
};

export type PlatformFeatureFlags = {
  paperTradingEnabled: boolean;
  controlledLiveTradingEnabled: boolean;
  adminConsoleEnabled: boolean;
};

export const CreateOrderRequestSchema = z.object({
  idempotencyKey: z.string().min(8).max(128),
  strategyId: z.string().min(1),
  instrument: z.string().min(3),
  side: z.enum(['BUY', 'SELL']),
  quantity: z.number().positive().max(1000),
  orderType: z.enum(['LIMIT', 'MARKET']),
  limitPrice: z.number().positive().optional(),
  timeInForce: z.enum(['GTC', 'IOC', 'FOK']).default('GTC'),
  marketContext: z
    .object({
      bid: z.number().optional(),
      ask: z.number().optional(),
      markUsd: z.number().optional(),
      spotPrice: z.number().optional(),
      tickSize: z.number().optional(),
      dataAgeMs: z.number().optional(),
      exchangeConnected: z.boolean().optional(),
      instrumentActive: z.boolean().optional(),
    })
    .optional(),
});
export type CreateOrderRequest = z.infer<typeof CreateOrderRequestSchema>;
