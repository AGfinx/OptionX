import type { AccountRecord, OrderRecord, PositionRecord } from '@/server/types/domain';

export type FillAccountingDelta = {
  cashDeltaUsd: number;
  realizedPnlDeltaUsd: number;
  nextNetQty: number;
  nextAvgEntryUsd: number;
  closedQty: number;
};

/**
 * Pure deterministic single-fill accounting rule shared by live fills and paper event replay.
 * Uses option premium settlement + weighted-average entry pricing + taker/maker fees.
 */
export function computeSingleFillAccounting(params: {
  prevQty: number;
  prevAvgEntryUsd: number;
  side: 'BUY' | 'SELL';
  fillQty: number;
  fillPriceUsd: number;
  feeUsd: number;
}): FillAccountingDelta {
  const signedQty = params.side === 'BUY' ? params.fillQty : -params.fillQty;
  const tradeNotional = params.fillQty * params.fillPriceUsd;
  const cashDeltaUsd =
    params.side === 'BUY' ? -tradeNotional - params.feeUsd : tradeNotional - params.feeUsd;

  const prevQty = params.prevQty;
  const prevAvg = params.prevAvgEntryUsd;
  const nextNetQty = Number((prevQty + signedQty).toFixed(6));

  let closedQty = 0;
  let tradingRealizedPnl = 0;
  let nextAvgEntryUsd = params.fillPriceUsd;

  const sameDirection =
    Math.abs(prevQty) < 1e-8 || Math.sign(prevQty) === Math.sign(signedQty);

  if (sameDirection) {
    const totalAbs = Math.abs(prevQty) + params.fillQty;
    nextAvgEntryUsd =
      totalAbs > 1e-8
        ? (Math.abs(prevQty) * prevAvg + params.fillQty * params.fillPriceUsd) / totalAbs
        : 0;
  } else {
    closedQty = Math.min(Math.abs(prevQty), params.fillQty);
    tradingRealizedPnl =
      prevQty > 0
        ? (params.fillPriceUsd - prevAvg) * closedQty
        : (prevAvg - params.fillPriceUsd) * closedQty;

    if (Math.abs(nextNetQty) < 1e-8) {
      nextAvgEntryUsd = 0;
    } else if (Math.sign(nextNetQty) !== Math.sign(prevQty)) {
      nextAvgEntryUsd = params.fillPriceUsd;
    } else {
      nextAvgEntryUsd = prevAvg;
    }
  }

  const realizedPnlDeltaUsd = Number((tradingRealizedPnl - params.feeUsd).toFixed(2));

  return {
    cashDeltaUsd: Number(cashDeltaUsd.toFixed(2)),
    realizedPnlDeltaUsd,
    nextNetQty: Math.abs(nextNetQty) < 1e-8 ? 0 : nextNetQty,
    nextAvgEntryUsd: Number(nextAvgEntryUsd.toFixed(4)),
    closedQty,
  };
}

/**
 * Margin formula per open position:
 * - Short positions lock initial/maintenance margin proportional to mark price with a $250/contract floor.
 * - Long option positions are fully collateralized by paid premium (0 additional short margin).
 */
export function computePositionMarginImpact(
  netQuantity: number,
  markPriceUsd: number
): { initialMarginUsd: number; maintenanceMarginUsd: number } {
  if (netQuantity >= 0) {
    return { initialMarginUsd: 0, maintenanceMarginUsd: 0 };
  }
  const absQty = Math.abs(netQuantity);
  const perContractInitial = Math.max(markPriceUsd * 1.4, 350);
  const perContractMaint = Math.max(markPriceUsd * 0.35, 220);
  return {
    initialMarginUsd: Number((absQty * perContractInitial).toFixed(2)),
    maintenanceMarginUsd: Number((absQty * perContractMaint).toFixed(2)),
  };
}

/** Recomputes aggregate unrealized PnL, market value, margin, buying power, and NLV from active positions & open orders. */
export function recomputeAccountMetrics(params: {
  account: AccountRecord;
  positions: PositionRecord[];
  openOrders?: OrderRecord[];
}): void {
  const { account, positions, openOrders = [] } = params;

  let totalMarketValue = 0;
  let totalUnrealized = 0;
  let totalRealized = 0;
  let totalShortInitialMargin = 0;
  let totalShortMaintMargin = 0;

  for (const pos of positions) {
    const qty = pos.netQuantity;
    const mv = qty * pos.markPriceUsd;
    const unrl = (pos.markPriceUsd - pos.avgEntryPriceUsd) * qty;
    pos.side = Math.abs(qty) < 1e-8 ? 'FLAT' : qty > 0 ? 'LONG' : 'SHORT';
    pos.marketValueUsd = Number(mv.toFixed(2));
    pos.unrealizedPnlUsd = Number(unrl.toFixed(2));
    pos.dailyPnlUsd = Number((pos.realizedPnlUsd + pos.unrealizedPnlUsd).toFixed(2));

    const margin = computePositionMarginImpact(qty, pos.markPriceUsd);
    pos.marginImpactUsd = margin.initialMarginUsd;

    totalMarketValue += mv;
    totalUnrealized += unrl;
    totalRealized += pos.realizedPnlUsd;
    totalShortInitialMargin += margin.initialMarginUsd;
    totalShortMaintMargin += margin.maintenanceMarginUsd;
  }

  let openOrderReserve = 0;
  for (const ord of openOrders) {
    const rem = ord.remainingQuantity ?? Math.max(0, ord.quantity - ord.filledQuantity);
    if (rem <= 0) continue;
    const estPrice =
      ord.limitPrice !== undefined
        ? ord.limitPrice < 5
          ? ord.limitPrice * 90_000
          : ord.limitPrice
        : ord.stopPrice ?? 1_500;
    openOrderReserve += rem * (ord.side === 'BUY' ? estPrice : Math.max(estPrice * 0.4, 350));
  }

  const usedMarginUsd = Number((totalShortInitialMargin + openOrderReserve).toFixed(2));
  const maintenanceMarginUsd = Number(totalShortMaintMargin.toFixed(2));
  const nlv = Number((account.cashBalanceUsd + totalMarketValue).toFixed(2));

  account.startingCashUsd = account.startingCashUsd ?? account.initialEquityUsd;
  account.availableCashUsd = account.cashBalanceUsd;
  account.usedMarginUsd = usedMarginUsd;
  account.maintenanceMarginUsd = maintenanceMarginUsd;
  account.buyingPowerUsd = Number(Math.max(0, account.cashBalanceUsd - usedMarginUsd).toFixed(2));
  account.realizedPnlUsd = Number(totalRealized.toFixed(2));
  account.unrealizedPnlUsd = Number(totalUnrealized.toFixed(2));
  account.netLiquidationValueUsd = nlv;
  account.dailyPnlUsd = Number((nlv - account.initialEquityUsd).toFixed(2));
  account.peakEquityUsd = Number(Math.max(account.peakEquityUsd, nlv).toFixed(2));
  account.lastSnapshotAt = new Date().toISOString();
}
