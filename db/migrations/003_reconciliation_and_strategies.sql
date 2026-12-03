-- 003_reconciliation_and_strategies.sql
-- Strategy States, Versioned Signals, Circuit Breakers, Reconciliation Reports, and Secret Metadata

CREATE TABLE IF NOT EXISTS strategies (
  strategy_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(org_id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  model_artifact_version TEXT NOT NULL,
  state TEXT NOT NULL CHECK (
    state IN (
      'DISABLED',
      'RESEARCH_ONLY',
      'PAPER_ENABLED',
      'LIVE_PENDING_APPROVAL',
      'LIVE_ENABLED',
      'PAUSED',
      'HALTED'
    )
  ),
  risk_budget_usd NUMERIC(18, 2) NOT NULL DEFAULT 25000.00,
  circuit_breaker_reason TEXT,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS strategy_signals (
  signal_id TEXT PRIMARY KEY,
  strategy_id TEXT NOT NULL REFERENCES strategies(strategy_id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(org_id),
  model_version TEXT NOT NULL,
  input_timestamp TIMESTAMPTZ NOT NULL,
  output_timestamp TIMESTAMPTZ NOT NULL,
  data_freshness_ms INTEGER NOT NULL,
  confidence NUMERIC(6, 4) NOT NULL,
  direction TEXT NOT NULL,
  risk_budget_usd NUMERIC(18, 2) NOT NULL,
  approval_state TEXT NOT NULL,
  strategy_state TEXT NOT NULL,
  correlation_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reconciliation_reports (
  report_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(org_id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(account_id),
  status TEXT NOT NULL CHECK (status IN ('SYNCED', 'RECONCILIATION_REQUIRED', 'RESOLVED')),
  differences JSONB NOT NULL,
  resolved_by TEXT,
  resolved_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS secret_metadata (
  secret_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(org_id),
  venue TEXT NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  kms_key_alias TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'ROTATING', 'REVOKED')),
  rotated_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
