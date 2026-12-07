# OptionX — Deployment, Bindings & Database Migrations

## 1. Storage Architecture
- **PostgreSQL (via Cloudflare Hyperdrive in Workers / `DATABASE_URL` locally):** Authoritative ledger for `paper_accounts`, `paper_account_balances`, `orders`, `order_events`, `fills`, `positions`, `risk_decisions`, and append-only `audit_events`.
- **Cloudflare D1 (optional lightweight edge store):** Reserved for read-heavy instrument metadata, feature flags, and layout preferences — never the sole authoritative trading ledger.
- **Notice:** Local single-node development & stateless test environments also include an in-memory store (`server/db/platformStore.ts`) seeded from identical domain contracts; connect Hyperdrive/PostgreSQL before multi-user production traffic.

## 2. Applying SQL Migrations
SQL migrations are versioned sequentially in `db/migrations/`:
1. `001_initial_commercial_schema.sql` — organizations, users, MFA/passkey fields, sessions, runtime state, immutable `audit_events` trigger.
2. `002_paper_and_live_orders.sql` — `risk_limits`, `accounts`, `orders`, `fills`, `positions`.
3. `003_reconciliation_and_strategies.sql` — `strategies`, `strategy_signals`, `reconciliation_reports`, `secret_metadata`.
4. `004_paper_trading_complete.sql` — `paper_accounts`, `paper_account_balances`, `paper_account_settings`, `instruments`, `market_snapshots`, extended `orders` columns (`client_order_id`, `stop_price`, `reduce_only`, `rejection_code`, etc.), `order_events`, and `risk_decisions`.

Apply locally / staging against PostgreSQL:
```bash
for f in db/migrations/*.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"
done
```

## 3. Environment Variables (Names Only — Never Store Real Secrets in Git)
See [`.env.example`](../.env.example):
- `HYPERIV_ENV` (`development` | `staging` | `production`)
- `APP_BASE_URL`, `API_BASE_URL`, `REALTIME_WS_URL`, `CORS_ALLOWED_ORIGINS`
- `DATABASE_URL`, `REDIS_URL`
- `SESSION_SIGNING_SECRET`, `SESSION_TTL_SECONDS`, `REFRESH_TTL_SECONDS`
- `FEATURE_PAPER_TRADING` (`true`), `FEATURE_CONTROLLED_LIVE_TRADING` (`false` in paper-only deployments), `FEATURE_ADMIN_CONSOLE`
- `MARKET_DATA_MODE` (`auto` | `paper` | `demo`)

## 4. Cloudflare Workers Deployment (`optionx`)
Configured via `wrangler.jsonc` and `open-next.config.ts`:
```bash
pnpm install --frozen-lockfile
pnpm run cf:build
npx wrangler secret put SESSION_SIGNING_SECRET
npx wrangler secret put DATABASE_URL
npx wrangler deploy
```
