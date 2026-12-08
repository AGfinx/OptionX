'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Layers, X } from 'lucide-react';
import { formatTimestampTime, formatUsd } from '@/lib/formatters';
import type { LiveOptionQuote } from '@/lib/schemas/cockpit';
import type {
  OrderPreviewResponse,
  OrderRecord,
} from '@/server/types/domain';
import { usePlatformStore } from '@/state/usePlatformStore';
import { StatusBadge } from '@/components/primitives/StatusBadge';

type OrderFilter = 'ALL' | 'OPEN' | 'FILLED' | 'PARTIALLY_FILLED' | 'CANCELLED' | 'REJECTED';

type Props = {
  selectedOption: LiveOptionQuote;
  liveSpot?: number;
};

export function PaperOrderTicket({ selectedOption, liveSpot }: Props) {
  const authenticated = usePlatformStore((s) => s.authenticated);
  const session = usePlatformStore((s) => s.session);
  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const account = usePlatformStore((s) => s.account);
  const orders = usePlatformStore((s) => s.orders);
  const strategies = usePlatformStore((s) => s.strategies);
  const orderPrefill = usePlatformStore((s) => s.orderPrefill);
  const setOrderPrefill = usePlatformStore((s) => s.setOrderPrefill);
  const setAuthModalOpen = usePlatformStore((s) => s.setAuthModalOpen);
  const switchMode = usePlatformStore((s) => s.switchMode);
  const previewOrderToBackend = usePlatformStore((s) => s.previewOrderToBackend);
  const submitOrderToBackend = usePlatformStore((s) => s.submitOrderToBackend);
  const approveOrder = usePlatformStore((s) => s.approveOrder);
  const cancelOrder = usePlatformStore((s) => s.cancelOrder);

  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT' | 'STOP'>('MARKET');
  const [quantity, setQuantity] = useState<number>(1);
  const [limitPrice, setLimitPrice] = useState<number>(
    selectedOption.markUsd ? Number(selectedOption.markUsd.toFixed(2)) : 1500
  );
  const [stopPrice, setStopPrice] = useState<number>(
    selectedOption.markUsd ? Number(selectedOption.markUsd.toFixed(2)) : 1500
  );
  const [timeInForce, setTimeInForce] = useState<'GTC' | 'IOC' | 'FOK'>('GTC');
  const [reduceOnly, setReduceOnly] = useState<boolean>(false);
  const [strategyId, setStrategyId] = useState<string>('strat-manual-options');
  const [strategyTag, setStrategyTag] = useState<string>('manual-paper');

  const [submitting, setSubmitting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<OrderPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [lastOrderResult, setLastOrderResult] = useState<{
    order?: OrderRecord;
    error?: string;
  } | null>(null);
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('ALL');
  const [detailOrder, setDetailOrder] = useState<OrderRecord | null>(null);
  const inFlightLockRef = useRef(false);

  const lastInitKeyRef = useRef<string | null>(null);

  // Initialize default limit/stop price only when switching instruments (or when quote first arrives), never on every live tick
  useEffect(() => {
    const key = `${selectedOption.instrumentName}:${selectedOption.markUsd !== undefined ? '1' : '0'}`;
    if (lastInitKeyRef.current === key) return;
    const isInstrumentSwitch =
      lastInitKeyRef.current === null ||
      !lastInitKeyRef.current.startsWith(`${selectedOption.instrumentName}:`);
    lastInitKeyRef.current = key;
    if (selectedOption.markUsd !== undefined) {
      const px = Number(selectedOption.markUsd.toFixed(2));
      setLimitPrice(px);
      setStopPrice(px);
    }
    if (isInstrumentSwitch) {
      setPreview(null);
      setPreviewError(null);
    }
  }, [selectedOption.instrumentName, selectedOption.markUsd]);

  // Apply closing prefill from Positions panel
  useEffect(() => {
    if (!orderPrefill) return;
    if (orderPrefill.side) setSide(orderPrefill.side);
    if (orderPrefill.quantity !== undefined) setQuantity(orderPrefill.quantity);
    if (orderPrefill.orderType) setOrderType(orderPrefill.orderType);
    if (orderPrefill.reduceOnly !== undefined) setReduceOnly(orderPrefill.reduceOnly);
    if (orderPrefill.strategyTag !== undefined) setStrategyTag(orderPrefill.strategyTag);
    setPreview(null);
    setOrderPrefill(null);
  }, [orderPrefill, setOrderPrefill]);

  const spot = liveSpot ?? selectedOption.forwardPrice ?? selectedOption.indexPrice ?? 96_500;
  const buildPayload = () => {
    const uid = globalThis.crypto?.randomUUID?.() ?? String(Date.now());
    return {
      idempotencyKey: `ui-${selectedOption.instrumentName}-${uid}`,
      clientOrderId: `cid-${uid.slice(0, 10)}`,
      strategyId,
      strategyTag: strategyTag.trim() || undefined,
      instrument: selectedOption.instrumentName,
      side,
      quantity,
      orderType,
      limitPrice: orderType === 'LIMIT' ? limitPrice : undefined,
      stopPrice: orderType === 'STOP' ? stopPrice : undefined,
      timeInForce,
      reduceOnly,
      marketContext: {
        bid:
          selectedOption.bidUsd ??
          (selectedOption.bid !== undefined ? Number((selectedOption.bid * spot).toFixed(2)) : undefined),
        ask:
          selectedOption.askUsd ??
          (selectedOption.ask !== undefined ? Number((selectedOption.ask * spot).toFixed(2)) : undefined),
        markUsd: selectedOption.markUsd,
        spotPrice: spot,
        dataAgeMs: selectedOption.freshness.ageMs,
        exchangeConnected: selectedOption.freshness.state === 'connected',
        instrumentActive: true,
        delta: selectedOption.delta,
        gamma: selectedOption.gamma,
        theta: selectedOption.theta,
        vega: selectedOption.vega,
      },
    };
  };

  const canSubmitOrder =
    authenticated &&
    (operatingMode === 'PAPER_TRADING' ||
      operatingMode === 'CONTROLLED_LIVE_TRADING');

  const isKilled =
    operatingMode === 'HALTED' ||
    Boolean(account?.killSwitchActive) ||
    account?.status === 'KILLED';

  // Client-side pre-submit validation — catches obvious errors before a round-trip to the server
  const validateOrder = (): { valid: boolean; errors: string[] } => {
    const errors: string[] = [];
    if (!quantity || !Number.isFinite(quantity) || quantity <= 0) {
      errors.push('Quantity must be greater than 0');
    }
    if (orderType === 'LIMIT' && (!limitPrice || !Number.isFinite(limitPrice) || limitPrice <= 0)) {
      errors.push('Limit orders require a positive limit price');
    }
    if (orderType === 'STOP' && (!stopPrice || !Number.isFinite(stopPrice) || stopPrice <= 0)) {
      errors.push('Stop orders require a positive stop price');
    }
    if (selectedOption.freshness.state === 'stale' || selectedOption.freshness.state === 'disconnected') {
      errors.push('Market data is stale — order submission blocked');
    }
    if (!authenticated) {
      errors.push('Authentication required');
    }
    if (isKilled) {
      errors.push('System is halted or account kill switch is active');
    }
    return { valid: errors.length === 0, errors };
  };

  const handlePreview = async () => {
    setPreviewing(true);
    setPreviewError(null);
    try {
      const res = await previewOrderToBackend(buildPayload());
      if (res.error) {
        setPreviewError(res.error);
        setPreview(null);
      } else if (res.preview) {
        setPreview(res.preview);
      }
    } finally {
      setPreviewing(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightLockRef.current || submitting || isKilled) return;

    // Client-side pre-submit validation
    const validation = validateOrder();
    if (!validation.valid) {
      setLastOrderResult({ error: validation.errors.join(' · ') });
      return;
    }

    inFlightLockRef.current = true;
    setSubmitting(true);
    setLastOrderResult(null);
    try {
      const res = await submitOrderToBackend(buildPayload());
      setLastOrderResult(res);
    } finally {
      setSubmitting(false);
      inFlightLockRef.current = false;
    }
  };

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (orderFilter === 'ALL') return true;
      if (orderFilter === 'OPEN') {
        return o.status === 'ACKNOWLEDGED' || o.status === 'PARTIALLY_FILLED';
      }
      return o.status === orderFilter;
    });
  }, [orders, orderFilter]);

  const activeDetailOrder = detailOrder
    ? orders.find((o) => o.orderId === detailOrder.orderId) ?? detailOrder
    : null;

  return (
    <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-3 text-xs">
      {/* Header + Buying Power Context */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[var(--text-primary)]">
              Simulated Paper Order Ticket &amp; Lifecycle
            </span>
            <StatusBadge label="PAPER ONLY" tone="warning" compact />
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            Every order passes 19 server-side risk checks; market buys fill at ask + slippage, sells at bid - slippage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {account && operatingMode !== 'READ_ONLY' && (
            <div className="rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2.5 py-1 font-mono-num text-[11px]">
              <span className="text-[var(--text-muted)] mr-1">Buying Power:</span>
              <strong className="text-[var(--green-profit)]">
                {formatUsd(account.buyingPowerUsd ?? account.cashBalanceUsd)}
              </strong>
            </div>
          )}
          {!authenticated && (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="rounded border border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] px-2.5 py-1 text-[11px] text-[var(--cyan-hyperiv)]"
            >
              Sign In to Access Paper OMS
            </button>
          )}
        </div>
      </div>

      {!canSubmitOrder ? (
        <div className="rounded border border-[var(--amber-warning)]/50 bg-[var(--amber-muted)] px-3 py-2 text-[11px] font-mono-num text-[var(--amber-warning)] flex flex-wrap items-center justify-between gap-2">
          <span>
            {!authenticated
              ? 'AUTHENTICATION REQUIRED: Sign in, verify MFA, and switch operating mode to PAPER_TRADING.'
              : `OPERATING MODE ${operatingMode}: Paper order submission is disabled while in ${operatingMode}.`}
          </span>
          {!authenticated ? (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="rounded border border-[var(--cyan-hyperiv)] bg-[var(--bg-base)] px-2.5 py-1 text-[11px] text-[var(--cyan-hyperiv)]"
            >
              Sign In
            </button>
          ) : !session?.mfaVerified ? (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="rounded border border-[var(--amber-warning)] bg-[var(--bg-base)] px-2.5 py-1 text-[11px] text-[var(--amber-warning)]"
            >
              Verify MFA in Session Modal
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void switchMode('PAPER_TRADING', { reason: 'Switched from Paper OMS ticket' })}
              className="rounded border border-[var(--amber-warning)] bg-[var(--bg-base)] px-2.5 py-1 text-[11px] text-[var(--amber-warning)]"
            >
              Switch to PAPER_TRADING
            </button>
          )}
        </div>
      ) : (
        <form
          onSubmit={handleSubmitOrder}
          aria-label="Paper Order Ticket Form"
          className="space-y-2.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3"
        >
          {/* Compact Paper Trading Disclosure */}
          <div
            role="note"
            className="rounded border border-[var(--amber-warning)]/50 bg-[var(--amber-muted)] px-2.5 py-1.5 text-[11px] text-[var(--amber-warning)] font-mono-num"
          >
            You are placing a simulated paper order. No live broker or exchange order will be sent.
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 items-end">
            <div>
              <span className="block text-[10px] text-[var(--text-muted)] uppercase mb-1">
                Side
              </span>
              <div className="grid grid-cols-2 gap-1" role="group" aria-label="Order Side">
                <button
                  type="button"
                  onClick={() => setSide('BUY')}
                  aria-pressed={side === 'BUY'}
                  className={`rounded border py-1 text-[11px] font-semibold ${
                    side === 'BUY'
                      ? 'border-[var(--green-profit)] bg-[var(--green-muted)] text-[var(--green-profit)]'
                      : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)]'
                  }`}
                >
                  BUY
                </button>
                <button
                  type="button"
                  onClick={() => setSide('SELL')}
                  aria-pressed={side === 'SELL'}
                  className={`rounded border py-1 text-[11px] font-semibold ${
                    side === 'SELL'
                      ? 'border-[var(--red-risk)] bg-[var(--red-muted)] text-[var(--red-risk)]'
                      : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)]'
                  }`}
                >
                  SELL
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="paper-order-type"
                className="block text-[10px] text-[var(--text-muted)] uppercase mb-1"
              >
                Order Type
              </label>
              <select
                id="paper-order-type"
                value={orderType}
                onChange={(e) => setOrderType(e.target.value as 'MARKET' | 'LIMIT' | 'STOP')}
                className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
              >
                <option value="MARKET">MARKET</option>
                <option value="LIMIT">LIMIT</option>
                <option value="STOP">STOP</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="paper-order-qty"
                className="block text-[10px] text-[var(--text-muted)] uppercase mb-1"
              >
                Qty
              </label>
              <input
                id="paper-order-qty"
                type="number"
                step="any"
                min={0.01}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
              />
            </div>

            {orderType === 'LIMIT' && (
              <div>
                <label
                  htmlFor="paper-limit-price"
                  className="block text-[10px] text-[var(--text-muted)] uppercase mb-1"
                >
                  Limit Price (USD)
                </label>
                <input
                  id="paper-limit-price"
                  type="number"
                  step="any"
                  min={0.0005}
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(Number(e.target.value))}
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
                />
              </div>
            )}

            {orderType === 'STOP' && (
              <div>
                <label
                  htmlFor="paper-stop-price"
                  className="block text-[10px] text-[var(--text-muted)] uppercase mb-1"
                >
                  Stop Price (USD)
                </label>
                <input
                  id="paper-stop-price"
                  type="number"
                  step="any"
                  min={0.01}
                  value={stopPrice}
                  onChange={(e) => setStopPrice(Number(e.target.value))}
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="paper-tif"
                className="block text-[10px] text-[var(--text-muted)] uppercase mb-1"
              >
                Time in Force
              </label>
              <select
                id="paper-tif"
                value={timeInForce}
                onChange={(e) => setTimeInForce(e.target.value as 'GTC' | 'IOC' | 'FOK')}
                className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
              >
                <option value="GTC">GTC</option>
                <option value="IOC">IOC</option>
                <option value="FOK">FOK</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="paper-strategy"
                className="block text-[10px] text-[var(--text-muted)] uppercase mb-1"
              >
                Strategy
              </label>
              <select
                id="paper-strategy"
                value={strategyId}
                onChange={(e) => setStrategyId(e.target.value)}
                className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
              >
                {strategies.length === 0 ? (
                  <option value="strat-manual-options">Manual Volatility Desk</option>
                ) : (
                  strategies.map((s) => (
                    <option key={s.strategyId} value={s.strategyId}>
                      {s.name} ({s.state})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label
                htmlFor="paper-tag"
                className="block text-[10px] text-[var(--text-muted)] uppercase mb-1"
              >
                Tag / Note
              </label>
              <input
                id="paper-tag"
                type="text"
                value={strategyTag}
                onChange={(e) => setStrategyTag(e.target.value)}
                placeholder="optional tag"
                className="w-full rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-1 font-mono-num"
              />
            </div>

            <div className="flex items-center h-7">
              <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={reduceOnly}
                  onChange={(e) => setReduceOnly(e.target.checked)}
                  className="accent-[var(--cyan-hyperiv)]"
                />
                <span>Reduce-Only</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
              Contract: <strong className="text-[var(--cyan-hyperiv)]">{selectedOption.instrumentName}</strong> · Bid{' '}
              {selectedOption.bidUsd ? formatUsd(selectedOption.bidUsd) : '--'} / Ask{' '}
              {selectedOption.askUsd ? formatUsd(selectedOption.askUsd) : '--'}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handlePreview()}
                disabled={previewing || submitting}
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-3 py-1.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)] disabled:opacity-50"
              >
                <Eye className="h-3.5 w-3.5 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
                <span>{previewing ? 'Previewing...' : 'Preview Order'}</span>
              </button>
              <button
                type="submit"
                disabled={submitting || isKilled}
                className="rounded border border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] px-3.5 py-1.5 font-semibold text-[var(--cyan-hyperiv)] hover:opacity-90 disabled:opacity-50"
              >
                {submitting
                  ? 'Submitting...'
                  : operatingMode === 'CONTROLLED_LIVE_TRADING'
                    ? 'Submit Live Request'
                    : 'Place Paper Order'}
              </button>
            </div>
          </div>

          {previewError && (
            <div className="rounded border border-[var(--red-risk)]/60 bg-[var(--red-muted)] px-3 py-1.5 text-[11px] font-mono-num text-[var(--red-risk)]">
              {previewError}
            </div>
          )}

          {preview && (
            <div
              aria-label="Paper Order Preview Summary"
              className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-2 text-[11px] font-mono-num"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)]">
                  Order Preview ({preview.marketQuote.dataSource})
                </span>
                <StatusBadge
                  label={preview.approved ? 'RISK PREVIEW PASS' : 'BLOCKED BY RISK'}
                  tone={preview.approved ? 'normal' : 'breach'}
                  compact
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">Est. Fill Price</div>
                  <div>
                    {preview.estimatedFillPriceUsd !== null
                      ? formatUsd(preview.estimatedFillPriceUsd)
                      : 'UNAVAILABLE'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">Est. Notional</div>
                  <div>{formatUsd(preview.estimatedNotionalUsd)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">Est. Fees / Slip</div>
                  <div>
                    {formatUsd(preview.estimatedFeesUsd)} / {formatUsd(preview.estimatedSlippageUsd)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">Margin Impact</div>
                  <div>{formatUsd(preview.requiredMarginUsd)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">Proj. Buying Power</div>
                  <div className="text-[var(--green-profit)]">
                    {formatUsd(preview.projectedBuyingPowerUsd)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">Proj. Pos / Δ</div>
                  <div>
                    {preview.projectedPosition.projectedQty} ({preview.projectedPosition.side}) · Δ{' '}
                    {preview.projectedGreeks.delta.toFixed(2)}
                  </div>
                </div>
              </div>

              {preview.warnings.map((w, i) => (
                <div
                  key={`${w.code}-${i}`}
                  className="rounded border border-[var(--amber-warning)]/50 bg-[var(--amber-muted)] px-2 py-1 text-[var(--amber-warning)]"
                >
                  [{w.code}] {w.message}
                </div>
              ))}

              {preview.errors.map((err, i) => (
                <div
                  key={`${err.code}-${i}`}
                  role="alert"
                  className="rounded border border-[var(--red-risk)]/60 bg-[var(--red-muted)] px-2 py-1 text-[var(--red-risk)]"
                >
                  [{err.code}] {err.message}
                </div>
              ))}
            </div>
          )}
        </form>
      )}

      {lastOrderResult?.error && (
        <div
          role="alert"
          className="rounded border border-[var(--red-risk)]/60 bg-[var(--red-muted)] px-3 py-1.5 text-[11px] font-mono-num text-[var(--red-risk)]"
        >
          {lastOrderResult.error}
        </div>
      )}

      {/* Order Status Filters & Orders Table */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Order Status Filter">
            {(
              [
                { id: 'ALL', label: `All (${orders.length})` },
                {
                  id: 'OPEN',
                  label: `Open (${orders.filter((o) => o.status === 'ACKNOWLEDGED' || o.status === 'PARTIALLY_FILLED').length})`,
                },
                { id: 'FILLED', label: 'Filled' },
                { id: 'PARTIALLY_FILLED', label: 'Partially Filled' },
                { id: 'CANCELLED', label: 'Cancelled' },
                { id: 'REJECTED', label: 'Rejected' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setOrderFilter(f.id)}
                className={`rounded border px-2 py-0.5 text-[10px] font-mono-num ${
                  orderFilter === f.id
                    ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)]'
                    : 'border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-muted)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3 text-center text-[11px] text-[var(--text-muted)]">
            No {orderFilter === 'ALL' ? '' : orderFilter.toLowerCase()} orders recorded.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-60 overflow-y-auto">
            <table className="w-full border-collapse text-left text-[11px] font-mono-num">
              <thead>
                <tr className="border-b border-[var(--border)] text-[10px] uppercase text-[var(--text-muted)]">
                  <th className="py-1 px-2">Order ID</th>
                  <th className="py-1 px-2">Instrument</th>
                  <th className="py-1 px-2">Side / Type</th>
                  <th className="py-1 px-2 text-right">Fill / Qty</th>
                  <th className="py-1 px-2 text-right">Limit / Stop</th>
                  <th className="py-1 px-2 text-right">Avg Fill</th>
                  <th className="py-1 px-2">Status</th>
                  <th className="py-1 px-2">Updated</th>
                  <th className="py-1 px-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.slice(0, 20).map((o) => (
                  <tr key={o.orderId} className="border-b border-[var(--border-subtle)]">
                    <td className="py-1 px-2 text-[var(--text-muted)]">
                      <div>{o.orderId}</div>
                      {o.clientOrderId && (
                        <div className="text-[9px] opacity-75">{o.clientOrderId}</div>
                      )}
                    </td>
                    <td className="py-1 px-2 text-[var(--cyan-hyperiv)]">
                      <div>{o.instrument}</div>
                      <StatusBadge
                        label={o.operatingMode === 'PAPER_TRADING' ? 'PAPER' : 'LIVE'}
                        tone={o.operatingMode === 'PAPER_TRADING' ? 'warning' : 'breach'}
                        compact
                      />
                    </td>
                    <td className="py-1 px-2">
                      <span
                        className={
                          o.side === 'BUY'
                            ? 'text-[var(--green-profit)]'
                            : 'text-[var(--red-risk)]'
                        }
                      >
                        {o.side}
                      </span>{' '}
                      {o.orderType} ({o.timeInForce})
                    </td>
                    <td className="py-1 px-2 text-right">
                      {o.filledQuantity}/{o.quantity}
                    </td>
                    <td className="py-1 px-2 text-right text-[var(--text-muted)]">
                      {o.limitPrice !== undefined
                        ? o.limitPrice
                        : o.stopPrice !== undefined
                          ? `STP ${o.stopPrice}`
                          : '--'}
                    </td>
                    <td className="py-1 px-2 text-right">
                      {o.averageFillPrice !== undefined ? formatUsd(o.averageFillPrice) : '--'}
                    </td>
                    <td className="py-1 px-2">
                      <StatusBadge
                        label={o.status}
                        tone={
                          o.status === 'FILLED'
                            ? 'normal'
                            : o.status === 'REJECTED' ||
                                o.status === 'RECONCILIATION_REQUIRED' ||
                                o.status === 'EXPIRED'
                              ? 'breach'
                              : o.status === 'CANCELLED'
                                ? 'muted'
                                : 'cyan'
                        }
                        compact
                      />
                      {o.rejectionReason && (
                        <div className="text-[9px] text-[var(--red-risk)] max-w-40 truncate" title={o.rejectionReason}>
                          {o.rejectionReason}
                        </div>
                      )}
                    </td>
                    <td className="py-1 px-2 text-[var(--text-muted)]">
                      {formatTimestampTime(o.updatedAt ?? o.createdAt)}
                    </td>
                    <td className="py-1 px-2 space-x-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setDetailOrder(o)}
                        className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)]"
                      >
                        Details
                      </button>
                      {o.status === 'PENDING_APPROVAL' && (
                        <button
                          type="button"
                          onClick={() => void approveOrder(o.orderId, true)}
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
                          onClick={() => void cancelOrder(o.orderId)}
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

      {/* Order Detail Timeline Drawer */}
      {activeDetailOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Order Lifecycle Detail"
          className="fixed inset-0 z-50 flex justify-end bg-black/60"
        >
          <div className="w-full max-w-md h-full bg-[var(--bg-panel)] border-l border-[var(--border)] flex flex-col text-xs">
            <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
                <span className="font-bold uppercase tracking-wider">
                  Order Timeline — {activeDetailOrder.orderId}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                aria-label="Close Order Details"
                className="rounded p-1 hover:bg-[var(--bg-base)]"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="p-4 space-y-3 overflow-y-auto font-mono-num">
              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1 text-[11px]">
                <div>Client Order ID: {activeDetailOrder.clientOrderId ?? activeDetailOrder.idempotencyKey}</div>
                <div>Instrument: <strong className="text-[var(--cyan-hyperiv)]">{activeDetailOrder.instrument}</strong></div>
                <div>
                  Side / Type: {activeDetailOrder.side} {activeDetailOrder.quantity} ({activeDetailOrder.orderType} / {activeDetailOrder.timeInForce})
                </div>
                <div>Avg Fill: {activeDetailOrder.averageFillPrice ? formatUsd(activeDetailOrder.averageFillPrice) : '--'}</div>
                <div>Fees / Slippage: {formatUsd(activeDetailOrder.estimatedFees ?? 0)} / {formatUsd(activeDetailOrder.realizedSlippage ?? 0)}</div>
                <div>Correlation ID: {activeDetailOrder.correlationId}</div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[10px] uppercase text-[var(--text-muted)] font-semibold">
                  Execution Event Timeline
                </div>
                {(activeDetailOrder.events ?? []).length === 0 ? (
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Created {formatTimestampTime(activeDetailOrder.createdAt)} · Status {activeDetailOrder.status}
                  </div>
                ) : (
                  (activeDetailOrder.events ?? []).map((ev) => (
                    <div
                      key={ev.eventId}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2 space-y-0.5 text-[11px]"
                    >
                      <div className="flex items-center justify-between">
                        <strong className="text-[var(--cyan-hyperiv)]">{ev.eventType}</strong>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {formatTimestampTime(ev.timestamp)}
                        </span>
                      </div>
                      <div className="text-[var(--text-primary)]">{ev.message}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
