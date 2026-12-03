'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Layers, ShieldAlert } from 'lucide-react';
import {
  formatNumber,
  formatPct,
  formatSignedVolPts,
  formatTimestampTime,
  formatUsd,
} from '@/lib/formatters';
import type { OrderRecord } from '@/server/types/domain';
import { useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';
import { StatusBadge } from '@/components/primitives/StatusBadge';

type WorkbenchTab = 'chart' | 'slice' | 'ladder' | 'activity' | 'oms';

export function InstrumentWorkbench() {
  const router = useRouter();
  const [tab, setTab] = useState<WorkbenchTab>('chart');

  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const options = useCockpitStore((s) => s.options);
  const underlyings = useCockpitStore((s) => s.underlyings);
  const bars = useCockpitStore((s) => s.bars);
  const rvEstimates = useCockpitStore((s) => s.rvEstimates);
  const orderBook = useCockpitStore((s) => s.orderBook);
  const publicTrades = useCockpitStore((s) => s.publicTrades);
  const layout = useCockpitStore((s) => s.layout);
  const updateChartSettings = useCockpitStore((s) => s.updateChartSettings);

  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const authenticated = usePlatformStore((s) => s.authenticated);
  const orders = usePlatformStore((s) => s.orders);
  const strategies = usePlatformStore((s) => s.strategies);
  const submitOrderToBackend = usePlatformStore((s) => s.submitOrderToBackend);
  const approveOrder = usePlatformStore((s) => s.approveOrder);
  const cancelOrder = usePlatformStore((s) => s.cancelOrder);
  const setAuthModalOpen = usePlatformStore((s) => s.setAuthModalOpen);

  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'LIMIT' | 'MARKET'>('MARKET');
  const [quantity, setQuantity] = useState<number>(1);
  const [limitPrice, setLimitPrice] = useState<number>(0.05);
  const [strategyId, setStrategyId] = useState<string>('strat-manual-options');
  const [lastOrderResult, setLastOrderResult] = useState<{
    order?: OrderRecord;
    error?: string;
  } | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.instrumentName === selectedSymbol) ?? options[0],
    [options, selectedSymbol]
  );

  const underlying = selectedOption?.underlying ?? 'BTC';
  const historyBars = bars[underlying] ?? [];
  const rvEst = rvEstimates[underlying];
  const liveSpot =
    (underlying === 'BTC' ? underlyings.BTC?.price : underlyings.ETH?.price) ??
    selectedOption?.forwardPrice;

  const sameExpirySlice = useMemo(() => {
    if (!selectedOption) return [];
    return options
      .filter(
        (o) =>
          o.underlying === selectedOption.underlying &&
          o.expiry === selectedOption.expiry &&
          o.optionType === selectedOption.optionType &&
          o.impliedVolatility !== undefined
      )
      .sort((a, b) => a.strike - b.strike)
      .slice(0, 12);
  }, [options, selectedOption]);

  if (!selectedOption) {
    return (
      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-4 text-xs text-[var(--text-muted)]">
        Waiting for Deribit active option contract selection...
      </div>
    );
  }

  const ivRvSpread =
    selectedOption.impliedVolatility !== undefined && rvEst.rv !== null
      ? selectedOption.impliedVolatility - rvEst.rv
      : null;

  const closes = historyBars.map((b) => b.closePrice);
  const minP = closes.length ? Math.min(...closes) * 0.998 : 0;
  const maxP = closes.length ? Math.max(...closes) * 1.002 : 1;
  const spanP = Math.max(maxP - minP, 1);

  const rvPoints = historyBars
    .map((b, i) => ({ idx: i, rv: b.rollingRv }))
    .filter((x): x is { idx: number; rv: number } => x.rv !== null);
  const minRv = rvPoints.length ? Math.min(...rvPoints.map((r) => r.rv)) - 0.02 : 0.2;
  const maxRv = rvPoints.length ? Math.max(...rvPoints.map((r) => r.rv)) + 0.02 : 1.0;
  const spanRv = Math.max(maxRv - minRv, 0.05);

  const priceLine = historyBars
    .map((b, i) => {
      const x = (i / Math.max(historyBars.length - 1, 1)) * 550 + 44;
      const y = 148 - ((b.closePrice - minP) / spanP) * 124;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const rvLine = rvPoints
    .map((pt) => {
      const x = (pt.idx / Math.max(historyBars.length - 1, 1)) * 550 + 44;
      const y = 148 - ((pt.rv - minRv) / spanRv) * 124;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const filteredTrades = publicTrades.filter(
    (t) =>
      t.instrumentName === selectedOption.instrumentName ||
      t.instrumentName.startsWith(underlying)
  );

  const canSubmitOrder =
    authenticated &&
    (operatingMode === 'PAPER_TRADING' ||
      operatingMode === 'CONTROLLED_LIVE_TRADING');

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const idempotencyKey = `ui-${selectedOption.instrumentName}-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
    const res = await submitOrderToBackend({
      idempotencyKey,
      strategyId,
      instrument: selectedOption.instrumentName,
      side,
      quantity,
      orderType,
      limitPrice: orderType === 'LIMIT' ? limitPrice : undefined,
      timeInForce: 'GTC',
      marketContext: {
        bid: selectedOption.bid,
        ask: selectedOption.ask,
        markUsd: selectedOption.markUsd,
        spotPrice: liveSpot,
        dataAgeMs: selectedOption.freshness.ageMs,
        exchangeConnected: selectedOption.freshness.state === 'connected',
        instrumentActive: true,
      },
    });
    setLastOrderResult(res);
  };

  return (
    <div className="space-y-3">
      {/* Instrument Context Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--bg-base)] px-3 py-2">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div>
            <span className="text-[10px] uppercase text-[var(--text-muted)] block">
              Selected Deribit Contract
            </span>
            <span className="font-mono-num font-semibold text-[var(--cyan-hyperiv)]">
              {selectedOption.instrumentName}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-[var(--text-muted)] block">
              Deribit IV / Derived RV
            </span>
            <span className="font-mono-num text-[var(--text-primary)]">
              {selectedOption.impliedVolatility !== undefined
                ? formatPct(selectedOption.impliedVolatility)
                : 'N/A'}{' '}
              /{' '}
              {rvEst.rv !== null ? formatPct(rvEst.rv) : 'INSUFFICIENT'}{' '}
              {ivRvSpread !== null && (
                <span
                  className={
                    ivRvSpread >= 0
                      ? 'text-[var(--green-profit)]'
                      : 'text-[var(--amber-warning)]'
                  }
                >
                  ({formatSignedVolPts(ivRvSpread)})
                </span>
              )}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-[var(--text-muted)] block">
              Mark ($) / OI / 24h Vol
            </span>
            <span className="font-mono-num text-[var(--text-primary)]">
              {selectedOption.markUsd !== undefined
                ? formatUsd(selectedOption.markUsd)
                : 'N/A'}{' '}
              · OI {selectedOption.openInterest ?? 0} · Vol {selectedOption.volume24h ?? 0}
            </span>
          </div>
          <StatusBadge
            label={`SOURCE: DERIBIT (${selectedOption.freshness.state.toUpperCase()})`}
            tone={selectedOption.freshness.state === 'connected' ? 'normal' : 'warning'}
            compact
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => router.push('/hyperiv')}
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] hover:border-[var(--cyan-hyperiv)]"
          >
            <Layers className="h-3 w-3 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <span>Inspect Market Surface</span>
          </button>
          <button
            type="button"
            onClick={() => router.push('/pricing')}
            className="rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] hover:border-[var(--cyan-hyperiv)]"
          >
            BSM Pricing Check
          </button>
          <button
            type="button"
            onClick={() => router.push('/risk')}
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] hover:border-[var(--amber-warning)]"
          >
            <ShieldAlert className="h-3 w-3 text-[var(--amber-warning)]" aria-hidden="true" />
            <span>Stress &amp; Reconciliation</span>
          </button>
          <StatusBadge
            label={
              operatingMode === 'PAPER_TRADING'
                ? 'PAPER OMS READY'
                : operatingMode === 'CONTROLLED_LIVE_TRADING'
                  ? 'CONTROLLED LIVE'
                  : 'ORDER ENTRY DISABLED'
            }
            tone={
              operatingMode === 'PAPER_TRADING'
                ? 'warning'
                : operatingMode === 'CONTROLLED_LIVE_TRADING'
                  ? 'breach'
                  : 'muted'
            }
            compact
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap items-center gap-1"
          role="tablist"
          aria-label="Instrument Context Views"
        >
          {(
            [
              { id: 'chart', label: 'Spot & Derived RV Chart' },
              { id: 'slice', label: 'Deribit Strike Slice' },
              { id: 'ladder', label: 'Deribit Order Book (Read-Only)' },
              { id: 'activity', label: 'Live Public Trades' },
              { id: 'oms', label: `OMS & Risk Ticket (${orders.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded border px-2.5 py-1 text-[11px] ${
                tab === t.id
                  ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)] font-medium'
                  : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'chart' && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(['15m', '1h', '4h'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => updateChartSettings({ chartRange: r })}
                className={`rounded border px-1.5 py-0.5 font-mono-num ${
                  layout.chartRange === r
                    ? 'border-[var(--cyan-hyperiv)] text-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)]'
                    : 'border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                {r}
              </button>
            ))}
            <label className="inline-flex items-center gap-1 ml-1 text-[var(--text-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={layout.showRvSeries}
                onChange={(e) => updateChartSettings({ showRvSeries: e.target.checked })}
                className="accent-[var(--cyan-hyperiv)]"
              />
              <span>Show Rolling RV</span>
            </label>
          </div>
        )}
      </div>

      {/* Tab Content */}
      {tab === 'chart' && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-[var(--text-muted)]">
              Binance {underlying}USDT ({layout.chartRange} klines) —{' '}
              <span className="text-[var(--cyan-hyperiv)]">
                Cyan: Spot {liveSpot ? formatUsd(liveSpot) : '--'}
              </span>
              {layout.showRvSeries && (
                <span className="text-[var(--amber-warning)] ml-2">
                  Amber: Derived RV ({rvEst.rv !== null ? formatPct(rvEst.rv) : 'N/A'})
                </span>
              )}
            </span>
            <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
              {rvEst.windowLength} · {rvEst.sampleCount} samples · {rvEst.annualizationMethod}
            </span>
          </div>

          {historyBars.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-[var(--text-muted)] font-mono-num">
              Loading real Binance historical klines for {underlying}USDT...
            </div>
          ) : (
            <svg
              viewBox="0 0 610 170"
              className="w-full h-44"
              role="img"
              aria-label={`Binance ${underlying}USDT historical price and derived realized volatility chart`}
            >
              {[0, 1, 2, 3].map((idx) => {
                const y = 24 + idx * 41;
                const val = maxP - (idx / 3) * spanP;
                return (
                  <g key={idx}>
                    <line x1="44" y1={y} x2="594" y2={y} stroke="#21262D" strokeWidth="1" />
                    <text x="2" y={y + 3} fill="#8B949E" fontSize="9" fontFamily="monospace">
                      {val.toFixed(0)}
                    </text>
                  </g>
                );
              })}
              <polyline fill="none" stroke="#00E5FF" strokeWidth="2" points={priceLine} />
              {layout.showRvSeries && rvPoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#FFB300"
                  strokeWidth="1.6"
                  strokeDasharray="4 3"
                  points={rvLine}
                />
              )}
            </svg>
          )}
        </div>
      )}

      {tab === 'slice' && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span>
              Observed Deribit Strike Smile — {selectedOption.underlying} {selectedOption.expiry} ({selectedOption.optionType.toUpperCase()})
            </span>
            <button
              type="button"
              onClick={() => router.push('/hyperiv')}
              className="text-[var(--cyan-hyperiv)] hover:underline"
            >
              Open Full 3D Surface →
            </button>
          </div>
          {sameExpirySlice.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)]">
              No observed IV quotes for this expiry slice.
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-1.5 text-center font-mono-num text-[11px]">
              {sameExpirySlice.map((pt) => (
                <div
                  key={pt.instrumentName}
                  className={`rounded border p-1.5 ${
                    pt.instrumentName === selectedOption.instrumentName
                      ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-panel)]'
                  }`}
                >
                  <div className="text-[10px] text-[var(--text-muted)]">
                    K={pt.strike.toLocaleString()}
                  </div>
                  <div className="text-[var(--text-primary)] font-semibold">
                    {pt.impliedVolatility !== undefined
                      ? formatPct(pt.impliedVolatility, 1)
                      : '--'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'ladder' && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-[var(--text-muted)]">
              Deribit Public Order Book — <strong>Read-Only Market Context</strong>
            </span>
            <div className="flex items-center gap-3 font-mono-num">
              <span>
                Mid (coin):{' '}
                <strong className="text-[var(--text-primary)]">
                  {orderBook?.midpoint !== null && orderBook?.midpoint !== undefined
                    ? orderBook.midpoint.toFixed(4)
                    : 'N/A'}
                </strong>
              </span>
              <span>
                Spread:{' '}
                <strong className="text-[var(--amber-warning)]">
                  {orderBook?.spreadPct !== null && orderBook?.spreadPct !== undefined
                    ? `${orderBook.spreadPct.toFixed(2)}%`
                    : 'N/A'}
                </strong>
              </span>
            </div>
          </div>

          {!orderBook || orderBook.levels.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)] font-mono-num py-3 text-center">
              Loading public order book for {selectedOption.instrumentName}...
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-right font-mono-num text-[11px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-1 px-2 text-left">Lvl</th>
                    <th className="py-1 px-2">Bid Size</th>
                    <th className="py-1 px-2">Bid (Coin)</th>
                    <th className="py-1 px-2">Ask (Coin)</th>
                    <th className="py-1 px-2">Ask Size</th>
                  </tr>
                </thead>
                <tbody>
                  {orderBook.levels.map((row) => (
                    <tr key={row.level} className="border-b border-[var(--border-subtle)]">
                      <td className="py-1 px-2 text-left text-[var(--text-muted)]">
                        L{row.level}
                      </td>
                      <td className="py-1 px-2 text-[var(--green-profit)]">
                        {row.bidSize !== null ? row.bidSize.toFixed(1) : '--'}
                      </td>
                      <td className="py-1 px-2 text-[var(--text-primary)]">
                        {row.bidPrice !== null ? formatNumber(row.bidPrice, 4) : '--'}
                      </td>
                      <td className="py-1 px-2 text-[var(--text-primary)]">
                        {row.askPrice !== null ? formatNumber(row.askPrice, 4) : '--'}
                      </td>
                      <td className="py-1 px-2 text-[var(--red-risk)]">
                        {row.askSize !== null ? row.askSize.toFixed(1) : '--'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'activity' && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2 text-[11px]">
          <div className="text-[var(--text-muted)] uppercase text-[10px] font-semibold">
            Live Public Trades (Deribit Options &amp; Binance Spot)
          </div>
          {filteredTrades.length === 0 ? (
            <div className="text-[var(--text-muted)]">
              Waiting for public trade prints on {selectedOption.instrumentName} / {underlying}...
            </div>
          ) : (
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {filteredTrades.slice(0, 15).map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1 font-mono-num"
                >
                  <span>
                    <strong className="text-[var(--cyan-hyperiv)] uppercase">
                      [{t.source}]
                    </strong>{' '}
                    {t.instrumentName}{' '}
                    <span
                      className={
                        t.direction === 'buy'
                          ? 'text-[var(--green-profit)]'
                          : 'text-[var(--red-risk)]'
                      }
                    >
                      {t.direction.toUpperCase()}
                    </span>{' '}
                    {t.amount} @ {t.price}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    {formatTimestampTime(t.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'oms' && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-[var(--text-primary)]">
                Server-Validated Order Ticket &amp; Lifecycle
              </span>
              <p className="text-[11px] text-[var(--text-muted)]">
                All orders pass 19 server-side pre-trade risk checks before entering SUBMITTING.
              </p>
            </div>
            {!authenticated && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="rounded border border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] px-2.5 py-1 text-[11px] text-[var(--cyan-hyperiv)]"
              >
                Sign In to Access OMS
              </button>
            )}
          </div>

          {!canSubmitOrder ? (
            <div className="rounded border border-[var(--amber-warning)]/50 bg-[var(--amber-muted)] px-3 py-2 text-[11px] font-mono-num text-[var(--amber-warning)]">
              {!authenticated
                ? 'AUTHENTICATION REQUIRED: Sign in with RESEARCHER/TRADER/ADMIN role and switch operating mode to PAPER_TRADING.'
                : `OPERATING MODE ${operatingMode}: Order submission is disabled in ${operatingMode}.`}
            </div>
          ) : (
            <form
              onSubmit={handleSubmitOrder}
              className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-2.5"
            >
              <div>
                <label className="block text-[10px] text-[var(--text-muted)] uppercase">Side</label>
                <select
                  value={side}
                  onChange={(e) => setSide(e.target.value as 'BUY' | 'SELL')}
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
                >
                  <option value="BUY">BUY</option>
                  <option value="SELL">SELL</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-[var(--text-muted)] uppercase">Type</label>
                <select
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as 'LIMIT' | 'MARKET')}
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
                >
                  <option value="MARKET">MARKET</option>
                  <option value="LIMIT">LIMIT</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-[var(--text-muted)] uppercase">Qty</label>
                <input
                  type="number"
                  step={0.5}
                  min={0.1}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
                />
              </div>
              {orderType === 'LIMIT' && (
                <div>
                  <label className="block text-[10px] text-[var(--text-muted)] uppercase">
                    Limit (Coin)
                  </label>
                  <input
                    type="number"
                    step={0.0005}
                    value={limitPrice}
                    onChange={(e) => setLimitPrice(Number(e.target.value))}
                    className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
                  />
                </div>
              )}
              <div>
                <label className="block text-[10px] text-[var(--text-muted)] uppercase">
                  Strategy
                </label>
                <select
                  value={strategyId}
                  onChange={(e) => setStrategyId(e.target.value)}
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
                >
                  {strategies.map((s) => (
                    <option key={s.strategyId} value={s.strategyId}>
                      {s.name} ({s.state})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="rounded border border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] px-3 py-1 font-semibold text-[var(--cyan-hyperiv)]"
              >
                Submit ({operatingMode === 'PAPER_TRADING' ? 'PAPER' : 'LIVE REQ'})
              </button>
            </form>
          )}

          {lastOrderResult?.error && (
            <div className="rounded border border-[var(--red-risk)]/60 bg-[var(--red-muted)] px-3 py-1.5 text-[11px] font-mono-num text-[var(--red-risk)]">
              {lastOrderResult.error}
            </div>
          )}

          {lastOrderResult?.order?.riskCheckResult && (
            <div className="rounded border border-[var(--border)] bg-[var(--bg-panel)] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between font-mono-num text-[11px]">
                <span>
                  Pre-Trade Risk Result for {lastOrderResult.order.orderId} ({lastOrderResult.order.status})
                </span>
                <StatusBadge
                  label={lastOrderResult.order.riskCheckResult.approved ? 'RISK APPROVED' : 'RISK BLOCKED'}
                  tone={lastOrderResult.order.riskCheckResult.approved ? 'normal' : 'breach'}
                  compact
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 text-[10px] font-mono-num">
                {lastOrderResult.order.riskCheckResult.checks
                  .filter((c) => c.status !== 'pass')
                  .map((c) => (
                    <div
                      key={c.name}
                      className="rounded border border-[var(--red-risk)]/40 bg-[var(--red-muted)] px-2 py-1"
                    >
                      <strong>{c.name}:</strong> {c.reason ?? c.status}
                    </div>
                  ))}
              </div>
            </div>
          )}

          {orders.length > 0 && (
            <div className="overflow-x-auto max-h-48 overflow-y-auto">
              <table className="w-full border-collapse text-left text-[11px] font-mono-num">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-1 px-2">Order ID</th>
                    <th className="py-1 px-2">Mode</th>
                    <th className="py-1 px-2">Instrument</th>
                    <th className="py-1 px-2">Side / Qty</th>
                    <th className="py-1 px-2">Status</th>
                    <th className="py-1 px-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 12).map((o) => (
                    <tr key={o.orderId} className="border-b border-[var(--border-subtle)]">
                      <td className="py-1 px-2 text-[var(--text-muted)]">{o.orderId}</td>
                      <td className="py-1 px-2">
                        <StatusBadge
                          label={o.operatingMode === 'PAPER_TRADING' ? 'PAPER' : 'LIVE'}
                          tone={o.operatingMode === 'PAPER_TRADING' ? 'warning' : 'breach'}
                          compact
                        />
                      </td>
                      <td className="py-1 px-2 text-[var(--cyan-hyperiv)]">{o.instrument}</td>
                      <td className="py-1 px-2">
                        {o.side} {o.filledQuantity}/{o.quantity}
                      </td>
                      <td className="py-1 px-2">
                        <StatusBadge
                          label={o.status}
                          tone={
                            o.status === 'FILLED'
                              ? 'normal'
                              : o.status === 'REJECTED' || o.status === 'RECONCILIATION_REQUIRED'
                                ? 'breach'
                                : 'cyan'
                          }
                          compact
                        />
                      </td>
                      <td className="py-1 px-2 space-x-1">
                        {o.status === 'PENDING_APPROVAL' && (
                          <button
                            type="button"
                            onClick={() => approveOrder(o.orderId, true)}
                            className="rounded border border-[var(--green-profit)] px-1.5 py-0.5 text-[10px] text-[var(--green-profit)]"
                          >
                            Approve
                          </button>
                        )}
                        {(o.status === 'ACKNOWLEDGED' ||
                          o.status === 'PARTIALLY_FILLED' ||
                          o.status === 'PENDING_APPROVAL') && (
                          <button
                            type="button"
                            onClick={() => cancelOrder(o.orderId)}
                            className="rounded border border-[var(--red-risk)] px-1.5 py-0.5 text-[10px] text-[var(--red-risk)]"
                          >
                            Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
