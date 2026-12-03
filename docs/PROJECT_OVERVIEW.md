# OptionX — Complete Project Architecture & Technical Reference

OptionX is a **Next.js 15 App Router** institutional crypto-options trading cockpit for monitoring **BTC** and **ETH** options, implied volatility (IV) surfaces, realized volatility (RV), multi-agent hedging controls (OPHR), pricing/arbitrage analytics, portfolio margin stress, infrastructure diagnostics, and gated server-side order execution.

By default, the platform boots in **`READ_ONLY`** mode (`READ-ONLY MODE`) with **unauthenticated public market feeds only** and **no live exchange order placement** unless explicitly authenticated, allowlisted, MFA-verified, and enabled via server feature flags.

---

## 1. High-Level System Architecture

```mermaid
flowchart TD
  Browser["Browser UI (Next.js 15 + React 19 + Tailwind)"]
  Deribit["Deribit Public API (REST + WSS)"]
  Binance["Binance Public API (REST Klines + WSS)"]
  CoinGecko["CoinGecko Public API (REST Poll)"]
  CockpitStore["useCockpitStore (Client Market, Surface, Charts & Layout)"]
  PlatformStore["usePlatformStore (Client Auth, Mode, OMS & Risk State)"]
  Middleware["middleware.ts (CSP, Security Headers, Correlation ID)"]
  APIRoutes["Next.js App Router API Routes (/api/* + /api/stream SSE)"]
  AuthRBAC["Auth + RBAC + MFA Service (HMAC-SHA256 Cookies)"]
  RiskEngine["Pre-Trade Risk Engine (19 Checks) + Circuit Breakers"]
  OMS["Order Service (13-State Machine + Idempotency)"]
  ExchangeAdapter["Exchange Adapter (Paper Engine / Controlled Live Deribit)"]
  AuditService["SHA-256 Hash-Chained Audit Log + Redacting Logger"]
  Store["In-Memory PlatformStore (globalThis) / Postgres Schema (db/migrations)"]

  Deribit -->|"Options chain, tickers, order book, trades, index"| CockpitStore
  Binance -->|"Spot bookTicker, trades, historical OHLCV klines"| CockpitStore
  CoinGecko -->|"Slow BTC/ETH spot reference (75s+)"| CockpitStore
  CockpitStore --> Browser
  PlatformStore --> Browser

  Browser -->|"HTTPS / Cookie Session + Correlation ID"| Middleware --> APIRoutes
  APIRoutes -->|"25s SSE heartbeat/events"| PlatformStore
  APIRoutes --> AuthRBAC
  AuthRBAC --> RiskEngine
  RiskEngine --> OMS
  OMS --> ExchangeAdapter
  OMS --> AuditService
  AuthRBAC --> AuditService
  RiskEngine --> Store
  OMS --> Store
  AuditService --> Store
```

---

## 2. Operating Modes & Safety Architecture

Defined in [server/types/domain.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/types/domain.ts) and enforced by [server/system/systemService.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/system/systemService.ts):

| Mode | UI Display Label | Purpose & Execution Behavior |
|---|---|---|
| `READ_ONLY` *(default)* | `READ-ONLY MODE` | Default boot state. Live public market feeds run cleanly; all order execution and exchange credentials remain disabled. |
| `PAPER_TRADING` | `PAPER TRADING MODE` | Orders pass all 19 server risk checks and execute in `PaperTradingExchangeAdapter` against simulated paper cash/positions. |
| `CONTROLLED_LIVE_TRADING` | `CONTROLLED LIVE TRADING` | Gated behind `FEATURE_CONTROLLED_LIVE_TRADING=true`, `PLATFORM_ADMIN` + verified MFA, org/user allowlists, and manual risk approval unless overridden. |
| `HALTED` | `SYSTEM HALTED` | Triggered via the Global Kill Switch (`POST /api/system/halt` or UI kill switch) or circuit breakers. Immediately halts active strategies and blocks all new orders. |

### Safety Guarantees
- **Frontend never talks directly to private exchange endpoints.** Exchange secrets (`DERIBIT_CONTROLLED_LIVE_KEY`, `DERIBIT_CONTROLLED_LIVE_SECRET`) live only in server environment / KMS via [server/security/secretStore.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/security/secretStore.ts).
- **Security Headers & CSP ([middleware.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/middleware.ts)):** Injects `x-correlation-id`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, production `Strict-Transport-Security`, and a Content Security Policy scoped strictly to `'self'` plus Deribit, Binance, and CoinGecko endpoints.
- **No fabricated values:** Features requiring private portfolio accounts or external neural model servers explicitly display `UNAVAILABLE — PUBLIC DATA SOURCE DOES NOT PROVIDE THIS VALUE` or `NOT CONNECTED`.

---

## 3. UI Routes, Shell & Frontend Modules

### Persistent Shell (`components/shell/`)
Rendered around all pages by [app/layout.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/app/layout.tsx) and [CockpitShell.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/shell/CockpitShell.tsx):
- **[TelemetryHeader.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/shell/TelemetryHeader.tsx):** Displays the `OX` / `OptionX` brand badge, prominent Operating Mode badge, mode switcher, Auth/RBAC modal trigger, active instrument selector, layout presets (`Executive Risk`, `Volatility Research`, `Execution Monitor`), table density toggle, global Kill Switch / Recovery button, Deribit message latency/age, feed status pills, BTC/ETH live spot prices, and account status.
- **[SidebarNav.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/shell/SidebarNav.tsx):** Collapsible navigation for all 6 workspace routes (`1`–`6` keyboard shortcuts).
- **[BottomAlertRail.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/shell/BottomAlertRail.tsx):** Persistent real-time alert ticker at the bottom of the cockpit.
- **[AuthSessionModal.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/shell/AuthSessionModal.tsx):** Login, 6-digit MFA verification, active session list, and role context modal.
- **[KillSwitchDialog.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/shell/KillSwitchDialog.tsx):** Confirmation modal that transitions the platform into `HALTED`.
- **[Overlays.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/shell/Overlays.tsx):** Slide-over drawers for Provider Alerts, Keyboard Shortcuts (`?`), and System & Model Availability Status (`Metrics`).

### Workspace Routes (`app/*/page.tsx` & `public/manus-routes.json`)

| Route | Shortcut | Primary View Component | What Happens on This Page |
|---|---|---|---|
| `/` | `1` | [DashboardView.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/telemetry/DashboardView.tsx) & [InstrumentWorkbench.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/telemetry/InstrumentWorkbench.tsx) | Active BTC/ETH spot & option summary cards, aggregate open-interest Greeks strip, live straddle/chain monitor, interactive financial TradingChart, order book depth, public trade tape, OPHR/strategy/order tickets, and alert panel. |
| `/hyperiv` | `2` | [HyperIvStudioView.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/surfaces/HyperIvStudioView.tsx) | Interactive WebGL 3D volatility surface ([ThreeSurfaceCanvas.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/surfaces/ThreeSurfaceCanvas.tsx)) built from real Deribit quotes (`OBSERVED`, `INTERPOLATED`, `EXTRAPOLATED`, `MISSING`), plus surface verification checks ([VerificationPanels.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/surfaces/VerificationPanels.tsx)). |
| `/ophr` | `3` | [OphrView.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/agents/OphrView.tsx) | OP (Option Pricing) / HR (Hedging Policy) agent monitor, IV/RV spread signals, recent trade activity, and backend strategy lifecycle state transitions (`RESEARCH_ONLY`, `PAPER_ENABLED`, `LIVE_ENABLED`, `PAUSED`, `HALTED`). |
| `/pricing` | `4` | [PricingView.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/pricing/PricingView.tsx) | Real Black-Scholes-Merton (BSM) pricing & Greeks calculator with configurable risk-free rate, model comparison matrix (honestly marking LSTM/PINN/HyperIV neural endpoints `NOT CONNECTED`), and IV/RV opportunity screener. |
| `/risk` | `5` | [RiskView.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/risk/RiskView.tsx) | Hypothetical stress-testing calculator (`±spot` / `±IV` grid via `computeHypotheticalStressMatrix`), live server account cash/margin/drawdown metrics, position table, and exchange reconciliation runner/resolver. |
| `/diagnostics` | `6` | [DiagnosticsView.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/diagnostics/DiagnosticsView.tsx) | Feed connection states, receive latencies, stale ages, reconnect counts, Zod validation rejection counts, 6-stage pipeline telemetry, feature flag visibility, and tamper-evident server audit log viewer + JSON export. |

Reusable panel primitives ([WorkspacePanel.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/primitives/WorkspacePanel.tsx), [DataStateGate.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/primitives/DataStateGate.tsx), [StatusBadge.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/primitives/StatusBadge.tsx), [ErrorBoundary.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/primitives/ErrorBoundary.tsx)) support panel collapsing, reordering, widening, and honest stale/disconnected gates.

---

## 4. Real-Time Public Market Data Layer (`lib/providers/`)

Coordinated by [liveDataManager.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/lib/providers/liveDataManager.ts) (`startPublicDataConnections()`):

1. **Deribit ([deribitProvider.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/lib/providers/deribitProvider.ts)):**
   - **REST Snapshot (`https://www.deribit.com/api/v2/public`):** Discovers active BTC & ETH options dynamically and fetches book summaries (`normalizeOptionFromSummary`).
   - **WebSocket (`wss://www.deribit.com/ws/api/v2`):** Subscribes to the top 22 liquid options plus the currently selected instrument for tickers (`mergeDeribitTicker`), order book depth, public trades, and index prices.
   - **Stale threshold:** `10,000 ms` (`DERIBIT_STALE_AFTER_MS`).
2. **Binance ([binanceProvider.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/lib/providers/binanceProvider.ts)):**
   - **REST Klines (`https://api.binance.com/api/v3/klines`):** Fetches 120 OHLCV candles for `BTCUSDT` and `ETHUSDT` at the selected interval (`1m`, `5m`, `15m`, `1h`, `4h`, `1d`) and computes rolling realized volatility (`rollingRv`) along each bar.
   - **WebSocket (`wss://stream.binance.com:9443/stream`):** Streams `btcusdt@bookTicker`, `ethusdt@bookTicker`, `btcusdt@trade`, and `ethusdt@trade`.
   - **Stale threshold:** `8,000 ms` (`BINANCE_STALE_AFTER_MS`).
3. **CoinGecko ([coingeckoProvider.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/lib/providers/coingeckoProvider.ts)):**
   - Slow REST poll (`>= 75s`) to `https://api.coingecko.com/api/v3/simple/price` for `bitcoin` and `ethereum` USD reference prices, 24h change, and 24h volume; gracefully handles HTTP `429` rate limits as `degraded`.
   - **Stale threshold:** `180,000 ms` (`COINGECKO_STALE_AFTER_MS`).
4. **Validation & Schemas ([schemas.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/lib/providers/schemas.ts) & [cockpit.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/lib/schemas/cockpit.ts)):**
   - Every external payload is validated with **Zod**; malformed payloads increment `validationErrorCount` in provider health rather than crashing the UI.

---

## 5. Quantitative Engine & TradingView Charts

### Quantitative Calculations ([lib/calculations/index.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/lib/calculations/index.ts))
- **`computeRealizedVolatilityFromCloses`:** Annualizes log-return standard deviation using `sqrt(periodsPerYear)` (`365d x 24h` continuous crypto calendar); returns `INSUFFICIENT_SAMPLES` when fewer than 8 log-return observations exist.
- **`computeBsmOption`:** Computes Black-Scholes-Merton theoretical price (USD), Delta, Gamma, Theta (per day), and Vega (per 1% IV) using Abramowitz & Stegun `normCdf`.
- **`buildMarketSurfaceGrid`:** Builds a `29 x 21` (`log-moneyness x maturity`) IV grid directly from active Deribit option quotes, labeling each cell (`0=MISSING`, `1=OBSERVED`, `2=INTERPOLATED`, `3=EXTRAPOLATED`).
- **Model Comparison & Stress Matrix:** Builds live BSM comparisons alongside un-connected model placeholders (`LSTM`, `PINN`, `HyperIV`), and evaluates user-defined hypothetical stress books across spot/IV shocks.

### Financial Charting (`components/charts/` & `lib/charts/`)
Powered by **TradingView Lightweight Charts (`lightweight-charts@^5.3.0`)**:
- **[TradingChart.tsx](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/charts/TradingChart.tsx):** Client chart component supporting Candlestick, Volume histogram, Multi-line overlays, Marker tooltips, RSI/MACD sub-panes, and fullscreen toggle, with TradingView attribution.
- **[indicators.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/components/charts/indicators.ts):** Real local indicator math (`computeSma`, `computeEma`, `computeVwap`, `computeRsi`, `computeMacd`).
- **[seriesAdapters.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/lib/charts/seriesAdapters.ts) & [normalizeTime.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/lib/charts/normalizeTime.ts):** Strictly deduplicates, sorts ascending `UTCTimestamp` points, and adapts underlying prices, option mark/IV history, IV/RV spreads, bid/ask reference levels, and order/fill markers without synthesizing fake candles.

---

## 6. Client State Stores (`state/`)

1. **[useCockpitStore.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/state/useCockpitStore.ts):**
   - Stores live normalized option chains, underlying quotes/bars, RV estimates, active order book, recent public trades, 3D surface grid/config, provider health telemetry, hypothetical stress contracts, local audit/alert items, and workspace layout customization (persisted in `localStorage` under `hyperiv.cockpit.display.v1`).
2. **[usePlatformStore.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/state/usePlatformStore.ts):**
   - Synchronizes authenticated session, organization, operating mode, feature flags, server orders/positions/fills, risk limits, strategies, reconciliation reports, and server audit events. Subscribes to `/api/stream` (`EventSource`) for real-time updates (`mode_change`, `order_update`, etc.).

---

## 7. Backend Services (`server/`) & REST/SSE APIs (`app/api/`)

### Server Services Architecture
- **Configuration ([server/config/platformConfig.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/config/platformConfig.ts)):** Reads `HYPERIV_ENV`, `APP_BASE_URL`, `API_BASE_URL`, `REALTIME_WS_URL`, `CORS_ALLOWED_ORIGINS`, feature flags (`FEATURE_PAPER_TRADING`, `FEATURE_CONTROLLED_LIVE_TRADING`, `FEATURE_ADMIN_CONSOLE`), and token TTLs (`SESSION_TTL_SECONDS`, `REFRESH_TTL_SECONDS`).
- **Authentication, RBAC & MFA ([server/auth/authService.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/auth/authService.ts)):**
  - `scrypt` password hashing, HMAC-SHA256 signed cookies (`hyperiv_session`, `hyperiv_refresh`).
  - **6 Roles:** `VIEWER`, `RESEARCHER`, `TRADER`, `RISK_MANAGER`, `OPERATIONS_ADMIN`, `PLATFORM_ADMIN`.
  - **11 Permissions:** `view_market_data`, `view_risk`, `create_paper_order`, `request_live_order`, `approve_live_order`, `change_risk_limits`, `enable_live_trading`, `halt_system`, `manage_strategies`, `view_audit`, `manage_admin`.
- **Pre-Trade Risk Engine ([server/risk/riskEngine.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/risk/riskEngine.ts)):**
  Executes **19 mandatory server-side checks** before any order can transition to `SUBMITTING`:
  1. `user_permission`
  2. `organization_permission`
  3. `operating_mode`
  4. `exchange_connectivity`
  5. `market_data_freshness` (`<= 15,000 ms`)
  6. `instrument_status` (`BTC-*` / `ETH-*` options only)
  7. `price_sanity_and_tick_size`
  8. `quantity_and_notional_limit`
  9. `position_limit`
  10. `per_symbol_exposure`
  11. `net_delta_and_gamma_limit`
  12. `available_balance`
  13. `maintenance_margin` (strict 50% cash-margin ratio default)
  14. `maximum_drawdown` (strict 5% drawdown limit default)
  15. `daily_loss_limit`
  16. `liquidity_and_spread_limit`
  17. `strategy_approval`
  18. `duplicate_order_detection` (5s window)
  19. `circuit_breaker_state` (`HALTED` / `RECONCILIATION_REQUIRED`)
- **Order Management System ([server/oms/orderService.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/oms/orderService.ts)):**
  - Enforces a **13-state machine** (`DRAFT` → `VALIDATING` → `PENDING_APPROVAL` → `APPROVED` → `SUBMITTING` → `ACKNOWLEDGED` / `PARTIALLY_FILLED` / `FILLED` / `CANCEL_REQUESTED` / `CANCELLED` / `REJECTED` / `EXPIRED` / `RECONCILIATION_REQUIRED`) with idempotency keys and sliding-window rate limiting ([rateLimiter.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/security/rateLimiter.ts)).
- **Exchange Adapters ([server/exchanges/exchangeAdapter.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/exchanges/exchangeAdapter.ts)):**
  - `PaperTradingExchangeAdapter` (fills paper orders deterministically and updates paper balances/positions).
  - `ControlledLiveDeribitAdapter` (interfaces with Deribit only when controlled live mode + credentials + approvals allow).
- **Reconciliation & Strategies:** [reconciliationService.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/portfolio/reconciliationService.ts) compares internal cash/positions/open-orders with adapter snapshots and puts mismatched accounts into `RECONCILIATION_REQUIRED`; [strategyService.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/strategies/strategyService.ts) manages per-org strategy state transitions.
- **Audit & Logging ([auditService.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/audit/auditService.ts), [logger.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/observability/logger.ts)):** Computes SHA-256 hash-chained `AuditEventRecord` entries (`prevHash` → `eventHash`) and redacts secrets/tokens from structured logs.
- **Persistence Note ([server/db/platformStore.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/server/db/platformStore.ts)):** Currently runs on an in-memory `globalThis.__hyperivPlatformStore` seeded with two demo organizations (`org-hyperiv-alpha` / `OptionX Alpha Desk` and `org-beta-quant`) and 6 role-specific dev accounts. Relational PostgreSQL schemas ready for production persistence live in `db/migrations/` (`001_initial_commercial_schema.sql`, `002_paper_and_live_orders.sql`, `003_reconciliation_and_strategies.sql`).

### API Endpoints (`app/api/`)

| Endpoint | Methods | Purpose |
|---|---|---|
| `/api/health` | `GET` | Liveness check (`service: "optionx-cockpit-gateway"`, active `operatingMode`). |
| `/api/ready` | `GET` | Readiness & audit chain integrity check. |
| `/api/auth/login` | `POST` | Password authentication; issues HTTP-only session/refresh cookies. |
| `/api/auth/logout` | `POST` | Revokes active session cookie. |
| `/api/auth/session` | `GET` | Returns current authenticated user, org, mode, and feature flags. |
| `/api/auth/sessions` | `GET`, `DELETE` | Lists active device sessions or revokes sessions. |
| `/api/auth/mfa` | `POST` | Verifies 6-digit MFA code for sensitive actions. |
| `/api/auth/password-reset` | `POST` | Server password reset flow. |
| `/api/system/mode` | `GET`, `POST` | Inspect or switch operating mode (RBAC/MFA-enforced). |
| `/api/system/halt` | `POST` | Global Kill Switch (`HALTED` mode + halt all strategies). |
| `/api/orders` | `GET`, `POST` | List org orders or submit an idempotent order through the 19-check risk engine. |
| `/api/orders/[id]/approve` | `POST` | Risk Manager / Admin approval or rejection for `PENDING_APPROVAL` orders. |
| `/api/orders/[id]/cancel` | `POST` | Cancel open order. |
| `/api/portfolio` | `GET`, `POST` | Fetch account/positions/fills/risk limits/reconciliation reports, or run/resolve reconciliation. |
| `/api/strategies` | `GET`, `PATCH` | List strategies and update strategy lifecycle states. |
| `/api/audit` | `GET` | Inspect hash-chained audit events or export `?export=json` (`optionx-audit-<orgId>.json`). |
| `/api/admin` | `GET`, `PATCH` | Admin console risk limits & org allowlist controls. |
| `/api/stream` | `GET` | Cloudflare-Workers-safe SSE stream (10s heartbeat, closes cleanly after 25s with `retry: 8000` so `EventSource` reconnects). |

---

## 8. Database Schema (`db/migrations/`)

1. **`001_initial_commercial_schema.sql`:** `organizations`, `users` (6 roles, MFA/passkey fields), `user_sessions`, `platform_runtime_state` singleton, and append-only `audit_events` trigger.
2. **`002_paper_and_live_orders.sql`:** `risk_limits`, `accounts`, `orders` (13 statuses + idempotency unique index), `fills`, and `positions`.
3. **`003_reconciliation_and_strategies.sql`:** `strategies`, `strategy_signals`, `reconciliation_reports`, and `secret_metadata`.

---

## 9. Testing, Local Development & Deployment

### Scripts ([package.json](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/package.json))
- `pnpm run dev` — Run local Next.js development server (`http://localhost:3000`)
- `pnpm run typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `pnpm run lint` — ESLint check (`eslint .`)
- `pnpm test` — Vitest unit & UI flow tests (`__tests__/calculations.test.ts`, `__tests__/platformBackend.test.ts`, `__tests__/tradingChart.test.tsx`, `__tests__/cockpitFlows.test.tsx`)
- `pnpm run build` — Production Next.js build (`output: 'standalone'`)
- `pnpm run cf:build` / `pnpm run cf:deploy` — Build and deploy to Cloudflare Workers (`optionx`) via `@opennextjs/cloudflare` & `wrangler.jsonc`

### Deployment Targets
- **Cloudflare Workers:** Configured via [wrangler.jsonc](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/wrangler.jsonc) (Worker `optionx`, `WORKER_SELF_REFERENCE`, `nodejs_compat`, `ASSETS` binding), [open-next.config.ts](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/open-next.config.ts), and [.github/workflows/deploy-cloudflare.yml](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/.github/workflows/deploy-cloudflare.yml).
- **Docker / PostgreSQL / Redis:** Configured via [Dockerfile](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/Dockerfile) and [docker-compose.yml](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/docker-compose.yml).
- For full Cloudflare secrets, operational runbooks, and compliance disclaimers, see [DEPLOYMENT_AND_OPERATIONS.md](file:///c:/Users/ABHIJEET/Desktop/Downloads/trading%20platform/docs/DEPLOYMENT_AND_OPERATIONS.md).
