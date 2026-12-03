# OptionX

**OptionX** is an institutional crypto-options trading cockpit and quantitative volatility workstation built with **Next.js 15 App Router**, **React 19**, **Tailwind CSS**, **Three.js**, and **TradingView Lightweight Charts**.

It connects live unauthenticated public market feeds (**Deribit** options/order books/trades, **Binance** spot quotes/klines, and **CoinGecko** reference prices) to a gated server backend with **RBAC**, **MFA**, a **19-check Pre-Trade Risk Engine**, a **13-state OMS**, a **Global Kill Switch**, and **SHA-256 hash-chained audit logging**. Default boot mode is **`READ_ONLY`**.

## Documentation
- **[Project Architecture & Complete Overview](docs/PROJECT_OVERVIEW.md)** — Full guide to everything in this repository: UI routes, market-data providers, quantitative calculations, TradingView charts, state stores, risk checks, API endpoints, database migrations, and tests.
- **[Deployment, Operations & Compliance Guide](docs/DEPLOYMENT_AND_OPERATIONS.md)** — Cloudflare Workers (`@opennextjs/cloudflare` / `optionx`), encrypted secrets, operating modes, and operational runbooks.

## Quickstart

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

### Verification Commands
```bash
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run build
```

### Cloudflare Workers Build & Deploy
```bash
pnpm run cf:build
npx wrangler deploy
```
