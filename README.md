<p align="left">
  <img src="public/optionx-logo-mark.png" alt="OptionX logo" width="44" height="44" />
</p>

# OptionX

**OptionX** is a dark aerospace-grade crypto-options trading cockpit, simulated paper-execution workstation, and quantitative volatility analytics platform built with **Next.js 15 (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS v4**, **Three.js**, **TradingView Lightweight Charts**, and **Cloudflare Workers + D1**.

> **Safety & Simulation Boundary:** OptionX boots in **`READ_ONLY`** mode by default (`FEATURE_CONTROLLED_LIVE_TRADING=false`). All orders, fills, margin metrics, and PnL in **`PAPER_TRADING`** run through a deterministic server-side simulator—no real exchange or live-money brokerage orders are transmitted.

---

## Key Capabilities

### Real-Time Public Market Data
- **Deribit Public API & WebSocket:** Discovers non-expired `BTC` / `ETH` options chains, live option tickers (`mark`, `bid`, `ask`, `IV`, Greeks `Δ / Γ / Θ / ν / ρ`), L2 order books, and public trades with automatic heartbeat freshness tracking.
- **Binance Public REST & WebSocket:** Streams spot tickers (`BTCUSDT`, `ETHUSDT`), OHLCV candlesticks (`1m`, `5m`, `15m`, `1h`, `4h`, `1d`), and derived Realized Volatility (`RV`).
- **CoinGecko Reference Polling:** Secondary spot price cross-check.
- **Fail-Closed Honesty & Fallbacks:** Offline/test environments deterministically switch to `PAPER MARKET` (`MARKET_DATA_MODE=paper|auto`). Unsupported or disconnected AI/private metrics explicitly display `UNAVAILABLE` / `NOT CONNECTED` rather than placeholder numbers.

### Quantitative Analytics & Charting
- **Interactive Financial Chart (`TradingChart`):** TradingView Lightweight Charts v5 supporting Spot OHLCV candles, Option Mark/Bid/Ask, Implied Volatility (`IV`), `IV − RV` spread, and Surface Slice modes, plus `SMA(20)`, `EMA(12/26)`, `VWAP`, `RSI(14)`, `MACD(12,26,9)`, and event markers.
- **Technical Drawing Suite (`ChartDrawingTools`):** Trend line, horizontal/vertical lines, ray, rectangle, Fibonacci retracement, parallel channel, text annotation, arrow, color/stroke customization, and undo/redo history.
- **3D IV Surface Studio (`/hyperiv`):** On-demand WebGL Three.js + `OrbitControls` surface visualizing observed vs. interpolated vs. extrapolated implied volatility cells across moneyness and maturity.
- **Black-Scholes Pricing & Stress (`/pricing`, `/risk`):** Analytical BSM fair-value matrix, vol-spread screener, and hypothetical multi-leg scenario stress testing.

### Simulated Paper Trading, Risk & Governance
- **19-Check Server Pre-Trade Risk Engine (`server/risk/riskEngine.ts`):** Enforces RBAC, MFA verification, operating mode gates, quote freshness (`<= 15s`), tick size, order notional/position caps, Net Delta/Gamma caps, buying power, strict 50% cash-margin ceiling, 5% max drawdown, daily loss limits, idempotency, and duplicate-order protection on both **Preview** and **Submit**.
- **Deterministic Paper Execution (`server/exchanges/exchangeAdapter.ts`):** Executes `MARKET`, `LIMIT`, and `STOP` orders (`GTC`, `IOC`, `FOK`) against bid/ask/mark market context with slippage, maker/taker fees (`3 bps` / `5 bps`), automatic 60% partial fills on crossing `LIMIT GTC` orders (`qty > 5`), and periodic open-order evaluation.
- **Portfolio Controls & Kill Switch:** Live positions, weighted-average entry pricing, realized/unrealized PnL, single-click position closing, full **`Flatten Paper Account`**, admin balance resets, and a **`HALTED` Kill Switch**.
- **Immutable Audit Trail (`server/audit/auditService.ts`):** Append-only, SHA-256 hash-chained ledger inspectable and verifiable in `/diagnostics` and `/api/ready`.

---

## Application Modules

| Route | Module | Purpose |
| :--- | :--- | :--- |
| `/` | **Trading Cockpit** | Live Deribit options chain, Binance OHLCV chart, drawing tools, Order Book, Paper Order Ticket, and Open Positions |
| `/hyperiv` | **HyperIV Surface** | Interactive Three.js WebGL 3D implied volatility surface and observation coverage diagnostics |
| `/ophr` | **OPHR Strategies** | Strategy lifecycle controls (`RESEARCH_ONLY` / `PAPER_ENABLED` / `PAUSED` / `HALTED`) and telemetry |
| `/pricing` | **Pricing & Arbitrage** | Real BSM benchmark comparison against external model endpoint states + IV/RV screener |
| `/risk` | **Risk & Stress** | Account buying power/margin health, multi-leg BSM stress matrix, reconciliation, and **Flatten Paper Account** |
| `/diagnostics` | **Diagnostics & Audit** | Live provider latencies/freshness, pipeline stage health, feature flags, and SHA-256 audit log viewer |

---

## Architecture & Persistence

```text
app/                 Next.js App Router pages & REST/SSE API routes (/api/paper/*, /api/auth/*, /api/system/*, /api/ready)
components/          UI workspace panels, TradingView charts, drawing tools, and Three.js WebGL surface
lib/                 BSM math, IV surface grid builder, series adapters, Deribit/Binance/CoinGecko clients
state/               Zustand stores (useCockpitStore for batched market streams, usePlatformStore for backend OMS)
server/              Paper OMS, 19-check Risk Engine, Accounting, RBAC/MFA Auth, SHA-256 Audit, D1 Persistence
db/d1-migrations/    Cloudflare D1 (SQLite) schema migrations (0001_optionx_d1.sql)
db/migrations/       PostgreSQL reference migrations (001–004) for Hyperdrive / external Postgres setups
__tests__/           Vitest unit, integration, D1 persistence, and React Testing Library UI test suites
```

- **Cloudflare D1 (`DB`):** Configured in [`wrangler.jsonc`](wrangler.jsonc) (`optionx-db`, migrations in [`db/d1-migrations/`](db/d1-migrations/0001_optionx_d1.sql)). Hydrates and atomically batches writes via `db.batch(...)` inside [`server/db/d1Persistence.ts`](server/db/d1Persistence.ts), automatically seeding initial organizations, demo roles, risk limits, and paper accounts on an empty database, while falling back cleanly to the in-memory store during isolated unit tests.
- **Cloudflare Readiness:** Deployed with [`@opennextjs/cloudflare`](open-next.config.ts) (`nodejs_compat` enabled); `/api/stream` SSE refreshes cleanly at `25s` intervals for Worker compatibility.

---

## Getting Started

### Prerequisites
- **Node.js 22+** (`nodejs_compat` target on Cloudflare Workers)
- **pnpm 9.10.0** (`packageManager` declared in [`package.json`](package.json))

### Local Development
```bash
pnpm install --frozen-lockfile
cp .env.example .env.local   # Configure SESSION_SIGNING_SECRET and flags as needed
pnpm run d1:migrate:local    # Initialize local SQLite D1 state for OpenNext dev
pnpm run dev
```
Open [http://localhost:3000](http://localhost:3000).

> **Local Demo Access:** Sign in via the **Sign In (RBAC)** dialog (e.g. `trader@hyperiv.local` / `risk@hyperiv.local` / `admin@hyperiv.local` configured in `server/db/platformStore.ts` for local/paper workflows), complete MFA, and switch to **`PAPER_TRADING`** to test the OMS ticket.

---

## Verification & Testing

Run static checks and the Vitest suite (**7 test files / 37 tests** covering BSM math, charting, RBAC/MFA/OMS backend flows, paper trading execution/risk rules, D1 persistence recovery, and UI workflows):

```bash
pnpm run typecheck   # tsc --noEmit
pnpm run lint        # eslint .
pnpm test            # vitest run
pnpm run build       # next build
```

---

## Cloudflare Workers & D1 Deployment

1. **Authenticate Wrangler & create/apply your D1 database:**
   *(On Windows paths containing spaces, invoking `.\node_modules\.bin\wrangler` avoids global `npx` path issues.)*
   ```bash
   npx wrangler login
   npx wrangler d1 create optionx-db
   # Update "database_id" in wrangler.jsonc with the returned UUID
   pnpm run d1:migrate:remote
   pnpm run cf:typegen
   ```

2. **Set encrypted server secrets (never store in `wrangler.jsonc` or `NEXT_PUBLIC_*`):**
   ```bash
   npx wrangler secret put SESSION_SIGNING_SECRET
   ```

3. **Build & deploy to Cloudflare Workers:**
   ```bash
   pnpm run cf:build
   pnpm run cf:deploy
   ```

Automated CI/CD deployment is also defined in [`.github/workflows/deploy-cloudflare.yml`](.github/workflows/deploy-cloudflare.yml).

---

## Additional Documentation

- **[Project Architecture & Complete Overview](docs/PROJECT_OVERVIEW.md)** — Full walkthrough of modules, stores, market providers, quantitative engines, and API contracts.
- **[Paper Trading Behavior & Architecture](docs/paper-trading.md)** — Slippage formulas, order-type crossing rules, fees, margin accounting, and external repo evaluation.
- **[Testing & Paper Trading QA Guide](docs/testing-paper-trading.md)** — Test suite matrix and coverage breakdown.
- **[Deployment & Operations Guide](docs/DEPLOYMENT_AND_OPERATIONS.md)** — Production secrets, operating-mode invariants, reconciliation runbook, and compliance checklist.
