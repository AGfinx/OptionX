# HyperIV Commercial Platform — Deployment, Operations & Compliance Guide

## 1. Environments & URLs
- **Development:** `http://localhost:3000` (API `/api`, SSE `/api/stream`)
- **Staging:** `https://staging.your-domain.example` (API `https://api.your-domain.example`, Realtime `wss://stream.your-domain.example`)
- **Production:** `https://app.your-domain.example` (HTTPS + HSTS enforced via TLS reverse proxy / ingress)

All server-only secrets (`DATABASE_URL`, `REDIS_URL`, `SESSION_SIGNING_SECRET`, `DERIBIT_CONTROLLED_LIVE_KEY`, `DERIBIT_CONTROLLED_LIVE_SECRET`) must be injected through a KMS / managed secret store and never via `NEXT_PUBLIC_*`.

## 2. Cloudflare Workers Deployment (`@opennextjs/cloudflare`)
The repository is configured for Cloudflare Workers via [open-next.config.ts](../open-next.config.ts) and [wrangler.jsonc](../wrangler.jsonc) (`nodejs_compat` enabled).

1. **Install dependencies & build Cloudflare bundle (`pnpm@9.10.0`):**
   ```bash
   pnpm install --frozen-lockfile
   pnpm run cf:build
   ```
   *(If Cloudflare's Worker/Pages Build UI prompts for install, build, and deploy commands, use `pnpm install --frozen-lockfile`, `pnpm run cf:build`, and `npx wrangler deploy --env production` or `--env staging`.)*
2. **Set encrypted server secrets in Cloudflare (never in `wrangler.jsonc` or `NEXT_PUBLIC_*`):**
   ```bash
   npx wrangler secret put SESSION_SIGNING_SECRET --env production
   npx wrangler secret put DATABASE_URL --env production
   npx wrangler secret put REDIS_URL --env production
   ```
   Update the placeholder `APP_BASE_URL`, `API_BASE_URL`, `REALTIME_WS_URL`, and `CORS_ALLOWED_ORIGINS` values in `wrangler.jsonc` (`env.staging` / `env.production`) for your custom Cloudflare domains.
3. **Deploy to Cloudflare:**
   ```bash
   npx wrangler deploy --env staging
   npx wrangler deploy --env production
   # or default environment:
   pnpm run cf:deploy
   ```
4. **Cloudflare Runtime Notes:**
   - `/api/stream` (SSE) gracefully closes and instructs `EventSource` to reconnect every `25s` so Cloudflare Worker isolates never hit long-lived connection limits.
   - Public market-data WebSockets (`wss://www.deribit.com/ws/api/v2`, `wss://stream.binance.com:9443/stream`) connect directly from the browser over WSS.
   - Cloudflare Worker isolates do not share `globalThis` memory across POPs/isolates; connect **Cloudflare Hyperdrive + PostgreSQL** (`db/migrations/*.sql`) and **Redis** before multi-user production traffic.

## 3. Database Migrations
SQL migrations are located in `db/migrations/`:
1. `001_initial_commercial_schema.sql` — organizations, users, MFA/passkey fields, sessions, runtime flags, and immutable `audit_events` trigger.
2. `002_paper_and_live_orders.sql` — `risk_limits`, `accounts`, `orders` (13-state machine + idempotency unique index), `fills`, `positions`.
3. `003_reconciliation_and_strategies.sql` — `strategies`, `strategy_signals`, `reconciliation_reports`, `secret_metadata`.

## 3. Operating Modes & Safe Defaults
- Default mode at boot is **`READ_ONLY`** (`READ-ONLY MODE`).
- `FEATURE_CONTROLLED_LIVE_TRADING` defaults to **`false`**.
- Only **`PLATFORM_ADMIN`** with verified MFA can enable `CONTROLLED_LIVE_TRADING`, and only for allowlisted organizations/users.
- Any user with `RISK_MANAGER`, `OPERATIONS_ADMIN`, or `PLATFORM_ADMIN` can trigger the Global Kill Switch (`POST /api/system/halt`), putting the system into `HALTED` mode and halting all strategies.

## 4. Operations Runbook & Recovery
1. **Stale Market Data:** `DataStateGate` surfaces `STALE` when Deribit (`>10s`) or Binance (`>8s`) ages exceed thresholds; pre-trade risk engine blocks order submission automatically.
2. **Reconciliation Mismatch:** If `runAccountReconciliation` detects cash, position, or open-order differences, the account enters `RECONCILIATION_REQUIRED`, strategies halt, and new orders are blocked until an authorized Risk Manager/Admin resolves the mismatch (`RESOLVE_RECONCILIATION`).
3. **Backup & Disaster Recovery:** Enable encrypted automated PostgreSQL PITR backups, test restore drills on staging prior to commercial launch, and verify `/api/ready` (`auditIntegrity.valid === true`).

## 5. Commercial-Readiness & Legal/Compliance Disclaimer
This platform foundation must **not** be treated as commercially ready for customer funds or live trading until qualified professionals in each target jurisdiction complete:
- Independent security review, threat model, penetration test, and dependency/container audits
- Disaster-recovery, backup-restore, reconciliation, and load/latency tests
- Operational runbooks, incident response plan, and access-control review
- Legal, regulatory, exchange market-data licensing, customer risk disclosures, and KYC/AML/custody reviews
