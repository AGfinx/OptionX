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

export type ValidationIssue = {
  code: string;
  message: string;
  field?: string;
  severity: 'error' | 'warning';
};

export type OrderEventType =
  | 'SUBMITTED'
  | 'VALIDATED'
  | 'ACCEPTED'
  | 'TRIGGERED'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'CANCELLED'
  | 'REJECTED';

export type OrderEventRecord = {
  eventId: string;
  orderId: string;
  eventType: OrderEventType;
  status: OrderStatus;
  message: string;
  timestamp: string;
};

export type RiskCheckResult = {
  approved: boolean;
  checkedAt: string;
  checks: Array<{
    name: string;
    status: 'pass' | 'warn' | 'block';
    code?: string;
    field?: string;
    value?: string | number;
    limit?: string | number;
    reason?: string;
  }>;
  errors?: ValidationIssue[];
  warnings?: ValidationIssue[];
  requiresApproval: boolean;
};

export type OrderRecord = {
  orderId: string;
  idempotencyKey: string;
  clientOrderId?: string;
  orgId: string;
  userId: string;
  accountId: string;
  strategyId: string;
  strategyTag?: string;
  instrument: string;
  instrumentType?: 'option' | 'spot';
  side: 'BUY' | 'SELL';
  quantity: number;
  filledQuantity: number;
  remainingQuantity?: number;
  orderType: 'LIMIT' | 'MARKET' | 'STOP';
  limitPrice?: number;
  stopPrice?: number;
  timeInForce: 'GTC' | 'IOC' | 'FOK';
  reduceOnly?: boolean;
  operatingMode: 'PAPER_TRADING' | 'CONTROLLED_LIVE_TRADING';
  status: OrderStatus;
  averageFillPrice?: number;
  estimatedFees?: number;
  realizedSlippage?: number;
  rejectionCode?: string;
  rejectionReason?: string;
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
  updatedAt?: string;
  submittedAt?: string;
  acknowledgedAt?: string;
  filledAt?: string;
  cancelledAt?: string;
  finalizedAt?: string;
  events?: OrderEventRecord[];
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
  slippageUsd?: number;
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
  side?: 'LONG' | 'SHORT' | 'FLAT';
  avgEntryPriceUsd: number;
  markPriceUsd: number;
  marketValueUsd?: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
  dailyPnlUsd?: number;
  delta: number;
  gamma: number;
  theta?: number;
  vega?: number;
  marginImpactUsd?: number;
  updatedAt: string;
};

export type AccountRecord = {
  accountId: string;
  orgId: string;
  accountType: 'PAPER' | 'CONTROLLED_LIVE';
  venue: string;
  status?: 'ACTIVE' | 'KILLED' | 'FLATTENING' | 'RECONCILIATION_REQUIRED';
  cashBalanceUsd: number;
  startingCashUsd?: number;
  availableCashUsd?: number;
  buyingPowerUsd?: number;
  usedMarginUsd?: number;
  netLiquidationValueUsd?: number;
  realizedPnlUsd?: number;
  unrealizedPnlUsd?: number;
  todayFeesUsd?: number;
  initialEquityUsd: number;
  peakEquityUsd: number;
  dailyPnlUsd: number;
  maintenanceMarginUsd: number;
  reconciliationStatus: 'SYNCED' | 'RECONCILIATION_REQUIRED';
  killSwitchActive?: boolean;
  killSwitchActivatedAt?: string;
  killSwitchActorId?: string;
  killSwitchReason?: string;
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
  maxPriceCollarBps: number; // max price deviation from mid in bps (default 100 = 1%)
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

export type OrderPreviewResponse = {
  normalizedOrder: {
    instrument: string;
    instrumentType: 'option' | 'spot';
    side: 'BUY' | 'SELL';
    quantity: number;
    orderType: 'MARKET' | 'LIMIT' | 'STOP';
    limitPriceUsd?: number;
    stopPriceUsd?: number;
    timeInForce: 'GTC' | 'IOC' | 'FOK';
    reduceOnly: boolean;
    strategyId: string;
    strategyTag?: string;
  };
  marketQuote: {
    bidUsd: number | null;
    askUsd: number | null;
    markUsd: number | null;
    spotPrice: number | null;
    spreadBps: number | null;
    dataSource: 'LIVE DATA' | 'PAPER MARKET' | 'DEMO DATA';
    ageMs: number;
    stale: boolean;
  };
  estimatedFillPriceUsd: number | null;
  estimatedNotionalUsd: number;
  estimatedFeesUsd: number;
  estimatedSlippageUsd: number;
  requiredMarginUsd: number;
  buyingPowerImpactUsd: number;
  projectedBuyingPowerUsd: number;
  projectedPosition: {
    currentQty: number;
    projectedQty: number;
    side: 'LONG' | 'SHORT' | 'FLAT';
    projectedAvgEntryUsd: number;
  };
  projectedGreeks: {
    delta: number;
    gamma: number;
    theta: number;
    vega: number;
  };
  approved: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  disclosure: string;
};

export const CreateOrderRequestSchema = z.object({
  idempotencyKey: z.string().min(6).max(128).optional(),
  clientOrderId: z.string().min(4).max(128).optional(),
  strategyId: z.string().min(1).default('strat-manual-options'),
  strategyTag: z.string().max(64).optional(),
  instrument: z.string().min(3),
  side: z.enum(['BUY', 'SELL']),
  quantity: z.number().positive().max(1000),
  orderType: z.enum(['LIMIT', 'MARKET', 'STOP']),
  limitPrice: z.number().positive().optional(),
  stopPrice: z.number().positive().optional(),
  timeInForce: z.enum(['GTC', 'IOC', 'FOK']).default('GTC'),
  reduceOnly: z.boolean().optional(),
  dryRun: z.boolean().optional(),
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
      delta: z.number().optional(),
      gamma: z.number().optional(),
      theta: z.number().optional(),
      vega: z.number().optional(),
    })
    .optional(),
});
export type CreateOrderRequest = z.infer<typeof CreateOrderRequestSchema>;
