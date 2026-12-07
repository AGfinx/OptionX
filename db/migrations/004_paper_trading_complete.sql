-- 004_paper_trading_complete.sql
-- Completes relational PostgreSQL (Hyperdrive) & D1-compatible metadata schema for OptionX Paper Trading

-- 1. Paper Accounts & Balances
CREATE TABLE IF NOT EXISTS paper_accounts (
  account_id TEXT PRIMARY KEY REFERENCES accounts(account_id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(org_id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Primary Paper Account',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'KILLED', 'FLATTENING', 'RECONCILIATION_REQUIRED')),
  starting_cash_usd NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00,
  kill_switch_active BOOLEAN NOT NULL DEFAULT FALSE,
  kill_switch_activated_at TIMESTAMPTZ,
  kill_switch_actor_id TEXT,
  kill_switch_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS paper_account_balances (
  balance_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES paper_accounts(account_id) ON DELETE CASCADE,
  currency TEXT NOT NULL DEFAULT 'USD',
  starting_cash_usd NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00,
  available_cash_usd NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00,
  buying_power_usd NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00,
  used_margin_usd NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  maintenance_margin_usd NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  net_liquidation_value_usd NUMERIC(18, 2) NOT NULL DEFAULT 1000000.00,
  realized_pnl_usd NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  unrealized_pnl_usd NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  today_fees_usd NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, currency)
);

CREATE TABLE IF NOT EXISTS paper_account_settings (
  account_id TEXT PRIMARY KEY REFERENCES paper_accounts(account_id) ON DELETE CASCADE,
  default_slippage_bps NUMERIC(8, 2) NOT NULL DEFAULT 5.00,
  taker_fee_bps NUMERIC(8, 2) NOT NULL DEFAULT 5.00,
  maker_fee_bps NUMERIC(8, 2) NOT NULL DEFAULT 3.00,
  partial_fill_threshold_qty NUMERIC(18, 4) NOT NULL DEFAULT 5.0000,
  require_confirmation_disclosure BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Instruments & Market Snapshots (can be mirrored in D1 for read-heavy config)
CREATE TABLE IF NOT EXISTS instruments (
  symbol TEXT PRIMARY KEY,
  underlying TEXT NOT NULL CHECK (underlying IN ('BTC', 'ETH')),
  instrument_type TEXT NOT NULL CHECK (instrument_type IN ('option', 'spot')),
  option_type TEXT CHECK (option_type IN ('call', 'put')),
  strike NUMERIC(18, 4),
  expiry_code TEXT,
  expiration_timestamp BIGINT,
  tick_size NUMERIC(18, 8) NOT NULL DEFAULT 0.0005,
  venue TEXT NOT NULL DEFAULT 'deribit',
  is_tradable BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS market_snapshots (
  snapshot_id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL REFERENCES instruments(symbol) ON DELETE CASCADE,
  data_source TEXT NOT NULL CHECK (data_source IN ('LIVE DATA', 'PAPER MARKET', 'DEMO DATA')),
  bid_usd NUMERIC(18, 4),
  ask_usd NUMERIC(18, 4),
  mark_price_usd NUMERIC(18, 4),
  last_price_usd NUMERIC(18, 4),
  spot_price_usd NUMERIC(18, 4),
  implied_volatility NUMERIC(10, 6),
  delta NUMERIC(12, 6),
  gamma NUMERIC(14, 8),
  theta NUMERIC(14, 6),
  vega NUMERIC(14, 6),
  age_ms INTEGER NOT NULL DEFAULT 0,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Extend Orders for Full Paper Execution Fields
ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_order_id TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS instrument_type TEXT NOT NULL DEFAULT 'option';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS remaining_quantity NUMERIC(18, 6) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stop_price NUMERIC(18, 8);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS reduce_only BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS strategy_tag TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS average_fill_price NUMERIC(18, 4);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS estimated_fees NUMERIC(18, 4) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS realized_slippage NUMERIC(18, 4) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rejection_code TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_account_client_order_id
  ON orders(account_id, client_order_id)
  WHERE client_order_id IS NOT NULL;

-- 4. Order Lifecycle Timeline & Risk Decisions
CREATE TABLE IF NOT EXISTS order_events (
  event_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(account_id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('SUBMITTED', 'VALIDATED', 'ACCEPTED', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED', 'REJECTED', 'TRIGGERED')
  ),
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id, created_at);

CREATE TABLE IF NOT EXISTS risk_decisions (
  decision_id TEXT PRIMARY KEY,
  order_id TEXT REFERENCES orders(order_id) ON DELETE SET NULL,
  org_id TEXT NOT NULL REFERENCES organizations(org_id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(account_id) ON DELETE CASCADE,
  action_type TEXT NOT NULL CHECK (action_type IN ('PREVIEW', 'SUBMIT', 'CLOSE', 'FLATTEN')),
  approved BOOLEAN NOT NULL,
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  checks JSONB NOT NULL DEFAULT '[]'::jsonb,
  correlation_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_risk_decisions_account ON risk_decisions(account_id, created_at DESC);
