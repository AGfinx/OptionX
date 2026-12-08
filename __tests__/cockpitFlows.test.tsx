import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCockpitStore } from '@/state/useCockpitStore';
import { KillSwitchDialog } from '@/components/shell/KillSwitchDialog';
import { SidebarNav } from '@/components/shell/SidebarNav';
import { TelemetryHeader } from '@/components/shell/TelemetryHeader';
import { DashboardView } from '@/components/telemetry/DashboardView';
import { HyperIvStudioView } from '@/components/surfaces/HyperIvStudioView';
import { OphrView } from '@/components/agents/OphrView';
import { PricingView } from '@/components/pricing/PricingView';
import { RiskView } from '@/components/risk/RiskView';
import { DiagnosticsView } from '@/components/diagnostics/DiagnosticsView';
import type { LiveOptionQuote } from '@/lib/schemas/cockpit';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/',
}));

const SAMPLE_OPTION: LiveOptionQuote = {
  source: 'deribit',
  instrumentName: 'BTC-25DEC26-53000-C',
  underlying: 'BTC',
  optionType: 'call',
  strike: 53000,
  expiry: '25DEC26',
  expirationTimestamp: Date.now() + 22 * 24 * 3600 * 1000,
  maturityYears: 22 / 365,
  forwardPrice: 53100,
  logMoneyness: -0.0019,
  bid: 0.048,
  ask: 0.05,
  mark: 0.049,
  markUsd: 2601.9,
  impliedVolatility: 0.625,
  delta: 0.52,
  gamma: 0.000048,
  theta: -55.4,
  vega: 51.2,
  openInterest: 420,
  volume24h: 32,
  volumeUsd24h: 83000,
  bidAskSpreadBps: 40.8,
  timestamp: new Date().toISOString(),
  freshness: {
    source: 'deribit',
    receivedAt: new Date().toISOString(),
    ageMs: 40,
    staleAfterMs: 10000,
    state: 'connected',
  },
};

describe('HyperIV Real Public Data UI Flows', () => {
  beforeEach(() => {
    useCockpitStore.setState({
      options: [],
      selectedSymbol: '',
      isHalted: false,
      killSwitchDialogOpen: false,
      dataViewState: 'ready',
      hypotheticalContracts: [],
      alerts: [],
      auditEvents: [],
    });
    useCockpitStore.getState().ingestInitialOptions([SAMPLE_OPTION]);
    useCockpitStore.getState().ingestUnderlyingQuote(
      {
        source: 'binance',
        symbol: 'BTCUSDT',
        underlying: 'BTC',
        price: 53050,
        timestamp: new Date().toISOString(),
        freshness: {
          source: 'binance',
          receivedAt: new Date().toISOString(),
          ageMs: 10,
          staleAfterMs: 8000,
          state: 'connected',
        },
      },
      12
    );
  });

  it('displays live Deribit contract and honest PORTFOLIO ACCOUNT DATA NOT CONNECTED on Dashboard', () => {
    render(<DashboardView />);
    expect(screen.getAllByText('BTC-25DEC26-53000-C').length).toBeGreaterThan(0);
    expect(screen.getAllByText('PORTFOLIO ACCOUNT DATA NOT CONNECTED').length).toBeGreaterThan(0);
  });

  it('marks surface as OBSERVED / INTERPOLATED MARKET IV and neural 9-ref as UNAVAILABLE', () => {
    render(<HyperIvStudioView />);
    expect(screen.getAllByText(/OBSERVED \/ INTERPOLATED MARKET IV/i).length).toBeGreaterThan(0);
    expect(screen.getByText('9-REF CALIBRATION UNAVAILABLE')).toBeInTheDocument();
  });

  it('marks OPHR agents and PnL waterfall as UNAVAILABLE without fake values', () => {
    render(<OphrView />);
    expect(screen.getAllByText(/UNAVAILABLE — PUBLIC DATA SOURCE DOES NOT PROVIDE THIS VALUE/i).length).toBeGreaterThan(0);
  });

  it('computes real BSM and marks LSTM/PINN/HyperIV as NOT CONNECTED in Pricing', () => {
    render(<PricingView />);
    expect(screen.getByText('Black-Scholes (BSM)')).toBeInTheDocument();
    expect(screen.getAllByText('NOT CONNECTED').length).toBeGreaterThanOrEqual(3);
  });

  it('supports hypothetical BSM stress matrix and shows NOT ACCOUNT MARGIN', () => {
    render(<RiskView />);
    expect(screen.getAllByText('PORTFOLIO ACCOUNT DATA NOT CONNECTED').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/HYPOTHETICAL POSITION STRESS — NOT ACCOUNT MARGIN/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Add Hypothetical Leg/i }));
    expect(useCockpitStore.getState().hypotheticalContracts).toHaveLength(1);
  });

  it('tracks provider reconnect, stale aging, validation errors, and stream freeze', () => {
    const store = useCockpitStore.getState();
    store.recordProviderReconnect('deribit');
    store.recordProviderValidationError('binance', 'Test invalid payload');
    store.updateProviderStatus('deribit', 'reconnecting', 'Socket closed');

    expect(useCockpitStore.getState().providerHealth.deribit.reconnectCount).toBe(1);
    expect(useCockpitStore.getState().providerHealth.binance.validationErrorCount).toBe(1);

    // Simulate stale age > 10s
    const oldTs = new Date(Date.now() - 15_000).toISOString();
    useCockpitStore.setState((s) => ({
      providerHealth: {
        ...s.providerHealth,
        deribit: { ...s.providerHealth.deribit, state: 'connected', lastReceivedAt: oldTs },
      },
    }));
    useCockpitStore.getState().tickFreshnessAges();
    expect(useCockpitStore.getState().providerHealth.deribit.state).toBe('stale');

    render(<DiagnosticsView />);
    expect(screen.getByText(/Live Public Provider Health & Freshness Telemetry/i)).toBeInTheDocument();

    // Test local stream freeze dialog
    useCockpitStore.setState({ killSwitchDialogOpen: true });
    render(<KillSwitchDialog />);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(screen.getByPlaceholderText('HALT'), { target: { value: 'HALT' } });
    fireEvent.click(screen.getByRole('button', { name: /ENGAGE HALTED STATE/i }));
    expect(useCockpitStore.getState().isHalted).toBe(true);
  });

  it('renders /optionx-logo-mark.png with accessible alt text and wordmarks in header and sidebar', () => {
    render(
      <>
        <TelemetryHeader />
        <SidebarNav />
      </>
    );

    const logos = screen.getAllByAltText('OptionX logo');
    expect(logos).toHaveLength(2);
    for (const logo of logos) {
      expect(logo.getAttribute('src')).toBe('/optionx-logo-mark.png');
    }

    expect(screen.getByRole('link', { name: 'OptionX Dashboard' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'OptionX Navigation Home' })).toBeInTheDocument();
    expect(screen.getByText('OptionX')).toBeInTheDocument();
    expect(screen.getByText('OPTIONX')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Dashboard 1$/i })).toBeInTheDocument();
  });
});
