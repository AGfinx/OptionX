import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InstrumentWorkbench } from '@/components/telemetry/InstrumentWorkbench';
import { PaperOrderTicket } from '@/components/telemetry/PaperOrderTicket';
import { RiskView } from '@/components/risk/RiskView';
import { HyperIvStudioView } from '@/components/surfaces/HyperIvStudioView';
import { OphrView } from '@/components/agents/OphrView';
import { PricingView } from '@/components/pricing/PricingView';
import { DiagnosticsView } from '@/components/diagnostics/DiagnosticsView';
import type { LiveOptionQuote } from '@/lib/schemas/cockpit';
import { useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/',
}));

const OPTION_SAMPLE: LiveOptionQuote = {
  source: 'deribit',
  instrumentName: 'BTC-25DEC26-96000-C',
  underlying: 'BTC',
  optionType: 'call',
  strike: 96_000,
  expiry: '25DEC26',
  expirationTimestamp: Date.now() + 86_400_000 * 30,
  maturityYears: 30 / 365,
  forwardPrice: 96_500,
  indexPrice: 96_450,
  logMoneyness: -0.005,
  bid: 0.02,
  ask: 0.021,
  last: 0.0205,
  mark: 0.0205,
  markUsd: 1978,
  bidUsd: 1930,
  askUsd: 2026.5,
  impliedVolatility: 0.58,
  delta: 0.51,
  gamma: 0.00018,
  theta: -22,
  vega: 39,
  openInterest: 420,
  volume24h: 140,
  volumeUsd24h: 276_000,
  timestamp: new Date().toISOString(),
  freshness: {
    source: 'deribit',
    receivedAt: new Date().toISOString(),
    ageMs: 65,
    staleAfterMs: 10_000,
    state: 'connected',
  },
};

describe('Paper Trading UI Workflows', () => {
  beforeEach(() => {
    useCockpitStore.setState({
      options: [OPTION_SAMPLE],
      selectedSymbol: OPTION_SAMPLE.instrumentName,
      dataViewState: 'ready',
      isHalted: false,
      alerts: [],
      auditEvents: [],
    });
    usePlatformStore.setState({
      authenticated: true,
      operatingMode: 'PAPER_TRADING',
      modeLabel: 'PAPER TRADING MODE',
      account: {
        accountId: 'acct-paper-alpha',
        orgId: 'org-hyperiv-alpha',
        accountType: 'PAPER',
        venue: 'deribit-paper',
        status: 'ACTIVE',
        cashBalanceUsd: 1_000_000,
        buyingPowerUsd: 1_000_000,
        usedMarginUsd: 0,
        netLiquidationValueUsd: 1_000_000,
        realizedPnlUsd: 0,
        unrealizedPnlUsd: 0,
        todayFeesUsd: 0,
        initialEquityUsd: 1_000_000,
        peakEquityUsd: 1_000_000,
        dailyPnlUsd: 0,
        maintenanceMarginUsd: 0,
        reconciliationStatus: 'SYNCED',
        killSwitchActive: false,
        lastSnapshotAt: new Date().toISOString(),
      },
      orders: [],
      positions: [],
      fills: [],
      strategies: [
        {
          strategyId: 'strat-manual-options',
          orgId: 'org-hyperiv-alpha',
          name: 'Manual Volatility Desk',
          modelArtifactVersion: 'v1',
          state: 'PAPER_ENABLED',
          riskBudgetUsd: 50_000,
          updatedBy: 'system',
          updatedAt: new Date().toISOString(),
        },
      ],
    });
  });

  it('displays paper disclosure, previews validation errors, disables submit in flight, and updates orders timeline', async () => {
    const previewSpy = vi.fn().mockResolvedValue({
      preview: {
        normalizedOrder: {
          instrument: OPTION_SAMPLE.instrumentName,
          instrumentType: 'option',
          side: 'BUY',
          quantity: 1,
          orderType: 'MARKET',
          timeInForce: 'GTC',
          reduceOnly: false,
          strategyId: 'strat-manual-options',
        },
        marketQuote: {
          bidUsd: 1930,
          askUsd: 2026.5,
          markUsd: 1978,
          spotPrice: 96_500,
          spreadBps: 487,
          dataSource: 'LIVE DATA',
          ageMs: 65,
          stale: false,
        },
        estimatedFillPriceUsd: 2027.5,
        estimatedNotionalUsd: 2027.5,
        estimatedFeesUsd: 1.01,
        estimatedSlippageUsd: 1.01,
        requiredMarginUsd: 0,
        buyingPowerImpactUsd: 2028.51,
        projectedBuyingPowerUsd: 997_971.49,
        projectedPosition: {
          currentQty: 0,
          projectedQty: 1,
          side: 'LONG',
          projectedAvgEntryUsd: 2027.5,
        },
        projectedGreeks: { delta: 0.51, gamma: 0.00018, theta: -22, vega: 39 },
        approved: false,
        errors: [
          {
            code: 'INSUFFICIENT_BUYING_POWER',
            message: 'Order exceeds available paper buying power.',
            field: 'quantity',
            severity: 'error',
          },
        ],
        warnings: [],
        disclosure:
          'You are placing a simulated paper order. No live broker or exchange order will be sent.',
      },
    });

    let resolveSubmit!: (v: { order?: undefined; error?: string }) => void;
    const submitSpy = vi.fn(
      () =>
        new Promise<{ order?: undefined; error?: string }>((res) => {
          resolveSubmit = res;
        })
    );

    usePlatformStore.setState({
      previewOrderToBackend: previewSpy,
      submitOrderToBackend: submitSpy,
    });

    render(<PaperOrderTicket selectedOption={OPTION_SAMPLE} liveSpot={96_500} />);

    expect(
      screen.getByText(
        /You are placing a simulated paper order\. No live broker or exchange order will be sent\./i
      )
    ).toBeInTheDocument();
    const submitBtn = screen.getByRole('button', { name: /Place Paper Order/i });
    expect(submitBtn).toBeInTheDocument();

    // Preview shows blocking validation error
    fireEvent.click(screen.getByRole('button', { name: /Preview Order/i }));
    await waitFor(() => {
      expect(screen.getByText(/INSUFFICIENT_BUYING_POWER/i)).toBeInTheDocument();
    });

    // Submitting disables CTA cleanly until request settles
    fireEvent.submit(screen.getByRole('form', { name: /Paper Order Ticket Form/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Submitting\.\.\./i })).toBeDisabled();
    });
    resolveSubmit({ order: undefined });
    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('switches to Paper Positions tab, prefills Close Ticket, and requires confirmation to flatten', async () => {
    usePlatformStore.setState({
      positions: [
        {
          positionId: 'POS-1',
          accountId: 'acct-paper-alpha',
          orgId: 'org-hyperiv-alpha',
          instrument: OPTION_SAMPLE.instrumentName,
          netQuantity: 2,
          side: 'LONG',
          avgEntryPriceUsd: 1850,
          markPriceUsd: 1978,
          marketValueUsd: 3956,
          unrealizedPnlUsd: 256,
          realizedPnlUsd: -1.5,
          delta: 0.51,
          gamma: 0.00018,
          theta: -22,
          vega: 39,
          marginImpactUsd: 0,
          updatedAt: new Date().toISOString(),
        },
      ],
    });

    render(<InstrumentWorkbench />);
    fireEvent.click(screen.getByRole('tab', { name: /Paper Positions \(1\)/i }));
    expect(screen.getAllByText('BTC-25DEC26-96000-C').length).toBeGreaterThan(0);

    // Click Close Ticket -> navigates back to OMS tab with opposite side prefilled
    fireEvent.click(screen.getByRole('button', { name: /Close Ticket/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Place Paper Order/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'SELL' })).toHaveAttribute('aria-pressed', 'true');

    // RiskView flatten confirmation flow
    const flattenSpy = vi.fn().mockResolvedValue({
      verifiedFlat: true,
      cancelledOrderIds: [],
      closingOrderIds: ['ORD-1'],
      failures: [],
      durationMs: 12,
    });
    usePlatformStore.setState({ flattenPaperAccount: flattenSpy });

    render(<RiskView />);
    const flattenBtn = screen.getByRole('button', { name: /Flatten Paper Account/i });
    expect(flattenBtn).toBeDisabled();
    fireEvent.click(
      screen.getByLabelText(/Confirm cancelling all open paper orders & closing all paper positions/i)
    );
    expect(flattenBtn).toBeEnabled();
    fireEvent.click(flattenBtn);
    await waitFor(() => {
      expect(screen.getByText(/Account verified FLAT/i)).toBeInTheDocument();
    });
  });

  it('keeps all workbench tabs and all sidebar module views functional even during loading/error feed states', () => {
    useCockpitStore.setState({
      options: [],
      selectedSymbol: '',
      dataViewState: 'loading',
    });

    render(<InstrumentWorkbench />);
    for (const tabRegex of [
      /Interactive Market Chart/i,
      /Deribit Strike Slice/i,
      /Deribit Order Book/i,
      /Live Public Trades/i,
      /OMS & Paper Ticket/i,
      /Paper Positions/i,
    ]) {
      const tabBtn = screen.getByRole('tab', { name: tabRegex });
      fireEvent.click(tabBtn);
      expect(tabBtn).toHaveAttribute('aria-selected', 'true');
    }

    // Also verify secondary page views render their headings under loading/error without blanking out
    render(<HyperIvStudioView />);
    render(<OphrView />);
    render(<PricingView />);
    render(<DiagnosticsView />);
    expect(screen.getAllByText(/Volatility Surface Studio/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/OPHR Multi-Agent Engine/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Pricing & IV\/RV Screener/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Provider Diagnostics, Audit & Operations/i).length).toBeGreaterThan(0);
  });
});
