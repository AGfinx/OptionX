# OptionX — Paper Trading Behavior & Architecture

> **Simulated Execution Notice:** All orders, fills, balances, margin figures, and PnL calculations in **PAPER TRADING MODE** are completely simulated. **Simulated fills do not guarantee live-market liquidity, queue priority, or execution prices.** No live exchange or brokerage orders are transmitted.

---

## 1. Operating Workflow
1. OptionX boots in **`READ_ONLY`** (`READ-ONLY MODE`) by default.
2. Users authenticate via the **Auth / Session** dialog and switch operating mode to **`PAPER_TRADING`** (`PAPER TRADING MODE`).
3. Market data quotes, charts, options chains, and order books display explicit source and freshness tags:
   - **`LIVE DATA`** — public unauthenticated Deribit / Binance feeds connected and within freshness bounds (`<= 10s` Deribit, `<= 8s` Binance).
   - **`PAPER MARKET`** — deterministic server-side BSM reference feed used when `MARKET_DATA_MODE=paper` or external public endpoints are unavailable.
   - **`DEMO DATA`** — deterministic reference mode when `MARKET_DATA_MODE=demo`.

## 2. Deterministic Simulation Rules (`server/exchanges/exchangeAdapter.ts`)

### Slippage & Fill Pricing
For taker executions (`MARKET`, crossing `LIMIT`, and triggered `STOP`):
- Base half-slippage: $\text{refMid} \times 5\text{ bps} \times \left(1 + \min\left(\frac{\text{quantity}}{50}, 0.5\right)\right)$
- **Buy fill price:** `ask + slippagePerUnit`
- **Sell fill price:** `max(0.01, bid - slippagePerUnit)`

### Order Type Crossing Rules
- **`MARKET`:** Executes immediately when quote is fresh and buying power/risk checks pass.
- **`LIMIT`:**
  - Crosses immediately when `side === 'BUY' ? limitPrice >= ask : limitPrice <= bid`.
  - Non-crossing **`GTC`** limit rests open in **`ACKNOWLEDGED`** state until incoming/polled quotes satisfy the crossing condition or the user cancels it.
  - Non-crossing **`IOC`** / **`FOK`** expires immediately (`EXPIRED`).
  - Large crossing `LIMIT GTC` orders (`quantity > 5`) simulate a deterministic **60% partial fill** (`PARTIALLY_FILLED`), leaving 40% open in remaining quantity.
- **`STOP`:**
  - Triggers when `side === 'BUY' ? ask >= stopPrice : bid <= stopPrice`.
  - Executes at simulated stop-market price when triggered; rests in `ACKNOWLEDGED` until triggered.

### Simulated Fees
- **Taker fill:** `5 bps` (`0.0005 * notional`, minimum `$0.01`).
- **Passive resting maker fill:** `3 bps` (`0.0003 * notional`, minimum `$0.01`).

## 3. Portfolio & Accounting Model (`server/portfolio/accounting.ts`)
- **Cash Settlement:** Buying debits `fillQty * fillPriceUsd + feeUsd`; selling credits `fillQty * fillPriceUsd - feeUsd`.
- **Weighted Average Entry & Realized PnL:**
  - Adding in the same direction updates weighted-average entry cost.
  - Reducing, closing, or flipping realizes `(exitPrice - avgEntry) * closedQty` (long) or `(avgEntry - exitPrice) * closedQty` (short) minus fees.
- **Short Option Margin & Buying Power:**
  - Long options are fully collateralized by paid premium.
  - Short option positions lock initial margin (`max(mark * 1.4, $350) * abs(qty)`) and maintenance margin (`max(mark * 0.35, $220) * abs(qty)`).
  - Open resting orders reserve estimated required buying power.
  - `buyingPower = max(0, availableCash - usedMargin)`.
  - `netLiquidationValue = cashBalance + sum(netQuantity * markPrice)`.

## 4. Risk Validation, Fail-Closed Rules & Kill Switch
All 19 server risk checks in `server/risk/riskEngine.ts` execute on **both preview and final submit** (frontend checks are informational only):
- Fails closed whenever quotes are unavailable (`MARKET_DATA_UNAVAILABLE`), stale (`> 15s`, `STALE_QUOTE`), or the paper account kill switch is engaged (`PAPER_KILL_SWITCH_ACTIVE`).
- Enforces `REDUCE_ONLY_VIOLATION`, `INSUFFICIENT_BUYING_POWER`, `MARGIN_VIOLATION` (strict 50% cash-margin ratio), `MAX_POSITION_SIZE_EXCEEDED`, `MAX_NOTIONAL_EXCEEDED`, `DRAWDOWN_LIMIT_BREACHED` (5%), `DUPLICATE_ORDER` (5s guard), and `idempotencyKey` deduplication.
- **Flatten Paper Account (`POST /api/paper/account/flatten`):** Cancels all open paper orders, submits reduce-only closing orders for open positions, verifies zero remaining positions/open orders, and appends a `PAPER_ACCOUNT_FLATTEN` audit entry.

## 5. External Repository Evaluation
- **Evaluated Reference:** [Open-Agent-Tools/open-paper-trading-mcp](https://github.com/Open-Agent-Tools/open-paper-trading-mcp)
- **Decision:** Kept OptionX's native TypeScript paper-trading engine (`server/oms/orderService.ts`, `server/exchanges/exchangeAdapter.ts`, `server/risk/riskEngine.ts`, `server/portfolio/accounting.ts`, `server/market/marketDataAdapter.ts`, `server/audit/auditService.ts`) rather than importing the Python/FastAPI service wholesale, avoiding duplicate OMS/risk logic and staying aligned with Next.js App Router and Cloudflare Workers (`@opennextjs/cloudflare`).
