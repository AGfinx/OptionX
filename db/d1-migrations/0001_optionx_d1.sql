-- 0001_optionx_d1.sql
-- Cloudflare D1 (SQLite) Relational Schema for OptionX Platform & Paper Trading

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS platform_state (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  operating_mode TEXT NOT NULL,
  feature_flags_json TEXT NOT NULL,
  halt_reason TEXT,
  last_audit_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organizations (
  org_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tier TEXT NOT NULL,
  live_trading_allowlisted INTEGER NOT NULL DEFAULT 0,
  billing_status TEXT NOT NULL,
  data_retention_days INTEGER NOT NULL DEFAULT 2555,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  passkey_credential_id TEXT,
  live_trading_allowlisted INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_users_org ON users(org_id);

CREATE TABLE IF NOT EXISTS user_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  role TEXT NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL,
  device_label TEXT NOT NULL,
  source_ip TEXT,
  mfa_verified INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_sessions_user ON user_sessions(user_id);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  account_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  account_type TEXT NOT NULL,
  venue TEXT NOT NULL,
  status TEXT,
  cash_balance_usd REAL NOT NULL,
  starting_cash_usd REAL,
  available_cash_usd REAL,
  buying_power_usd REAL,
  used_margin_usd REAL,
  net_liquidation_value_usd REAL,
  realized_pnl_usd REAL,
  unrealized_pnl_usd REAL,
  today_fees_usd REAL,
  initial_equity_usd REAL NOT NULL,
  peak_equity_usd REAL NOT NULL,
  daily_pnl_usd REAL NOT NULL,
  maintenance_margin_usd REAL NOT NULL,
  reconciliation_status TEXT NOT NULL,
  kill_switch_active INTEGER NOT NULL DEFAULT 0,
  kill_switch_activated_at TEXT,
  kill_switch_actor_id TEXT,
  kill_switch_reason TEXT,
  last_snapshot_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_accounts_org ON accounts(org_id);

CREATE TABLE IF NOT EXISTS risk_limits (
  org_id TEXT PRIMARY KEY,
  max_order_notional_usd REAL NOT NULL,
  max_position_contracts REAL NOT NULL,
  max_symbol_exposure_usd REAL NOT NULL,
  max_net_delta REAL NOT NULL,
  max_net_gamma REAL NOT NULL,
  max_drawdown_pct REAL NOT NULL,
  max_cash_margin_ratio REAL NOT NULL,
  max_daily_loss_usd REAL NOT NULL,
  max_spread_bps REAL NOT NULL,
  require_manual_approval_live INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL,
  client_order_id TEXT,
  org_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  strategy_id TEXT NOT NULL,
  strategy_tag TEXT,
  instrument TEXT NOT NULL,
  instrument_type TEXT,
  side TEXT NOT NULL,
  quantity REAL NOT NULL,
  filled_quantity REAL NOT NULL,
  remaining_quantity REAL,
  order_type TEXT NOT NULL,
  limit_price REAL,
  stop_price REAL,
  time_in_force TEXT NOT NULL,
  reduce_only INTEGER NOT NULL DEFAULT 0,
  operating_mode TEXT NOT NULL,
  status TEXT NOT NULL,
  average_fill_price REAL,
  estimated_fees REAL,
  realized_slippage REAL,
  rejection_code TEXT,
  rejection_reason TEXT,
  risk_check_json TEXT,
  approval_json TEXT,
  exchange_order_id TEXT,
  correlation_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  submitted_at TEXT,
  acknowledged_at TEXT,
  filled_at TEXT,
  cancelled_at TEXT,
  finalized_at TEXT,
  events_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_d1_orders_org_created ON orders(org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_d1_orders_idemp ON orders(org_id, idempotency_key);

CREATE TABLE IF NOT EXISTS fills (
  fill_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  instrument TEXT NOT NULL,
  side TEXT NOT NULL,
  fill_qty REAL NOT NULL,
  fill_price_usd REAL NOT NULL,
  fee_usd REAL NOT NULL,
  slippage_usd REAL,
  is_paper INTEGER NOT NULL DEFAULT 1,
  exchange_fill_id TEXT,
  executed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_fills_org ON fills(org_id, executed_at DESC);

CREATE TABLE IF NOT EXISTS positions (
  position_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  instrument TEXT NOT NULL,
  net_quantity REAL NOT NULL,
  side TEXT,
  avg_entry_price_usd REAL NOT NULL,
  mark_price_usd REAL NOT NULL,
  market_value_usd REAL,
  unrealized_pnl_usd REAL NOT NULL,
  realized_pnl_usd REAL NOT NULL,
  daily_pnl_usd REAL,
  delta REAL NOT NULL,
  gamma REAL NOT NULL,
  theta REAL,
  vega REAL,
  margin_impact_usd REAL,
  updated_at TEXT NOT NULL,
  UNIQUE (account_id, instrument)
);
CREATE INDEX IF NOT EXISTS idx_d1_positions_org ON positions(org_id);

CREATE TABLE IF NOT EXISTS strategies (
  strategy_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  model_artifact_version TEXT NOT NULL,
  state TEXT NOT NULL,
  risk_budget_usd REAL NOT NULL,
  circuit_breaker_reason TEXT,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  latest_signal_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_d1_strategies_org ON strategies(org_id);

CREATE TABLE IF NOT EXISTS reconciliation_reports (
  report_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  status TEXT NOT NULL,
  differences_json TEXT NOT NULL,
  resolved_by TEXT,
  resolved_note TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_events (
  event_id TEXT PRIMARY KEY,
  seq_order INTEGER NOT NULL,
  org_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  before_state_json TEXT,
  after_state_json TEXT,
  correlation_id TEXT NOT NULL,
  source_ip TEXT,
  device_metadata TEXT,
  result TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  event_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_d1_audit_org_seq ON audit_events(org_id, seq_order ASC);
