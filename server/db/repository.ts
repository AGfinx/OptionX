/**
 * Platform Repository interface.
 *
 * Decouples business logic (risk engine, OMS, audit) from the concrete
 * storage backend. Currently backed by the in-memory globalThis store;
 * the same interface can be implemented against PostgreSQL when
 * db/migrations/ are deployed to production.
 */
import type {
  AccountRecord,
  AuditEventRecord,
  FillRecord,
  OrderRecord,
  OrganizationRecord,
  PositionRecord,
  RiskLimitsConfig,
  SessionRecord,
  StrategyRecord,
  UserRecord,
} from '@/server/types/domain';

export interface PlatformRepository {
  // --- Organizations ---
  getOrganization(orgId: string): OrganizationRecord | undefined;
  listOrganizations(): OrganizationRecord[];

  // --- Users ---
  getUser(userId: string): UserRecord | undefined;
  getUserByEmail(email: string): UserRecord | undefined;
  listUsers(orgId: string): UserRecord[];

  // --- Sessions ---
  getSession(sessionId: string): SessionRecord | undefined;
  createSession(session: SessionRecord): void;
  revokeSession(sessionId: string): void;
  listSessions(orgId: string): SessionRecord[];

  // --- Accounts ---
  getAccount(accountId: string): AccountRecord | undefined;
  getAccountByOrg(orgId: string, accountType: string): AccountRecord | undefined;
  upsertAccount(account: AccountRecord): void;

  // --- Risk Limits ---
  getRiskLimits(orgId: string): RiskLimitsConfig | undefined;
  upsertRiskLimits(limits: RiskLimitsConfig): void;

  // --- Orders ---
  getOrder(orderId: string): OrderRecord | undefined;
  listOrders(orgId: string): OrderRecord[];
  createOrder(order: OrderRecord): void;
  updateOrder(order: OrderRecord): void;
  deleteOrder(orderId: string): void;

  // --- Positions ---
  getPosition(accountId: string, instrument: string): PositionRecord | undefined;
  listPositions(accountId: string): PositionRecord[];
  upsertPosition(position: PositionRecord): void;
  deletePosition(accountId: string, instrument: string): void;

  // --- Fills ---
  listFills(orgId: string): FillRecord[];
  createFill(fill: FillRecord): void;

  // --- Strategies ---
  getStrategy(strategyId: string): StrategyRecord | undefined;
  listStrategies(orgId: string): StrategyRecord[];
  upsertStrategy(strategy: StrategyRecord): void;

  // --- Audit ---
  listAuditEvents(orgId: string, limit?: number): AuditEventRecord[];
  appendAuditEvent(params: {
    orgId: string;
    actorId: string;
    actorRole: string;
    action: string;
    target: string;
    beforeState?: unknown;
    afterState?: unknown;
    correlationId?: string;
    result: 'SUCCESS' | 'DENIED' | 'FAILED';
  }): void;
  verifyAuditHashChain(): { valid: boolean; checkedCount: number };

  // --- Runtime state ---
  getOperatingMode(): string;
  setOperatingMode(mode: string, reason?: string): void;
  getFeatureFlags(): { paperTradingEnabled: boolean; controlledLiveTradingEnabled: boolean; adminConsoleEnabled: boolean };

  // --- SSE ---
  subscribeToEvents(listener: (event: { type: string; payload: unknown }) => void): () => void;
  broadcastEvent(type: string, payload: unknown): void;
}
