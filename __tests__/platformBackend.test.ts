import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  listAuditEventsForOrg,
  verifyAuditHashChain,
} from '@/server/audit/auditService';
import {
  hasPermission,
  loginWithPassword,
  revokeSession,
  rotateRefreshSession,
  verifySessionMfa,
  verifySignedAccessToken,
} from '@/server/auth/authService';
import {
  getPlatformStore,
  resetPlatformStoreForTests,
} from '@/server/db/platformStore';
import { TestFaultExchangeAdapter } from '@/server/exchanges/exchangeAdapter';
import {
  approvePendingOrder,
  cancelOrderById,
  createAndSubmitOrder,
  listOrdersForOrg,
} from '@/server/oms/orderService';
import {
  replayPaperEvents,
  resolveReconciliationManually,
  runAccountReconciliation,
} from '@/server/portfolio/reconciliationService';
import { evaluateAccountCircuitBreakers } from '@/server/risk/riskEngine';
import { redactSecrets } from '@/server/observability/logger';
import { transitionStrategyState } from '@/server/strategies/strategyService';
import {
  changeOperatingMode,
  engageGlobalHalt,
} from '@/server/system/systemService';

describe('Commercial Platform Security, RBAC, OMS, Risk, Reconciliation & Audit', () => {
  beforeEach(() => {
    resetPlatformStoreForTests();
  });

  it('defaults to READ_ONLY mode with controlled live trading disabled', () => {
    const store = getPlatformStore();
    expect(store.operatingMode).toBe('READ_ONLY');
    expect(store.featureFlags.controlledLiveTradingEnabled).toBe(false);
  });

  it('validates SQL migration files exist and define required tables and triggers', () => {
    const migDir = path.join(process.cwd(), 'db', 'migrations');
    const files = fs.readdirSync(migDir).sort();
    expect(files).toEqual([
      '001_initial_commercial_schema.sql',
      '002_paper_and_live_orders.sql',
      '003_reconciliation_and_strategies.sql',
      '004_paper_trading_complete.sql',
    ]);
    const sql1 = fs.readFileSync(path.join(migDir, files[0]!), 'utf8');
    expect(sql1).toContain('prevent_audit_mutation');
    expect(sql1).toContain('CREATE TABLE IF NOT EXISTS audit_events');
  });

  it('enforces authentication, MFA, refresh-token rotation with reuse detection, and RBAC', () => {
    const login = loginWithPassword({
      email: 'trader@hyperiv.local',
      password: 'HyperIV-Dev!2026',
    });
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    expect(login.session.mfaVerified).toBe(false);
    expect(verifySessionMfa(login.session, 'wrong')).toBe(false);
    expect(verifySessionMfa(login.session, '123456')).toBe(true);

    const verified = verifySignedAccessToken(login.accessToken);
    expect(verified?.userId).toBe('usr-trader');

    const rotated = rotateRefreshSession({
      sessionId: login.session.sessionId,
      refreshToken: login.refreshToken,
    });
    expect(rotated.ok).toBe(true);

    // Reusing old refresh token must revoke the session
    const replayAttempt = rotateRefreshSession({
      sessionId: login.session.sessionId,
      refreshToken: login.refreshToken,
    });
    expect(replayAttempt.ok).toBe(false);
    expect(verifySignedAccessToken(login.accessToken)).toBeNull();

    // RBAC checks
    expect(hasPermission('VIEWER', 'view_market_data')).toBe(true);
    expect(hasPermission('VIEWER', 'create_paper_order')).toBe(false);
    expect(hasPermission('TRADER', 'enable_live_trading')).toBe(false);
    expect(hasPermission('RISK_MANAGER', 'halt_system')).toBe(true);
    expect(hasPermission('PLATFORM_ADMIN', 'enable_live_trading')).toBe(true);
  });

  it('blocks non-admins from enabling CONTROLLED_LIVE_TRADING and allows paper flow', async () => {
    const store = getPlatformStore();
    const trader = store.users.get('usr-trader')!;
    const admin = store.users.get('usr-admin')!;

    expect(() =>
      changeOperatingMode({
        nextMode: 'CONTROLLED_LIVE_TRADING',
        actor: trader,
        enableControlledLiveFlag: true,
      })
    ).toThrow(/FORBIDDEN/);

    // Switch to PAPER_TRADING as trader
    const snap = changeOperatingMode({
      nextMode: 'PAPER_TRADING',
      actor: trader,
    });
    expect(snap.operatingMode).toBe('PAPER_TRADING');

    // Only PLATFORM_ADMIN can enable controlled live
    const liveSnap = changeOperatingMode({
      nextMode: 'CONTROLLED_LIVE_TRADING',
      actor: admin,
      enableControlledLiveFlag: true,
    });
    expect(liveSnap.operatingMode).toBe('CONTROLLED_LIVE_TRADING');
  });

  it('enforces idempotency, duplicate prevention, partial fills, and deterministic paper replay', async () => {
    const store = getPlatformStore();
    const trader = store.users.get('usr-trader')!;
    changeOperatingMode({ nextMode: 'PAPER_TRADING', actor: trader });

    const req = {
      idempotencyKey: 'idemp-key-0001',
      strategyId: 'strat-manual-options',
      instrument: 'BTC-25DEC26-53000-C',
      side: 'BUY' as const,
      quantity: 8,
      orderType: 'LIMIT' as const,
      limitPrice: 0.05,
      timeInForce: 'GTC' as const,
      marketContext: {
        bid: 0.04,
        ask: 0.045,
        markUsd: 2400,
        spotPrice: 53000,
        dataAgeMs: 100,
        exchangeConnected: true,
        instrumentActive: true,
      },
    };

    const first = await createAndSubmitOrder({ user: trader, request: req });
    expect(first.idempotentReplay).toBe(false);
    expect(first.order.status).toBe('PARTIALLY_FILLED');
    expect(first.order.filledQuantity).toBeCloseTo(4.8, 3);

    // Same idempotency key returns same order without creating a second fill
    const replay = await createAndSubmitOrder({ user: trader, request: req });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.order.orderId).toBe(first.order.orderId);

    // Different idempotency key within 5s with identical params triggers duplicate_order_detection block
    const dup = await createAndSubmitOrder({
      user: trader,
      request: { ...req, idempotencyKey: 'idemp-key-0002' },
    });
    expect(dup.order.status).toBe('REJECTED');
    expect(
      dup.order.riskCheckResult?.checks.find((c) => c.name === 'duplicate_order_detection')
        ?.status
    ).toBe('block');

    // Deterministic replay matches paper account balance
    const acct = store.accounts.get('acct-paper-alpha')!;
    const replayed = replayPaperEvents('org-hyperiv-alpha', acct.accountId);
    expect(replayed.fillCount).toBe(1);
    expect(replayed.replayedCashUsd).toBeCloseTo(acct.cashBalanceUsd, 2);
  });

  it('requires manual approval in CONTROLLED_LIVE_TRADING and marks timeouts RECONCILIATION_REQUIRED', async () => {
    const store = getPlatformStore();
    const trader = store.users.get('usr-trader')!;
    const riskMgr = store.users.get('usr-risk')!;
    const admin = store.users.get('usr-admin')!;

    changeOperatingMode({
      nextMode: 'CONTROLLED_LIVE_TRADING',
      actor: admin,
      enableControlledLiveFlag: true,
    });
    store.accounts.set('acct-live-org-hyperiv-alpha', {
      accountId: 'acct-live-org-hyperiv-alpha',
      orgId: 'org-hyperiv-alpha',
      accountType: 'CONTROLLED_LIVE',
      venue: 'deribit',
      cashBalanceUsd: 250_000,
      initialEquityUsd: 250_000,
      peakEquityUsd: 250_000,
      dailyPnlUsd: 0,
      maintenanceMarginUsd: 0,
      reconciliationStatus: 'SYNCED',
      lastSnapshotAt: new Date().toISOString(),
    });
    transitionStrategyState({
      strategyId: 'strat-manual-options',
      nextState: 'LIVE_ENABLED',
      actor: riskMgr,
    });

    const created = await createAndSubmitOrder({
      user: trader,
      request: {
        idempotencyKey: 'live-idemp-0001',
        strategyId: 'strat-manual-options',
        instrument: 'BTC-25DEC26-53000-C',
        side: 'BUY',
        quantity: 1,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        marketContext: {
          markUsd: 2000,
          spotPrice: 53000,
          dataAgeMs: 50,
          exchangeConnected: true,
          instrumentActive: true,
        },
      },
    });
    expect(created.order.status).toBe('PENDING_APPROVAL');

    // Trader cannot approve own live order
    await expect(
      approvePendingOrder({
        orderId: created.order.orderId,
        approver: trader,
        approve: true,
      })
    ).rejects.toThrow(/FORBIDDEN/);

    // Approve with timeout fault adapter -> RECONCILIATION_REQUIRED
    const afterTimeout = await approvePendingOrder({
      orderId: created.order.orderId,
      approver: riskMgr,
      approve: true,
      adapterOverride: new TestFaultExchangeAdapter({ submitTimeout: true }),
    });
    expect(afterTimeout.status).toBe('RECONCILIATION_REQUIRED');

    // New orders must be blocked while account is RECONCILIATION_REQUIRED
    const blockedWhileRecon = await createAndSubmitOrder({
      user: trader,
      request: {
        idempotencyKey: 'live-idemp-0002',
        strategyId: 'strat-manual-options',
        instrument: 'BTC-25DEC26-53000-C',
        side: 'SELL',
        quantity: 1,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        marketContext: { markUsd: 2000, spotPrice: 53000, dataAgeMs: 50 },
      },
    });
    expect(blockedWhileRecon.order.status).toBe('REJECTED');

    // Clear reconciliation status and test cancel failure -> RECONCILIATION_REQUIRED
    store.accounts.get('acct-live-org-hyperiv-alpha')!.reconciliationStatus = 'SYNCED';
    const ord2 = await createAndSubmitOrder({
      user: trader,
      request: {
        idempotencyKey: 'live-idemp-0003',
        strategyId: 'strat-manual-options',
        instrument: 'BTC-25DEC26-53000-C',
        side: 'SELL',
        quantity: 2,
        orderType: 'LIMIT',
        limitPrice: 0.05,
        timeInForce: 'GTC',
        marketContext: { markUsd: 2000, spotPrice: 53000, dataAgeMs: 50 },
      },
    });
    expect(ord2.order.status).toBe('PENDING_APPROVAL');
    const partialAck = await approvePendingOrder({
      orderId: ord2.order.orderId,
      approver: riskMgr,
      approve: true,
      adapterOverride: new TestFaultExchangeAdapter({ partialFillRatio: 0.5 }),
    });
    expect(partialAck.status).toBe('PARTIALLY_FILLED');

    await expect(
      cancelOrderById({
        orderId: ord2.order.orderId,
        actor: trader,
        adapterOverride: new TestFaultExchangeAdapter({ cancelFails: true }),
      })
    ).resolves.toMatchObject({ status: 'RECONCILIATION_REQUIRED' });
  });

  it('detects reconciliation mismatch, halts strategies, and enforces tenant isolation & audit chain', async () => {
    const store = getPlatformStore();
    const trader = store.users.get('usr-trader')!;
    const riskMgr = store.users.get('usr-risk')!;
    const betaTrader = store.users.get('usr-beta-trader')!;

    changeOperatingMode({ nextMode: 'PAPER_TRADING', actor: trader });

    // Mismatch balance triggers RECONCILIATION_REQUIRED + halts strategies
    const report = await runAccountReconciliation({
      orgId: 'org-hyperiv-alpha',
      accountId: 'acct-paper-alpha',
      actor: riskMgr,
      adapterOverride: new TestFaultExchangeAdapter({ overrideCashBalanceUsd: 912_345 }),
    });
    expect(report.status).toBe('RECONCILIATION_REQUIRED');
    expect(store.strategies.get('strat-manual-options')?.state).toBe('HALTED');

    // Manual resolve restores SYNCED
    const resolved = resolveReconciliationManually({
      reportId: report.reportId,
      actor: riskMgr,
      note: 'Verified venue settlement adjustment',
    });
    expect(resolved.status).toBe('RESOLVED');

    // Tenant isolation: betaTrader cannot see org-hyperiv-alpha orders or sessions
    await createAndSubmitOrder({
      user: trader,
      request: {
        idempotencyKey: 'alpha-order-0001',
        strategyId: 'strat-manual-options',
        instrument: 'BTC-25DEC26-53000-C',
        side: 'BUY',
        quantity: 1,
        orderType: 'MARKET',
        timeInForce: 'IOC',
        marketContext: { markUsd: 2000, dataAgeMs: 10 },
      },
    });
    expect(listOrdersForOrg(betaTrader.orgId)).toHaveLength(0);

    // 5% drawdown circuit breaker trips automatically
    const acct = store.accounts.get('acct-paper-alpha')!;
    acct.dailyPnlUsd = -60_000; // >5% of 1M peak
    const cb = evaluateAccountCircuitBreakers('org-hyperiv-alpha', acct);
    expect(cb.tripped).toBe(true);
    expect(store.strategies.get('strat-manual-options')?.state).toBe('HALTED');

    // Global kill switch
    const halt = engageGlobalHalt({ actor: riskMgr, reason: 'Drawdown breach drill' });
    expect(halt.operatingMode).toBe('HALTED');

    // Audit hash chain integrity & secret redaction
    expect(verifyAuditHashChain().valid).toBe(true);
    expect(listAuditEventsForOrg('org-hyperiv-alpha').length).toBeGreaterThan(3);

    const redacted = redactSecrets({
      apiSecret: 'super-secret-value',
      nested: { Authorization: 'Bearer abc123xyz' },
      safeField: 'ok',
    });
    expect(redacted.apiSecret).toBe('[REDACTED]');
    expect(redacted.nested.Authorization).toBe('[REDACTED]');
    expect(redacted.safeField).toBe('ok');

    // Session revocation
    const login = loginWithPassword({
      email: 'viewer@hyperiv.local',
      password: 'HyperIV-Dev!2026',
    });
    expect(login.ok).toBe(true);
    if (login.ok) {
      expect(
        revokeSession(login.session.sessionId, {
          userId: 'usr-viewer',
          orgId: 'org-hyperiv-alpha',
          role: 'VIEWER',
        })
      ).toBe(true);
    }
  });
});
