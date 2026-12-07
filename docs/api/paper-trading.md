# OptionX — Paper Trading & Market Data API Contracts

All `/api/paper/*` endpoints require an active authenticated session cookie (`hyperiv_session`), enforce organization-level account ownership (`accountId` mismatch returns `403`), enforce CSRF origin + sliding-window rate limits, and emit SHA-256 hash-chained `audit_events`. State-mutating paper order/account endpoints additionally require verified MFA.

---

## Market Data Endpoints

### `GET /api/market/quote/:symbol`
Returns the normalized top-of-book quote (`LIVE DATA`, `PAPER MARKET`, or `DEMO DATA`).
- **Response (`200`):**
  ```json
  {
    "quote": {
      "symbol": "BTC-25DEC26-96000-C",
      "underlying": "BTC",
      "instrumentType": "option",
      "bid": 1930,
      "ask": 2026.5,
      "markPrice": 1978,
      "spotPrice": 96500,
      "impliedVolatility": 0.58,
      "delta": 0.51,
      "stale": false,
      "ageMs": 90,
      "dataSource": "LIVE DATA"
    }
  }
  ```

### `GET /api/market/candles/:symbol?timeframe=1h&limit=60`
Returns OHLCV candles with `dataSource`.

### `GET /api/market/options/:underlying`
Returns active BTC or ETH option chain contracts with `LIVE DATA` or deterministic `PAPER MARKET` quotes and estimated Greeks.

---

## Paper Trading Endpoints

### `GET /api/paper/account` & `GET /api/paper/account/summary`
Returns simulated balances (`startingCashUsd`, `availableCashUsd`, `buyingPowerUsd`, `usedMarginUsd`, `maintenanceMarginUsd`, `netLiquidationValueUsd`, `realizedPnlUsd`, `unrealizedPnlUsd`, `todayFeesUsd`, `status`, `killSwitchActive`), open order/position counts, net Greeks, and risk limits.

### `POST /api/paper/orders/preview`
Pre-validates an order against live/paper market data without mutating state.
- **Request Body:**
  ```json
  {
    "instrument": "BTC-25DEC26-96000-C",
    "side": "BUY",
    "quantity": 1,
    "orderType": "LIMIT",
    "limitPrice": 2050,
    "timeInForce": "GTC",
    "reduceOnly": false,
    "strategyId": "strat-manual-options",
    "strategyTag": "vol-entry"
  }
  ```
- **Response (`200`):**
  Returns `normalizedOrder`, `marketQuote`, `estimatedFillPriceUsd`, `estimatedNotionalUsd`, `estimatedFeesUsd`, `estimatedSlippageUsd`, `requiredMarginUsd`, `buyingPowerImpactUsd`, `projectedBuyingPowerUsd`, `projectedPosition`, `projectedGreeks`, `approved`, `warnings`, `errors` (`{ code, message, field, severity }`), and `disclosure`.

### `GET /api/paper/orders` & `POST /api/paper/orders`
- `GET /api/paper/orders?status=OPEN&evaluateOpen=1`: Lists org paper orders (optionally evaluating resting open limit/stop orders against latest quotes).
- `POST /api/paper/orders`: Re-runs all 19 server risk checks with `idempotencyKey` / `clientOrderId` deduplication and executes via `PaperTradingExchangeAdapter`. Returns `201` (`FILLED`, `PARTIALLY_FILLED`, `ACKNOWLEDGED`) or `422` (`REJECTED` / `EXPIRED` with `rejectionCode` and `rejectionReason`).

### `POST /api/paper/orders/:id/cancel`
Transitions an open `ACKNOWLEDGED` or `PARTIALLY_FILLED` paper order to `CANCELLED`, releasing reserved buying power and appending an `ORDER_CANCEL` audit event.

### `GET /api/paper/fills` & `GET /api/paper/positions`
Lists paper fill records and current open paper positions (`side`, `netQuantity`, `avgEntryPriceUsd`, `markPriceUsd`, `marketValueUsd`, `unrealizedPnlUsd`, `realizedPnlUsd`, `delta`, `gamma`, `theta`, `vega`, `marginImpactUsd`).

### `POST /api/paper/positions/:symbol/close`
Submits a reduce-only closing paper market order through full server risk validation.

### `POST /api/paper/account/flatten`
Requires `{ "confirmFlatten": true }`. Cancels all open paper orders, closes all open positions, verifies flat state, and returns `{ verifiedFlat, cancelledOrderIds, closingOrderIds, failures, durationMs }`.

### `POST /api/paper/account/reset` *(Admin / Development Guard Only)*
Resets paper orders, fills, positions, and cash balance. Strictly forbidden to non-admin roles when `NODE_ENV=production`.

### `GET /api/paper/risk/limits` & `GET /api/paper/audit-events`
Returns organization risk limits and SHA-256 hash-chained audit records with integrity verification.
