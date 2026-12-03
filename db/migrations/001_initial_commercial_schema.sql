-- 001_initial_commercial_schema.sql
-- Phase 1: Secure Read-Only Commercial Foundation
-- Organizations, Users, MFA/Passkey Credentials, Sessions, Feature Flags, and Immutable Audit Events

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS organizations (
  org_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'STANDARD',
  live_trading_allowlisted BOOLEAN NOT NULL DEFAULT FALSE,
  billing_status TEXT NOT NULL DEFAULT 'INACTIVE',
  data_retention_days INTEGER NOT NULL DEFAULT 2555,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(org_id) ON DELETE RESTRICT,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (
    role IN (
      'VIEWER',
      'RESEARCHER',
      'TRADER',
      'RISK_MANAGER',
      'OPERATIONS_ADMIN',
      'PLATFORM_ADMIN'
    )
  ),
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret_ref TEXT,
  passkey_credential_id TEXT,
  live_trading_allowlisted BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  org_id TEXT NOT NULL REFERENCES organizations(org_id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL,
  device_label TEXT NOT NULL,
  source_ip TEXT,
  mfa_verified BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);

CREATE TABLE IF NOT EXISTS platform_runtime_state (
  singleton_id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
  operating_mode TEXT NOT NULL DEFAULT 'READ_ONLY' CHECK (
    operating_mode IN (
      'READ_ONLY',
      'PAPER_TRADING',
      'CONTROLLED_LIVE_TRADING',
      'HALTED'
    )
  ),
  feature_paper_trading BOOLEAN NOT NULL DEFAULT TRUE,
  feature_controlled_live_trading BOOLEAN NOT NULL DEFAULT FALSE,
  halt_reason TEXT,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Append-only immutable audit log with SHA-256 hash chaining
CREATE TABLE IF NOT EXISTS audit_events (
  event_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  before_state JSONB,
  after_state JSONB,
  correlation_id TEXT NOT NULL,
  source_ip TEXT,
  device_metadata TEXT,
  result TEXT NOT NULL CHECK (result IN ('SUCCESS', 'DENIED', 'FAILED')),
  prev_hash TEXT NOT NULL,
  event_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_org_time ON audit_events(org_id, created_at DESC);

-- Prevent UPDATE or DELETE on audit_events
CREATE OR REPLACE FUNCTION prevent_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only and immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_events_immutable ON audit_events;
CREATE TRIGGER trg_audit_events_immutable
BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
