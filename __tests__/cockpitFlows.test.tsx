import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCockpitStore } from '@/state/useCockpitStore';
import { KillSwitchDialog } from '@/components/shell/KillSwitchDialog';
import { ActionChecklistModal } from '@/components/shell/Overlays';
import { DashboardView } from '@/components/telemetry/DashboardView';
import { RiskView } from '@/components/risk/RiskView';
import { PricingView } from '@/components/pricing/PricingView';
import { OphrView } from '@/components/agents/OphrView';
import { DiagnosticsView } from '@/components/diagnostics/DiagnosticsView';
import { HyperIvStudioView } from '@/components/surfaces/HyperIvStudioView';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
  usePathname: () => '/',
}));

describe('HyperIV Trading Cockpit UI flows', () => {
  beforeEach(() => {
    useCockpitStore.setState({
      selectedSymbol: 'BTC-30DEC26-100K',
      isHalted: false,
      killSwitchDialogOpen: false,
      dataViewState: 'ready',
      actionModal: {
        open: false,
        actionType: 'SIMULATE_HEDGE',
        symbol: 'BTC-30DEC26-100K',
      },
    });
  });

  it('renders Dashboard with BTC-30DEC26-100K and propagates selection', () => {
    render(<DashboardView />);
    expect(
      screen.getByText(/Trading Cockpit — Multi-Asset Volatility Arbitrage Overview/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText('BTC-30DEC26-100K').length).toBeGreaterThan(0);

    const ethCell = screen.getByText('ETH-30DEC26-3600');
    fireEvent.click(ethCell);
    expect(useCockpitStore.getState().selectedSymbol).toBe('ETH-30DEC26-3600');
  });

  it('requires deliberate confirmation for Kill Switch and writes simulated audit event', () => {
    useCockpitStore.setState({ killSwitchDialogOpen: true });
    render(<KillSwitchDialog />);

    const submitBtn = screen.getByRole('button', { name: /ENGAGE HALTED STATE/i });
    expect(submitBtn).toBeDisabled();

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);
    const input = screen.getByPlaceholderText('HALT');
    fireEvent.change(input, { target: { value: 'HALT' } });

    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);

    const state = useCockpitStore.getState();
    expect(state.isHalted).toBe(true);
    expect(state.risk.thresholdState).toBe('halted');
    expect(state.auditEvents[0]?.category).toBe('KILL_SWITCH');
  });

  it('verifies 6-item validation checklist before confirming simulated hedge', () => {
    useCockpitStore.setState({
      actionModal: {
        open: true,
        actionType: 'SIMULATE_HEDGE',
        symbol: 'BTC-30DEC26-100K',
      },
    });
    render(<ActionChecklistModal />);

    expect(screen.getByText(/Pre-Action Validation Checklist/i)).toBeInTheDocument();
    expect(screen.getByText('Feed connected')).toBeInTheDocument();
    expect(screen.getByText('Surface fresh')).toBeInTheDocument();
    expect(screen.getByText('Action simulation-only')).toBeInTheDocument();

    const confirmBtn = screen.getByRole('button', {
      name: /Confirm Simulation & Write Audit/i,
    });
    fireEvent.click(confirmBtn);

    const state = useCockpitStore.getState();
    expect(state.actionModal.open).toBe(false);
    expect(state.auditEvents[0]?.category).toBe('SIM_HEDGE');
    expect(state.auditEvents[0]?.simulationOnly).toBe(true);
  });

  it('renders Pricing and Risk modules with required formulas and labels', () => {
    const { unmount } = render(<PricingView />);
    expect(screen.getByText('Black-Scholes (BSM)')).toBeInTheDocument();
    expect(screen.getByText('Universal LSTM')).toBeInTheDocument();
    expect(screen.getByText('PINN')).toBeInTheDocument();
    expect(screen.getByText('HyperIV')).toBeInTheDocument();
    unmount();

    render(<RiskView />);
    expect(
      screen.getByText(/ML = min\(L\(X, sigma\)\) across all scenarios/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Maintenance Margin = \|ML\| \+ Contingency/i)).toBeInTheDocument();
  });

  it('renders HyperIV, OPHR, and Diagnostics views with required contexts', () => {
    const { unmount: u1 } = render(<HyperIvStudioView />);
    expect(screen.getByText('9-Reference Set Embedding Network')).toBeInTheDocument();
    expect(screen.getAllByText('9/9 REFERENCES').length).toBeGreaterThan(0);
    u1();

    const { unmount: u2 } = render(<OphrView />);
    expect(screen.getByText(/Learning Context: n=12 n-step TD learning/i)).toBeInTheDocument();
    expect(screen.getByText(/Learning Context: 1-step TD learning/i)).toBeInTheDocument();
    expect(screen.getByText(/Reconciled PnL Attribution Waterfall/i)).toBeInTheDocument();
    u2();

    render(<DiagnosticsView />);
    expect(screen.getByText(/Six-Stage Signal & Simulated Execution Pipeline/i)).toBeInTheDocument();
    expect(screen.getByText(/Product Roadmap State Controls/i)).toBeInTheDocument();
  });
});
