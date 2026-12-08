import { getPlatformStore } from '@/server/db/platformStore';
import type {
  AccountRecord,
  AuditEventRecord,
  FillRecord,
  OperatingMode,
  OrderEventRecord,
  OrderRecord,
  OrganizationRecord,
  PlatformFeatureFlags,
  PositionRecord,
  ReconciliationDifference,
  ReconciliationReport,
  RiskCheckResult,
  RiskLimitsConfig,
  SessionRecord,
  StrategyRecord,
  UserRecord,
  UserRole,
} from '@/server/types/domain';

export type D1PreparedStatementLike = {
  bind: (...values: unknown[]) => D1PreparedStatementLike;
  all: <T = Record<string, unknown>>() => Promise<{ results?: T[]; success?: boolean }>;
  first: <T = Record<string, unknown>>(colName?: string) => Promise<T | null>;
  run: () => Promise<{ success: boolean; meta?: Record<string, unknown> }>;
};

export type D1DatabaseLike = {
  prepare: (query: string) => D1PreparedStatementLike;
  batch: <T = Record<string, unknown>>(
    statements: D1PreparedStatementLike[]
  ) => Promise<Array<{ results?: T[]; success?: boolean }>>;
};

type CloudflareContextModule = {
  getCloudflareContext?: (opts?: { async?: boolean }) =>
    | Promise<{ env?: Record<string, unknown> }>
    | { env?: Record<string, unknown> };
};

let testD1Override: D1DatabaseLike | null | undefined;
let schemaWarningLogged = false;

export function setD1DatabaseForTests(db: D1DatabaseLike | null | undefined): void {
  testD1Override = db;
}

function isD1Database(val: unknown): val is D1DatabaseLike {
  return (
    Boolean(val) &&
    typeof (val as D1DatabaseLike).prepare === 'function' &&
    typeof (val as D1DatabaseLike).batch === 'function'
  );
}

export async function resolveD1Database(): Promise<D1DatabaseLike | null> {
  if (testD1Override !== undefined) {
    return testD1Override;
  }

  // Do not hit Workers context during Vitest unless explicitly injected via setD1DatabaseForTests
  if (process.env.VITEST) {
    return null;
  }

  try {
    const mod = (await import('@opennextjs/cloudflare')) as unknown as CloudflareContextModule;
    if (typeof mod.getCloudflareContext !== 'function') {
      return null;
    }
    const ctx = await mod.getCloudflareContext({ async: true });
    const candidate = ctx?.env?.DB;
    return isD1Database(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || raw.length === 0) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseOptionalJson<T>(raw: unknown): T | undefined {
  if (typeof raw !== 'string' || raw.length === 0) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function asBool(val: unknown): boolean {
  return val === 1 || val === true || val === '1';
}

function asOptStr(val: unknown): string | undefined {
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function asOptNum(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

function buildPersistStatements(db: D1DatabaseLike): D1PreparedStatementLike[] {
  const store = getPlatformStore();
  const now = new Date().toISOString();
  const stmts: D1PreparedStatementLike[] = [];

  stmts.push(
    db
      .prepare(
        `INSERT OR REPLACE INTO platform_state (
          singleton_id, operating_mode, feature_flags_json, halt_reason, last_audit_hash, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?)`
      )
      .bind(
        store.operatingMode,
        JSON.stringify(store.featureFlags),
        store.haltReason ?? null,
        store.lastAuditHash,
        now
      )
  );

  for (const org of store.organizations.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO organizations (
            org_id, name, tier, live_trading_allowlisted, billing_status, data_retention_days, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          org.orgId,
          org.name,
          org.tier,
          org.liveTradingAllowlisted ? 1 : 0,
          org.billingStatus,
          org.dataRetentionDays,
          org.createdAt
        )
    );
  }

  for (const user of store.users.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO users (
            user_id, org_id, email, display_name, password_hash, role,
            mfa_enabled, passkey_credential_id, live_trading_allowlisted, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          user.userId,
          user.orgId,
          user.email,
          user.displayName,
          user.passwordHash,
          user.role,
          user.mfaEnabled ? 1 : 0,
          user.passkeyCredentialId ?? null,
          user.liveTradingAllowlisted ? 1 : 0,
          user.isActive ? 1 : 0,
          user.createdAt
        )
    );
  }

  stmts.push(db.prepare('DELETE FROM user_sessions'));
  for (const sess of store.sessions.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO user_sessions (
            session_id, user_id, org_id, role, email, display_name, refresh_token_hash,
            device_label, source_ip, mfa_verified, expires_at, revoked_at, created_at, last_seen_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          sess.sessionId,
          sess.userId,
          sess.orgId,
          sess.role,
          sess.email,
          sess.displayName,
          sess.refreshTokenHash,
          sess.deviceLabel,
          sess.sourceIp ?? null,
          sess.mfaVerified ? 1 : 0,
          sess.expiresAt,
          sess.revokedAt ?? null,
          sess.createdAt,
          sess.lastSeenAt
        )
    );
  }

  stmts.push(db.prepare('DELETE FROM password_reset_tokens'));
  for (const [token, info] of store.passwordResetTokens.entries()) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO password_reset_tokens (token, user_id, expires_at) VALUES (?, ?, ?)`
        )
        .bind(token, info.userId, info.expiresAt)
    );
  }

  for (const acct of store.accounts.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO accounts (
            account_id, org_id, account_type, venue, status, cash_balance_usd,
            starting_cash_usd, available_cash_usd, buying_power_usd, used_margin_usd,
            net_liquidation_value_usd, realized_pnl_usd, unrealized_pnl_usd, today_fees_usd,
            initial_equity_usd, peak_equity_usd, daily_pnl_usd, maintenance_margin_usd,
            reconciliation_status, kill_switch_active, kill_switch_activated_at,
            kill_switch_actor_id, kill_switch_reason, last_snapshot_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          acct.accountId,
          acct.orgId,
          acct.accountType,
          acct.venue,
          acct.status ?? null,
          acct.cashBalanceUsd,
          acct.startingCashUsd ?? null,
          acct.availableCashUsd ?? null,
          acct.buyingPowerUsd ?? null,
          acct.usedMarginUsd ?? null,
          acct.netLiquidationValueUsd ?? null,
          acct.realizedPnlUsd ?? null,
          acct.unrealizedPnlUsd ?? null,
          acct.todayFeesUsd ?? null,
          acct.initialEquityUsd,
          acct.peakEquityUsd,
          acct.dailyPnlUsd,
          acct.maintenanceMarginUsd,
          acct.reconciliationStatus,
          acct.killSwitchActive ? 1 : 0,
          acct.killSwitchActivatedAt ?? null,
          acct.killSwitchActorId ?? null,
          acct.killSwitchReason ?? null,
          acct.lastSnapshotAt
        )
    );
  }

  for (const lim of store.riskLimits.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO risk_limits (
            org_id, max_order_notional_usd, max_position_contracts, max_symbol_exposure_usd,
            max_net_delta, max_net_gamma, max_drawdown_pct, max_cash_margin_ratio,
            max_daily_loss_usd, max_spread_bps, require_manual_approval_live, updated_by, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          lim.orgId,
          lim.maxOrderNotionalUsd,
          lim.maxPositionContracts,
          lim.maxSymbolExposureUsd,
          lim.maxNetDelta,
          lim.maxNetGamma,
          lim.maxDrawdownPct,
          lim.maxCashMarginRatio,
          lim.maxDailyLossUsd,
          lim.maxSpreadBps,
          lim.requireManualApprovalLive ? 1 : 0,
          lim.updatedBy,
          lim.updatedAt
        )
    );
  }

  stmts.push(db.prepare('DELETE FROM orders'));
  for (const ord of store.orders.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO orders (
            order_id, idempotency_key, client_order_id, org_id, user_id, account_id,
            strategy_id, strategy_tag, instrument, instrument_type, side, quantity,
            filled_quantity, remaining_quantity, order_type, limit_price, stop_price,
            time_in_force, reduce_only, operating_mode, status, average_fill_price,
            estimated_fees, realized_slippage, rejection_code, rejection_reason,
            risk_check_json, approval_json, exchange_order_id, correlation_id,
            created_at, updated_at, submitted_at, acknowledged_at, filled_at,
            cancelled_at, finalized_at, events_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          ord.orderId,
          ord.idempotencyKey,
          ord.clientOrderId ?? null,
          ord.orgId,
          ord.userId,
          ord.accountId,
          ord.strategyId,
          ord.strategyTag ?? null,
          ord.instrument,
          ord.instrumentType ?? null,
          ord.side,
          ord.quantity,
          ord.filledQuantity,
          ord.remainingQuantity ?? null,
          ord.orderType,
          ord.limitPrice ?? null,
          ord.stopPrice ?? null,
          ord.timeInForce,
          ord.reduceOnly ? 1 : 0,
          ord.operatingMode,
          ord.status,
          ord.averageFillPrice ?? null,
          ord.estimatedFees ?? null,
          ord.realizedSlippage ?? null,
          ord.rejectionCode ?? null,
          ord.rejectionReason ?? null,
          ord.riskCheckResult ? JSON.stringify(ord.riskCheckResult) : null,
          ord.approvalResult ? JSON.stringify(ord.approvalResult) : null,
          ord.exchangeOrderId ?? null,
          ord.correlationId,
          ord.createdAt,
          ord.updatedAt ?? null,
          ord.submittedAt ?? null,
          ord.acknowledgedAt ?? null,
          ord.filledAt ?? null,
          ord.cancelledAt ?? null,
          ord.finalizedAt ?? null,
          ord.events ? JSON.stringify(ord.events) : null
        )
    );
  }

  stmts.push(db.prepare('DELETE FROM fills'));
  for (const f of store.fills) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO fills (
            fill_id, order_id, org_id, instrument, side, fill_qty, fill_price_usd,
            fee_usd, slippage_usd, is_paper, exchange_fill_id, executed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          f.fillId,
          f.orderId,
          f.orgId,
          f.instrument,
          f.side,
          f.fillQty,
          f.fillPriceUsd,
          f.feeUsd,
          f.slippageUsd ?? null,
          f.isPaper ? 1 : 0,
          f.exchangeFillId ?? null,
          f.executedAt
        )
    );
  }

  stmts.push(db.prepare('DELETE FROM positions'));
  for (const pos of store.positions.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO positions (
            position_id, account_id, org_id, instrument, net_quantity, side,
            avg_entry_price_usd, mark_price_usd, market_value_usd, unrealized_pnl_usd,
            realized_pnl_usd, daily_pnl_usd, delta, gamma, theta, vega, margin_impact_usd, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          pos.positionId,
          pos.accountId,
          pos.orgId,
          pos.instrument,
          pos.netQuantity,
          pos.side ?? null,
          pos.avgEntryPriceUsd,
          pos.markPriceUsd,
          pos.marketValueUsd ?? null,
          pos.unrealizedPnlUsd,
          pos.realizedPnlUsd,
          pos.dailyPnlUsd ?? null,
          pos.delta,
          pos.gamma,
          pos.theta ?? null,
          pos.vega ?? null,
          pos.marginImpactUsd ?? null,
          pos.updatedAt
        )
    );
  }

  for (const strat of store.strategies.values()) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO strategies (
            strategy_id, org_id, name, model_artifact_version, state, risk_budget_usd,
            circuit_breaker_reason, updated_by, updated_at, latest_signal_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          strat.strategyId,
          strat.orgId,
          strat.name,
          strat.modelArtifactVersion,
          strat.state,
          strat.riskBudgetUsd,
          strat.circuitBreakerReason ?? null,
          strat.updatedBy,
          strat.updatedAt,
          strat.latestSignal ? JSON.stringify(strat.latestSignal) : null
        )
    );
  }

  stmts.push(db.prepare('DELETE FROM reconciliation_reports'));
  for (const rep of store.reconciliationReports) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO reconciliation_reports (
            report_id, org_id, account_id, status, differences_json,
            resolved_by, resolved_note, created_at, resolved_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          rep.reportId,
          rep.orgId,
          rep.accountId,
          rep.status,
          JSON.stringify(rep.differences),
          rep.resolvedBy ?? null,
          rep.resolvedNote ?? null,
          rep.createdAt,
          rep.resolvedAt ?? null
        )
    );
  }

  stmts.push(db.prepare('DELETE FROM audit_events'));
  store.auditEvents.forEach((ev, idx) => {
    stmts.push(
      db
        .prepare(
          `INSERT INTO audit_events (
            event_id, seq_order, org_id, actor_id, actor_role, action, target,
            before_state_json, after_state_json, correlation_id, source_ip,
            device_metadata, result, prev_hash, event_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          ev.eventId,
          idx,
          ev.orgId,
          ev.actorId,
          ev.actorRole,
          ev.action,
          ev.target,
          ev.beforeState !== undefined ? JSON.stringify(ev.beforeState) : null,
          ev.afterState !== undefined ? JSON.stringify(ev.afterState) : null,
          ev.correlationId,
          ev.sourceIp ?? null,
          ev.deviceMetadata ?? null,
          ev.result,
          ev.prevHash,
          ev.eventHash,
          ev.createdAt
        )
    );
  });

  return stmts;
}

export async function flushPlatformStoreToD1(explicitDb?: D1DatabaseLike): Promise<boolean> {
  const db = explicitDb ?? (await resolveD1Database());
  if (!db) return false;

  try {
    const stmts = buildPersistStatements(db);
    await db.batch(stmts);
    return true;
  } catch (err) {
    if (!schemaWarningLogged) {
      schemaWarningLogged = true;
      console.warn(
        '[D1] Failed writing platform state to Cloudflare D1 (ensure 0001_optionx_d1.sql is migrated):',
        err instanceof Error ? err.message : err
      );
    }
    return false;
  }
}

export async function ensureD1Hydrated(explicitDb?: D1DatabaseLike): Promise<{
  connected: boolean;
  source: 'd1' | 'memory';
}> {
  const db = explicitDb ?? (await resolveD1Database());
  if (!db) {
    return { connected: false, source: 'memory' };
  }

  try {
    const results = await db.batch([
      db.prepare('SELECT * FROM platform_state WHERE singleton_id = 1'),
      db.prepare('SELECT * FROM organizations'),
      db.prepare('SELECT * FROM users'),
      db.prepare('SELECT * FROM user_sessions'),
      db.prepare('SELECT * FROM password_reset_tokens'),
      db.prepare('SELECT * FROM accounts'),
      db.prepare('SELECT * FROM risk_limits'),
      db.prepare('SELECT * FROM orders'),
      db.prepare('SELECT * FROM fills'),
      db.prepare('SELECT * FROM positions'),
      db.prepare('SELECT * FROM strategies'),
      db.prepare('SELECT * FROM reconciliation_reports'),
      db.prepare('SELECT * FROM audit_events ORDER BY seq_order ASC'),
    ]);

    const stateRows = results[0]?.results ?? [];
    if (stateRows.length === 0) {
      await flushPlatformStoreToD1(db);
      return { connected: true, source: 'd1' };
    }

    const store = getPlatformStore();
    const ps = stateRows[0]!;
    store.operatingMode = String(ps.operating_mode) as OperatingMode;
    store.featureFlags = parseJsonSafe<PlatformFeatureFlags>(
      ps.feature_flags_json,
      store.featureFlags
    );
    store.haltReason = typeof ps.halt_reason === 'string' ? ps.halt_reason : null;
    store.lastAuditHash = String(ps.last_audit_hash);

    const orgRows = results[1]?.results ?? [];
    if (orgRows.length > 0) {
      store.organizations.clear();
      for (const r of orgRows) {
        const org: OrganizationRecord = {
          orgId: String(r.org_id),
          name: String(r.name),
          tier: String(r.tier) as OrganizationRecord['tier'],
          liveTradingAllowlisted: asBool(r.live_trading_allowlisted),
          billingStatus: String(r.billing_status) as OrganizationRecord['billingStatus'],
          dataRetentionDays: Number(r.data_retention_days ?? 2555),
          createdAt: String(r.created_at),
        };
        store.organizations.set(org.orgId, org);
      }
    }

    const userRows = results[2]?.results ?? [];
    if (userRows.length > 0) {
      store.users.clear();
      for (const r of userRows) {
        const u: UserRecord = {
          userId: String(r.user_id),
          orgId: String(r.org_id),
          email: String(r.email),
          displayName: String(r.display_name),
          passwordHash: String(r.password_hash),
          role: String(r.role) as UserRole,
          mfaEnabled: asBool(r.mfa_enabled),
          passkeyCredentialId: asOptStr(r.passkey_credential_id),
          liveTradingAllowlisted: asBool(r.live_trading_allowlisted),
          isActive: asBool(r.is_active),
          createdAt: String(r.created_at),
        };
        store.users.set(u.userId, u);
      }
    }

    store.sessions.clear();
    for (const r of results[3]?.results ?? []) {
      const s: SessionRecord = {
        sessionId: String(r.session_id),
        userId: String(r.user_id),
        orgId: String(r.org_id),
        role: String(r.role) as UserRole,
        email: String(r.email),
        displayName: String(r.display_name),
        refreshTokenHash: String(r.refresh_token_hash),
        deviceLabel: String(r.device_label),
        sourceIp: asOptStr(r.source_ip),
        mfaVerified: asBool(r.mfa_verified),
        expiresAt: String(r.expires_at),
        revokedAt: asOptStr(r.revoked_at),
        createdAt: String(r.created_at),
        lastSeenAt: String(r.last_seen_at),
      };
      store.sessions.set(s.sessionId, s);
    }

    store.passwordResetTokens.clear();
    for (const r of results[4]?.results ?? []) {
      store.passwordResetTokens.set(String(r.token), {
        userId: String(r.user_id),
        expiresAt: Number(r.expires_at),
      });
    }

    const acctRows = results[5]?.results ?? [];
    if (acctRows.length > 0) {
      store.accounts.clear();
      for (const r of acctRows) {
        const a: AccountRecord = {
          accountId: String(r.account_id),
          orgId: String(r.org_id),
          accountType: String(r.account_type) as AccountRecord['accountType'],
          venue: String(r.venue),
          status: asOptStr(r.status) as AccountRecord['status'],
          cashBalanceUsd: Number(r.cash_balance_usd),
          startingCashUsd: asOptNum(r.starting_cash_usd),
          availableCashUsd: asOptNum(r.available_cash_usd),
          buyingPowerUsd: asOptNum(r.buying_power_usd),
          usedMarginUsd: asOptNum(r.used_margin_usd),
          netLiquidationValueUsd: asOptNum(r.net_liquidation_value_usd),
          realizedPnlUsd: asOptNum(r.realized_pnl_usd),
          unrealizedPnlUsd: asOptNum(r.unrealized_pnl_usd),
          todayFeesUsd: asOptNum(r.today_fees_usd),
          initialEquityUsd: Number(r.initial_equity_usd),
          peakEquityUsd: Number(r.peak_equity_usd),
          dailyPnlUsd: Number(r.daily_pnl_usd),
          maintenanceMarginUsd: Number(r.maintenance_margin_usd),
          reconciliationStatus: String(r.reconciliation_status) as AccountRecord['reconciliationStatus'],
          killSwitchActive: asBool(r.kill_switch_active),
          killSwitchActivatedAt: asOptStr(r.kill_switch_activated_at),
          killSwitchActorId: asOptStr(r.kill_switch_actor_id),
          killSwitchReason: asOptStr(r.kill_switch_reason),
          lastSnapshotAt: String(r.last_snapshot_at),
        };
        store.accounts.set(a.accountId, a);
      }
    }

    const riskRows = results[6]?.results ?? [];
    if (riskRows.length > 0) {
      store.riskLimits.clear();
      for (const r of riskRows) {
        const rl: RiskLimitsConfig = {
          orgId: String(r.org_id),
          maxOrderNotionalUsd: Number(r.max_order_notional_usd),
          maxPositionContracts: Number(r.max_position_contracts),
          maxSymbolExposureUsd: Number(r.max_symbol_exposure_usd),
          maxNetDelta: Number(r.max_net_delta),
          maxNetGamma: Number(r.max_net_gamma),
          maxDrawdownPct: Number(r.max_drawdown_pct),
          maxCashMarginRatio: Number(r.max_cash_margin_ratio),
          maxDailyLossUsd: Number(r.max_daily_loss_usd),
          maxSpreadBps: Number(r.max_spread_bps),
          maxPriceCollarBps: Number(r.max_price_collar_bps ?? 100),
          requireManualApprovalLive: asBool(r.require_manual_approval_live),
          updatedBy: String(r.updated_by),
          updatedAt: String(r.updated_at),
        };
        store.riskLimits.set(rl.orgId, rl);
      }
    }

    store.orders.clear();
    for (const r of results[7]?.results ?? []) {
      const o: OrderRecord = {
        orderId: String(r.order_id),
        idempotencyKey: String(r.idempotency_key),
        clientOrderId: asOptStr(r.client_order_id),
        orgId: String(r.org_id),
        userId: String(r.user_id),
        accountId: String(r.account_id),
        strategyId: String(r.strategy_id),
        strategyTag: asOptStr(r.strategy_tag),
        instrument: String(r.instrument),
        instrumentType: asOptStr(r.instrument_type) as OrderRecord['instrumentType'],
        side: String(r.side) as OrderRecord['side'],
        quantity: Number(r.quantity),
        filledQuantity: Number(r.filled_quantity),
        remainingQuantity: asOptNum(r.remaining_quantity),
        orderType: String(r.order_type) as OrderRecord['orderType'],
        limitPrice: asOptNum(r.limit_price),
        stopPrice: asOptNum(r.stop_price),
        timeInForce: String(r.time_in_force) as OrderRecord['timeInForce'],
        reduceOnly: asBool(r.reduce_only),
        operatingMode: String(r.operating_mode) as OrderRecord['operatingMode'],
        status: String(r.status) as OrderRecord['status'],
        averageFillPrice: asOptNum(r.average_fill_price),
        estimatedFees: asOptNum(r.estimated_fees),
        realizedSlippage: asOptNum(r.realized_slippage),
        rejectionCode: asOptStr(r.rejection_code),
        rejectionReason: asOptStr(r.rejection_reason),
        riskCheckResult: parseOptionalJson<RiskCheckResult>(r.risk_check_json),
        approvalResult: parseOptionalJson<OrderRecord['approvalResult']>(r.approval_json),
        exchangeOrderId: asOptStr(r.exchange_order_id),
        correlationId: String(r.correlation_id),
        createdAt: String(r.created_at),
        updatedAt: asOptStr(r.updated_at),
        submittedAt: asOptStr(r.submitted_at),
        acknowledgedAt: asOptStr(r.acknowledged_at),
        filledAt: asOptStr(r.filled_at),
        cancelledAt: asOptStr(r.cancelled_at),
        finalizedAt: asOptStr(r.finalized_at),
        events: parseOptionalJson<OrderEventRecord[]>(r.events_json),
      };
      store.orders.set(o.orderId, o);
    }

    store.fills = (results[8]?.results ?? []).map(
      (r): FillRecord => ({
        fillId: String(r.fill_id),
        orderId: String(r.order_id),
        orgId: String(r.org_id),
        instrument: String(r.instrument),
        side: String(r.side) as FillRecord['side'],
        fillQty: Number(r.fill_qty),
        fillPriceUsd: Number(r.fill_price_usd),
        feeUsd: Number(r.fee_usd),
        slippageUsd: asOptNum(r.slippage_usd),
        isPaper: asBool(r.is_paper),
        exchangeFillId: asOptStr(r.exchange_fill_id),
        executedAt: String(r.executed_at),
      })
    );

    store.positions.clear();
    for (const r of results[9]?.results ?? []) {
      const p: PositionRecord = {
        positionId: String(r.position_id),
        accountId: String(r.account_id),
        orgId: String(r.org_id),
        instrument: String(r.instrument),
        netQuantity: Number(r.net_quantity),
        side: asOptStr(r.side) as PositionRecord['side'],
        avgEntryPriceUsd: Number(r.avg_entry_price_usd),
        markPriceUsd: Number(r.mark_price_usd),
        marketValueUsd: asOptNum(r.market_value_usd),
        unrealizedPnlUsd: Number(r.unrealized_pnl_usd),
        realizedPnlUsd: Number(r.realized_pnl_usd),
        dailyPnlUsd: asOptNum(r.daily_pnl_usd),
        delta: Number(r.delta),
        gamma: Number(r.gamma),
        theta: asOptNum(r.theta),
        vega: asOptNum(r.vega),
        marginImpactUsd: asOptNum(r.margin_impact_usd),
        updatedAt: String(r.updated_at),
      };
      store.positions.set(`${p.accountId}:${p.instrument}`, p);
    }

    const stratRows = results[10]?.results ?? [];
    if (stratRows.length > 0) {
      store.strategies.clear();
      for (const r of stratRows) {
        const st: StrategyRecord = {
          strategyId: String(r.strategy_id),
          orgId: String(r.org_id),
          name: String(r.name),
          modelArtifactVersion: String(r.model_artifact_version),
          state: String(r.state) as StrategyRecord['state'],
          riskBudgetUsd: Number(r.risk_budget_usd),
          circuitBreakerReason: asOptStr(r.circuit_breaker_reason),
          updatedBy: String(r.updated_by),
          updatedAt: String(r.updated_at),
          latestSignal: parseOptionalJson<StrategyRecord['latestSignal']>(r.latest_signal_json),
        };
        store.strategies.set(st.strategyId, st);
      }
    }

    store.reconciliationReports = (results[11]?.results ?? []).map(
      (r): ReconciliationReport => ({
        reportId: String(r.report_id),
        orgId: String(r.org_id),
        accountId: String(r.account_id),
        status: String(r.status) as ReconciliationReport['status'],
        differences: parseJsonSafe<ReconciliationDifference[]>(r.differences_json, []),
        resolvedBy: asOptStr(r.resolved_by),
        resolvedNote: asOptStr(r.resolved_note),
        createdAt: String(r.created_at),
        resolvedAt: asOptStr(r.resolved_at),
      })
    );

    store.auditEvents = (results[12]?.results ?? []).map(
      (r): AuditEventRecord => ({
        eventId: String(r.event_id),
        orgId: String(r.org_id),
        actorId: String(r.actor_id),
        actorRole: String(r.actor_role) as AuditEventRecord['actorRole'],
        action: String(r.action),
        target: String(r.target),
        beforeState: parseOptionalJson(r.before_state_json),
        afterState: parseOptionalJson(r.after_state_json),
        correlationId: String(r.correlation_id),
        sourceIp: asOptStr(r.source_ip),
        deviceMetadata: asOptStr(r.device_metadata),
        result: String(r.result) as AuditEventRecord['result'],
        prevHash: String(r.prev_hash),
        eventHash: String(r.event_hash),
        createdAt: String(r.created_at),
      })
    );

    return { connected: true, source: 'd1' };
  } catch (err) {
    if (!schemaWarningLogged) {
      schemaWarningLogged = true;
      console.warn(
        '[D1] Failed hydrating from Cloudflare D1 (using in-memory fallback):',
        err instanceof Error ? err.message : err
      );
    }
    return { connected: false, source: 'memory' };
  }
}

export async function withD1Read<T>(fn: () => Promise<T> | T): Promise<T> {
  await ensureD1Hydrated();
  return await fn();
}

export async function withD1Mutation<T>(fn: () => Promise<T> | T): Promise<T> {
  await ensureD1Hydrated();
  try {
    return await fn();
  } finally {
    await flushPlatformStoreToD1();
  }
}

export async function checkD1Readiness(explicitDb?: D1DatabaseLike): Promise<{
  d1Bound: boolean;
  d1Connected: boolean;
  d1Seeded: boolean;
}> {
  const db = explicitDb ?? (await resolveD1Database());
  if (!db) {
    return { d1Bound: false, d1Connected: false, d1Seeded: false };
  }
  try {
    const row = await db.prepare('SELECT operating_mode FROM platform_state WHERE singleton_id = 1').first();
    return {
      d1Bound: true,
      d1Connected: true,
      d1Seeded: Boolean(row),
    };
  } catch {
    return { d1Bound: true, d1Connected: false, d1Seeded: false };
  }
}
