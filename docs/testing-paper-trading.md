# OptionX — Testing & Paper Trading QA Guide

## Automated Test Commands
```bash
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run build
```

## Test Suites
- **`__tests__/calculations.test.ts`** — BSM pricing, Greeks, realized volatility, IV surface grid states, and hypothetical stress matrix.
- **`__tests__/tradingChart.test.tsx`** — TradingView Lightweight Charts normalization, time deduplication, and indicators.
- **`__tests__/platformBackend.test.ts`** — RBAC, MFA, refresh-token reuse revocation, controlled live gating, idempotency, reconciliation mismatch detection, and SHA-256 audit integrity.
- **`__tests__/paperTradingUnitAndIntegration.test.ts`** —
  - Market/Limit/Stop crossing rules, slippage (`ask + slippage`, `bid - slippage`), and maker/taker fees
  - Weighted-average entry price, realized/unrealized PnL, short option margin vs buying power
  - Structured risk errors (`STALE_QUOTE`, `REDUCE_ONLY_VIOLATION`, `INSUFFICIENT_BUYING_POWER`, kill-switch blocking)
  - Full paper lifecycle: `getQuote` -> `preview` -> `MARKET` fill -> resting `LIMIT` match on quote update -> cancel -> `closePaperPosition` -> `flattenPaperAccount` -> admin reset -> audit trail
  - HTTP authorization & cross-tenant isolation (`/api/paper/*` & `/api/market/*`)
- **`__tests__/paperTradingUi.test.tsx` & `__tests__/cockpitFlows.test.tsx`** —
  - Paper disclosure visibility & `Place Paper Order` button labeling
  - Preview breakdown + blocking validation error display
  - In-flight submit button locking + duplicate-click prevention
  - Positions tab -> `Close Ticket` prefill & `Flatten Paper Account` confirmation gate
  - Honest `READ_ONLY` unavailable states and provider health/stale transitions
