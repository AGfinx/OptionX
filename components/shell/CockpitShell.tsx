'use client';

import React, { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { startPublicDataConnections } from '@/lib/providers/liveDataManager';
import { useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';
import type { ChartInterval } from '@/lib/schemas/cockpit';
import type { OperatingMode, OrderRecord, PlatformFeatureFlags } from '@/server/types/domain';
import { TelemetryHeader } from '@/components/shell/TelemetryHeader';
import { SidebarNav, NAV_ITEMS } from '@/components/shell/SidebarNav';
import { BottomAlertRail } from '@/components/shell/BottomAlertRail';
import { KillSwitchDialog } from '@/components/shell/KillSwitchDialog';
import { AuthSessionModal } from '@/components/shell/AuthSessionModal';
import {
  AlertDrawer,
  ResearchMetricsDrawer,
  ShortcutHelpModal,
} from '@/components/shell/Overlays';
import { ErrorBoundary } from '@/components/primitives/ErrorBoundary';

export function CockpitShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const managerRef = useRef<ReturnType<typeof startPublicDataConnections> | null>(null);
  const prevSymbolRef = useRef<string>('');
  const prevRangeRef = useRef<ChartInterval>('1h');

  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const chartRange = useCockpitStore((s) => s.layout.chartRange);
  const hydrateLayoutFromStorage = useCockpitStore((s) => s.hydrateLayoutFromStorage);
  const requestSearchFocus = useCockpitStore((s) => s.requestSearchFocus);
  const resetSurfaceView = useCockpitStore((s) => s.resetSurfaceView);
  const setAlertDrawerOpen = useCockpitStore((s) => s.setAlertDrawerOpen);
  const setShortcutHelpOpen = useCockpitStore((s) => s.setShortcutHelpOpen);
  const setKillSwitchDialogOpen = useCockpitStore((s) => s.setKillSwitchDialogOpen);
  const setResearchMetricsOpen = useCockpitStore((s) => s.setResearchMetricsOpen);

  const authenticated = usePlatformStore((s) => s.authenticated);
  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const refreshSessionAndMode = usePlatformStore((s) => s.refreshSessionAndMode);
  const refreshWorkspaceBackend = usePlatformStore((s) => s.refreshWorkspaceBackend);
  const applyModeSnapshot = usePlatformStore((s) => s.applyModeSnapshot);
  const upsertOrderFromSse = usePlatformStore((s) => s.upsertOrderFromSse);
  const setAuthModalOpen = usePlatformStore((s) => s.setAuthModalOpen);

  useEffect(() => {
    hydrateLayoutFromStorage();
    void refreshSessionAndMode();
  }, [hydrateLayoutFromStorage, refreshSessionAndMode]);

  // Connect to backend SSE gateway (/api/stream) for real-time mode, order, and risk events
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/stream');

    es.addEventListener('mode_change', (ev) => {
      try {
        const snap = JSON.parse((ev as MessageEvent).data) as {
          operatingMode: OperatingMode;
          modeLabel: string;
          featureFlags: PlatformFeatureFlags;
          haltReason: string | null;
        };
        applyModeSnapshot(snap);
      } catch {
        // Ignore malformed SSE frame
      }
    });

    es.addEventListener('order_update', (ev) => {
      try {
        const order = JSON.parse((ev as MessageEvent).data) as OrderRecord;
        upsertOrderFromSse(order);
      } catch {
        // Ignore
      }
    });

    const refreshOnEvent = () => {
      void refreshWorkspaceBackend();
    };
    es.addEventListener('reconciliation_update', refreshOnEvent);
    es.addEventListener('circuit_breaker', refreshOnEvent);
    es.addEventListener('strategy_update', refreshOnEvent);
    es.addEventListener('portfolio_reset', refreshOnEvent);

    return () => {
      es.close();
    };
  }, [applyModeSnapshot, refreshWorkspaceBackend, upsertOrderFromSse]);

  // Periodic paper order/account sync & open limit/stop evaluation while in PAPER_TRADING
  useEffect(() => {
    if (!authenticated || operatingMode !== 'PAPER_TRADING') return;
    const timer = setInterval(() => {
      void refreshWorkspaceBackend({ evaluateOpen: true });
    }, 5_000);
    return () => clearInterval(timer);
  }, [authenticated, operatingMode, refreshWorkspaceBackend]);

  // Start real public market-data connections (Deribit WS/REST, Binance WS/REST, CoinGecko REST)
  useEffect(() => {
    const manager = startPublicDataConnections();
    managerRef.current = manager;
    return () => {
      manager.stop();
      managerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!selectedSymbol) return;
    if (prevSymbolRef.current !== selectedSymbol) {
      managerRef.current?.updateSelectedInstrument(
        prevSymbolRef.current || null,
        selectedSymbol
      );
      prevSymbolRef.current = selectedSymbol;
    }
  }, [selectedSymbol]);

  useEffect(() => {
    if (prevRangeRef.current !== chartRange) {
      managerRef.current?.refreshKlines(chartRange);
      prevRangeRef.current = chartRange;
    }
  }, [chartRange]);

  // Global keyboard shortcuts (/, 1-6, R, A, Esc, ?)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditable =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        setKillSwitchDialogOpen(false);
        setAlertDrawerOpen(false);
        setShortcutHelpOpen(false);
        setResearchMetricsOpen(false);
        setAuthModalOpen(false);
        return;
      }

      if (isEditable || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        requestSearchFocus();
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setShortcutHelpOpen(true);
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        resetSurfaceView();
        return;
      }
      if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setAlertDrawerOpen(true);
        return;
      }

      const numIdx = Number(e.key);
      if (numIdx >= 1 && numIdx <= 6) {
        const nav = NAV_ITEMS[numIdx - 1];
        if (nav) {
          e.preventDefault();
          router.push(nav.href);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    requestSearchFocus,
    resetSurfaceView,
    router,
    setAlertDrawerOpen,
    setAuthModalOpen,
    setKillSwitchDialogOpen,
    setResearchMetricsOpen,
    setShortcutHelpOpen,
  ]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-base)] text-[var(--text-primary)]">
      <a
        href="#cockpit-main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-[var(--cyan-hyperiv)] focus:text-black focus:px-3 focus:py-1.5 focus:text-xs focus:font-semibold"
      >
        Skip to cockpit workspace
      </a>

      <TelemetryHeader />

      <div className="flex flex-1 min-h-0">
        <SidebarNav />
        <main id="cockpit-main" className="flex-1 min-w-0 overflow-y-auto p-3">
          <ErrorBoundary moduleName="Cockpit Workspace">{children}</ErrorBoundary>
        </main>
      </div>

      <BottomAlertRail />

      <KillSwitchDialog />
      <AuthSessionModal />
      <AlertDrawer />
      <ShortcutHelpModal />
      <ResearchMetricsDrawer />
    </div>
  );
}
