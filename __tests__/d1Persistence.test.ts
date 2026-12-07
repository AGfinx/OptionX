import { afterEach, describe, expect, it } from 'vitest';
import { verifyAuditHashChain } from '@/server/audit/auditService';
import { loginWithPassword } from '@/server/auth/authService';
import {
  checkD1Readiness,
  ensureD1Hydrated,
  flushPlatformStoreToD1,
  setD1DatabaseForTests,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
} from '@/server/db/d1Persistence';
import {
  getPlatformStore,
  resetPlatformStoreForTests,
} from '@/server/db/platformStore';
import { createAndSubmitOrder } from '@/server/oms/orderService';
import { changeOperatingMode } from '@/server/system/systemService';

/**
 * Lightweight relational table-backed D1 mock simulating Cloudflare D1 prepared statements & atomic batch().
 */
function createMockD1(): D1DatabaseLike {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    platform_state: [],
    organizations: [],
    users: [],
    user_sessions: [],
    password_reset_tokens: [],
    accounts: [],
    risk_limits: [],
    orders: [],
    fills: [],
    positions: [],
    strategies: [],
    reconciliation_reports: [],
    audit_events: [],
  };

  const execSql = (sql: string, params: unknown[]) => {
    const clean = sql.replace(/\s+/g, ' ').trim();

    if (clean.startsWith('SELECT * FROM ')) {
      const m = clean.match(/^SELECT \* FROM (\w+)/);
      const tbl = m?.[1] ?? '';
      return { results: [...(tables[tbl] ?? [])], success: true };
    }
    if (clean.startsWith('SELECT operating_mode FROM platform_state')) {
      return { results: [...(tables.platform_state ?? [])], success: true };
    }
    if (clean.startsWith('DELETE FROM ')) {
      const m = clean.match(/^DELETE FROM (\w+)/);
      const tbl = m?.[1] ?? '';
      if (tables[tbl]) tables[tbl] = [];
      return { results: [], success: true };
    }

    const insertMatch = clean.match(
      /^INSERT(?:\s+OR\s+REPLACE)?\s+INTO\s+(\w+)\s*\(([^)]+)\)\s+VALUES\s*\(([^)]+)\)/i
    );
    if (insertMatch) {
      const tbl = insertMatch[1]!;
      const cols = insertMatch[2]!.split(',').map((c) => c.trim());
      const valsRaw = insertMatch[3]!.split(',').map((v) => v.trim());
      const row: Record<string, unknown> = {};
      let pIdx = 0;
      cols.forEach((col, i) => {
        const token = valsRaw[i];
        row[col] = token === '?' ? params[pIdx++] : Number(token);
      });

      const pkMap: Record<string, string> = {
        platform_state: 'singleton_id',
        organizations: 'org_id',
        users: 'user_id',
        user_sessions: 'session_id',
        password_reset_tokens: 'token',
        accounts: 'account_id',
        risk_limits: 'org_id',
        orders: 'order_id',
        fills: 'fill_id',
        positions: 'position_id',
        strategies: 'strategy_id',
        reconciliation_reports: 'report_id',
        audit_events: 'event_id',
      };
      const pk = pkMap[tbl];
      if (!tables[tbl]) tables[tbl] = [];
      if (clean.includes('OR REPLACE') && pk) {
        tables[tbl] = tables[tbl]!.filter((r) => r[pk] !== row[pk]);
      }
      tables[tbl]!.push(row);
      return { results: [], success: true };
    }

    return { results: [], success: true };
  };

  const makeStmt = (
    sql: string,
    params: unknown[] = []
  ): D1PreparedStatementLike & { __exec: () => { results?: Record<string, unknown>[]; success?: boolean } } => ({
    bind: (...values: unknown[]) => makeStmt(sql, values),
    all: async <T = Record<string, unknown>>() => execSql(sql, params) as { results?: T[]; success?: boolean },
    first: async <T = Record<string, unknown>>() =>
      ((execSql(sql, params).results?.[0] ?? null) as T | null),
    run: async () => {
      execSql(sql, params);
      return { success: true };
    },
    __exec: () => execSql(sql, params),
  });

  return {
    prepare: (query: string) => makeStmt(query),
    batch: async <T = Record<string, unknown>>(statements: D1PreparedStatementLike[]) =>
      statements.map(
        (s) =>
          (s as ReturnType<typeof makeStmt>).__exec() as {
            results?: T[];
            success?: boolean;
          }
      ),
  };
}

describe('Cloudflare D1 persistence & isolate rehydration', () => {
  afterEach(() => {
    setD1DatabaseForTests(undefined);
    resetPlatformStoreForTests();
  });

  it('auto-seeds empty D1 and survives isolate restart without losing mode, orders, fills, positions, or audit chain', async () => {
    resetPlatformStoreForTests();
    const mockD1 = createMockD1();
    setD1DatabaseForTests(mockD1);

    // 1. Fresh D1 auto-seeds initial platform state & demo accounts
    const initial = await ensureD1Hydrated();
    expect(initial).toEqual({ connected: true, source: 'd1' });

    const ready = await checkD1Readiness();
    expect(ready).toEqual({ d1Bound: true, d1Connected: true, d1Seeded: true });

    // 2. Authenticate -> enable PAPER_TRADING -> execute simulated MARKET BUY order
    const loginRes = loginWithPassword({
      email: 'trader@hyperiv.local',
      password: 'HyperIV-Dev!2026',
      deviceLabel: 'vitest-d1',
      sourceIp: '127.0.0.1',
    });
    expect(loginRes.ok).toBe(true);
    if (!loginRes.ok) return;
    const actor = getPlatformStore().users.get(loginRes.session.userId);
    expect(actor).toBeDefined();
    if (!actor) return;

    changeOperatingMode({
      nextMode: 'PAPER_TRADING',
      actor,
      reason: 'D1 persistence integration test',
    });

    const submitted = await createAndSubmitOrder({
      user: actor,
      request: {
        idempotencyKey: 'd1-persist-order-1',
        clientOrderId: 'cid-d1-1',
        strategyId: 'strat-manual-options',
        instrument: 'BTC-25DEC26-96000-C',
        side: 'BUY',
        quantity: 2,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        marketContext: {
          bid: 1480,
          ask: 1520,
          markUsd: 1500,
          spotPrice: 95_000,
          dataAgeMs: 40,
          exchangeConnected: true,
        },
      },
    });
    expect(submitted.order.status).toBe('FILLED');
    const saved = await flushPlatformStoreToD1();
    expect(saved).toBe(true);

    const storeBeforeRestart = getPlatformStore();
    const cashBefore = storeBeforeRestart.accounts.get('acct-paper-alpha')?.cashBalanceUsd;
    const auditCountBefore = storeBeforeRestart.auditEvents.length;

    // 3. Simulate Worker isolate cold start by wiping in-memory store
    resetPlatformStoreForTests();
    expect(getPlatformStore().operatingMode).toBe('READ_ONLY');
    expect(getPlatformStore().orders.size).toBe(0);
    expect(getPlatformStore().positions.size).toBe(0);

    // 4. Rehydrate from D1 -> full state restored cleanly
    const rehydrated = await ensureD1Hydrated();
    expect(rehydrated).toEqual({ connected: true, source: 'd1' });

    const restored = getPlatformStore();
    expect(restored.operatingMode).toBe('PAPER_TRADING');
    expect(restored.sessions.has(loginRes.session.sessionId)).toBe(true);
    expect(restored.orders.get(submitted.order.orderId)?.status).toBe('FILLED');
    expect(restored.fills).toHaveLength(1);
    expect(restored.positions.get('acct-paper-alpha:BTC-25DEC26-96000-C')?.netQuantity).toBe(2);
    expect(restored.accounts.get('acct-paper-alpha')?.cashBalanceUsd).toBe(cashBefore);
    expect(restored.auditEvents).toHaveLength(auditCountBefore);
    expect(verifyAuditHashChain().valid).toBe(true);
  });
});
