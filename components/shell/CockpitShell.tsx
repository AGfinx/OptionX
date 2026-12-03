'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createMockStreamProvider } from '@/lib/streams/mockProvider';
import { useCockpitStore } from '@/state/useCockpitStore';
import { TelemetryHeader } from '@/components/shell/TelemetryHeader';
import { SidebarNav, NAV_ITEMS } from '@/components/shell/SidebarNav';
import { BottomAlertRail } from '@/components/shell/BottomAlertRail';
import { KillSwitchDialog } from '@/components/shell/KillSwitchDialog';
import {
  ActionChecklistModal,
  AlertDrawer,
  ResearchMetricsDrawer,
  ShortcutHelpModal,
} from '@/components/shell/Overlays';
import { ErrorBoundary } from '@/components/primitives/ErrorBoundary';

export function CockpitShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const hydrateLayoutFromStorage = useCockpitStore((s) => s.hydrateLayoutFromStorage);
  const applyTelemetryEnvelope = useCockpitStore((s) => s.applyTelemetryEnvelope);
  const applyMarketTick = useCockpitStore((s) => s.applyMarketTick);
  const requestSearchFocus = useCockpitStore((s) => s.requestSearchFocus);
  const resetSurfaceView = useCockpitStore((s) => s.resetSurfaceView);
  const setAlertDrawerOpen = useCockpitStore((s) => s.setAlertDrawerOpen);
  const setShortcutHelpOpen = useCockpitStore((s) => s.setShortcutHelpOpen);
  const setKillSwitchDialogOpen = useCockpitStore((s) => s.setKillSwitchDialogOpen);
  const setResearchMetricsOpen = useCockpitStore((s) => s.setResearchMetricsOpen);
  const closeSimulatedAction = useCockpitStore((s) => s.closeSimulatedAction);

  // Hydrate saved non-destructive layout settings from localStorage
  useEffect(() => {
    hydrateLayoutFromStorage();
  }, [hydrateLayoutFromStorage]);

  // Connect RxJS deterministic mock stream provider with rAF-coalesced visual updates
  useEffect(() => {
    const provider = createMockStreamProvider(20261203);
    let rafId: number | null = null;

    const telSub = provider.telemetry$(1800).subscribe((env) => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        applyTelemetryEnvelope(env.payload, env.sequence);
      });
    });

    const mktSub = provider.marketTick$(2600).subscribe((env) => {
      applyMarketTick(env.payload);
    });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      telSub.unsubscribe();
      mktSub.unsubscribe();
    };
  }, [applyTelemetryEnvelope, applyMarketTick]);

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
        closeSimulatedAction();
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
    closeSimulatedAction,
    requestSearchFocus,
    resetSurfaceView,
    router,
    setAlertDrawerOpen,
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
        <main
          id="cockpit-main"
          className="flex-1 min-w-0 overflow-y-auto p-3"
        >
          <ErrorBoundary moduleName="Cockpit Workspace">
            {children}
          </ErrorBoundary>
        </main>
      </div>

      <BottomAlertRail />

      <KillSwitchDialog />
      <AlertDrawer />
      <ShortcutHelpModal />
      <ResearchMetricsDrawer />
      <ActionChecklistModal />
    </div>
  );
}
