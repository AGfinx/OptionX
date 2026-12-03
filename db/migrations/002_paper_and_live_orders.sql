-- 002_paper_and_live_orders.sql
-- Phase 2 & Phase 3: Paper Accounts, Server-Side Risk Limits, Order State Machine, and Fills

CREATE TABLE IF NOT EXISTS risk_limits (
  org_id TEXT PRIMARY KEY REFERENCES organizations(org_id) ON DELETE CASCADE,
  max_order_notional_usd NUMERIC(18, 2) NOT NULL DEFAULT 25000.00,
  max_position_contracts NUMERIC(18, 4) NOT NULL DEFAULT 10.0000,
  max_symbol_exposure_usd NUMERIC(18, 2) NOT NULL DEFAULT 50000.00,
  max_net_delta NUMERIC(18, 4) NOT NULL DEFAULT 2.5000,
  max_net_gamma NUMERIC(18, 6) NOT NULL DEFAULT 0.050000,
  max_drawdown_pct NUMERIC(8, 4) NOT NULL DEFAULT 0.0500, -- 5% strict server limit
  max_cash_margin_ratio NUMERIC(8, 4) NOT NULL DEFAULT 0.5000, -- 50% strict server limit
  max_daily_loss_usd NUMERIC(18, 2) NOT NULL DEFAULT 25000.00,
  max_spread_bps NUMERIC(10, 2) NOT NULL DEFAULT 250.00,
  require_manual_approval_live BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS accounts (
  account_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(org_id) ON DELETE CASCADE,
  account_type TEXT NOT NULL CHECK (account_type IN ('PAPER', 'CONTROLLED_LIVE')),
  venue TEXT NOT NULL,
  cash_balance_usd NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00,
  initial_equity_usd NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00,
  peak_equity_usd NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00,
  daily_pnl_usd NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  maintenance_margin_usd NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  reconciliation_status TEXT NOT NULL DEFAULT 'SYNCED' CHECK (
    reconciliation_status IN ('SYNCED', 'RECONCILIATION_REQUIRED')
  ),
  last_snapshot_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL,
  org_id TEXT NOT NULL REFERENCES organizations(org_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(user_id),
  account_id TEXT NOT NULL REFERENCES accounts(account_id),
  strategy_id TEXT NOT NULL,
  instrument TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
  quantity NUMERIC(18, 6) NOT NULL CHECK (quantity > 0),
  filled_quantity NUMERIC(18, 6) NOT NULL DEFAULT 0,
  order_type TEXT NOT NULL CHECK (order_type IN ('LIMIT', 'MARKET')),
  limit_price NUMERIC(18, 8),
  time_in_force TEXT NOT NULL CHECK (time_in_force IN ('GTC', 'IOC', 'FOK')),
  operating_mode TEXT NOT NULL CHECK (
    operating_mode IN ('PAPER_TRADING', 'CONTROLLED_LIVE_TRADING')
  ),
  status TEXT NOT NULL CHECK (
    status IN (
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
      'RECONCILIATION_REQUIRED'
    )
  ),
  risk_check_result JSONB,
  approval_result JSONB,
  exchange_order_id TEXT,
  correlation_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  filled_at TIMESTAMPTZ,
  finalized_at TIMESTAMPTZ,
  UNIQUE (org_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_orders_org_status ON orders(org_id, status);

CREATE TABLE IF NOT EXISTS fills (
  fill_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(org_id),
  instrument TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
  fill_qty NUMERIC(18, 6) NOT NULL,
  fill_price_usd NUMERIC(18, 4) NOT NULL,
  fee_usd NUMERIC(18, 4) NOT NULL DEFAULT 0,
  is_paper BOOLEAN NOT NULL DEFAULT TRUE,
  exchange_fill_id TEXT,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS positions (
  position_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(account_id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(org_id),
  instrument TEXT NOT NULL,
  net_quantity NUMERIC(18, 6) NOT NULL DEFAULT 0,
  avg_entry_price_usd NUMERIC(18, 4) NOT NULL DEFAULT 0,
  realized_pnl_usd NUMERIC(18, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, instrument)
);
