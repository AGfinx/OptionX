# OptionX — Paper-Trading Completion Implementation Plan

## 1. Existing Architecture Audit
- **Framework & Deployment:** Next.js 15 App Router + React 19 + TypeScript + Tailwind CSS, deployed to Cloudflare Workers (`optionx`) via `@opennextjs/cloudflare` (`wrangler.jsonc`, `nodejs_compat`).
- **Existing Client Stores:**
  - `state/useCockpitStore.ts` manages public market feeds (Deribit WS/REST, Binance WS/REST klines, CoinGecko poll), 3D surface grid, charts, alerts, and workspace layout.
  - `state/usePlatformStore.ts` manages auth session, operating mode (`READ_ONLY`, `PAPER_TRADING`, `CONTROLLED_LIVE_TRADING`, `HALTED`), backend orders, fills, positions, risk limits, strategies, audit events, and SSE sync (`/api/stream`).
- **Identified Gaps to Complete:**
  1. `DashboardView.tsx` still displays `PORTFOLIO ACCOUNT DATA NOT CONNECTED` and `ACCOUNT NOT CONNECTED` in summary cards and portfolio Greeks even when `PAPER_TRADING` is active, and the instrument selector lacks favorites and recent instruments.
  2. `InstrumentWorkbench.tsx` lacks a complete paper order ticket (`STOP`, `Time-in-Force`, `Reduce-Only`, strategy tag, server preview breakdown, blocking validation errors, explicit paper confirmation, `Place Paper Order` CTA), filtered order tabs + Order Detail timeline drawer, and an interactive Positions panel with per-position Close actions.
  3. `server/oms/orderService.ts` and `server/exchanges/exchangeAdapter.ts` only deduct fixed percentages from cash rather than full buying-power, weighted-average entry, realized/unrealized PnL, Greeks, slippage, `STOP`/non-crossing `LIMIT` rest/match rules, or position closing / account flatten / reset workflows.
  4. Server routes lack dedicated `/api/paper/*` and `/api/market/*` endpoints and a unified server-side `MarketDataAdapter` (`LIVE DATA` / `PAPER MARKET` / `DEMO DATA`).

## 2. Planned Changes

### Phase 1 — Schema, Config & `MarketDataAdapter`
- Add `db/migrations/004_paper_trading_complete.sql` modeling `paper_accounts`, `paper_account_balances`, `instruments`, `market_snapshots`, `orders` (with `client_order_id`, `instrument_type`, `remaining_quantity`, `stop_price`, `average_fill_price`, `estimated_fees`, `realized_slippage`, `rejection_code`, `rejection_reason`, `updated_at`, `cancelled_at`), `order_events`, `fills`, `positions`, `risk_decisions`, `audit_events`, and `paper_account_settings`.
- Implement `server/market/marketDataAdapter.ts` with typed `MarketDataAdapter` (`getQuote`, `getCandles`, `getOptionChain`, `subscribeQuotes`), sourcing live Deribit/Binance public endpoints when reachable or falling back deterministically to labeled `PAPER MARKET` / `DEMO DATA` snapshots when offline/unconfigured.

### Phase 2 — Deterministic Paper Execution, Preview & Portfolio Service
- Upgrade `server/types/domain.ts`, `server/risk/riskEngine.ts`, `server/oms/orderService.ts`, `server/exchanges/exchangeAdapter.ts`, and `server/portfolio/reconciliationService.ts`:
  - Structured validation errors `{ code, message, field, severity }`.
  - Server-side `previewPaperOrder` calculating normalized values, estimated fill price (`buy = ask + slippage`, `sell = bid - slippage`), notional, fees, margin impact, buying-power impact, projected position/Greeks, warnings, blocking errors, and paper disclosure.
  - Full paper execution engine (`MARKET`, `LIMIT`, `STOP`, `GTC`/`IOC`/`FOK`, `reduceOnly`, weighted average entry price, realized/unrealized PnL on closes/flips, open-order evaluation against incoming quotes, partial fill support, order timeline `orderEvents`, `closePosition`, `flattenPaperAccount`, and admin/dev `resetPaperAccount`).
  - Fail-closed behavior when required quote/account/risk state is missing or stale or when `HALTED`.

### Phase 3 — API Routes
- Add `/api/market/quote/[symbol]`, `/api/market/candles/[symbol]`, `/api/market/options/[underlying]`.
- Add `/api/paper/account`, `/api/paper/account/summary`, `/api/paper/account/flatten`, `/api/paper/account/reset`, `/api/paper/orders`, `/api/paper/orders/preview`, `/api/paper/orders/[id]/cancel`, `/api/paper/fills`, `/api/paper/positions`, `/api/paper/positions/[symbol]/close`, `/api/paper/risk/limits`, `/api/paper/audit-events`.
- Keep existing `/api/orders`, `/api/portfolio`, `/api/audit`, `/api/system/*`, `/api/stream` aligned with the upgraded engine.

### Phase 4 — Frontend Completion (Preserving Visual Design)
- Update `useCockpitStore.ts` (favorites + recent instruments, option Greeks timestamp) and `usePlatformStore.ts` (preview, cancel, close position, flatten account, admin/dev reset, paper risk validation errors).
- Update `DashboardView.tsx` summary cards, portfolio Greeks strip, and options chain table (favorites, recents, spread %, calculated/estimated Greeks timestamp).
- Upgrade `InstrumentWorkbench.tsx` with the complete Paper Order Ticket (Preview + `Place Paper Order` + inline disclosure), filtered Orders tabs (`Open`, `Filled`, `Partially Filled`, `Cancelled`, `Rejected`, `All`), Order Detail timeline drawer, Positions tab with `Close Position`, and `LIVE DATA` / `PAPER MARKET` / `DEMO DATA` badges.
- Upgrade `RiskView.tsx` with full buying power, initial/maintenance margin, utilization %, drawdown, daily loss, largest exposures, warning vs blocking vs emergency states, Protected Flatten Paper Account workflow (requiring confirmation + backend verification), and Admin/Dev-only Reset control.

### Phase 5 — Verification & Documentation
- Expand Vitest unit, integration, and UI tests (`__tests__/`).
- Create/update `docs/paper-trading.md`, `docs/api/paper-trading.md`, `docs/deployment.md`, `docs/testing-paper-trading.md`, and `.env.example`.
- Run `typecheck`, `lint`, `vitest run`, and `next build`.
