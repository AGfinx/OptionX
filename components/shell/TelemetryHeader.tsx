'use client';

import Image from 'next/image';
import Link from 'next/link';
import React, { useEffect, useRef } from 'react';
import {
  Activity,
  Award,
  HelpCircle,
  KeyRound,
  LayoutGrid,
  OctagonX,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { formatUsd } from '@/lib/formatters';
import type {
  ConnectionState,
  LayoutPresetId,
  TableDensity,
} from '@/lib/schemas/cockpit';
import type { OperatingMode } from '@/server/types/domain';
import { PRESET_LAYOUTS, useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';
import { StatusBadge } from '@/components/primitives/StatusBadge';

export function TelemetryHeader() {
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const symbolSearchQuery = useCockpitStore((s) => s.symbolSearchQuery);
  const options = useCockpitStore((s) => s.options);
  const underlyings = useCockpitStore((s) => s.underlyings);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const setSymbolSearchQuery = useCockpitStore((s) => s.setSymbolSearchQuery);
  const providerHealth = useCockpitStore((s) => s.providerHealth);
  const localHalted = useCockpitStore((s) => s.isHalted);
  const layout = useCockpitStore((s) => s.layout);
  const applyLayoutPreset = useCockpitStore((s) => s.applyLayoutPreset);
  const setTableDensity = useCockpitStore((s) => s.setTableDensity);
  const resetWorkspaceLayout = useCockpitStore((s) => s.resetWorkspaceLayout);
  const setKillSwitchDialogOpen = useCockpitStore((s) => s.setKillSwitchDialogOpen);
  const recoverFromKillSwitch = useCockpitStore((s) => s.recoverFromKillSwitch);
  const setResearchMetricsOpen = useCockpitStore((s) => s.setResearchMetricsOpen);
  const setShortcutHelpOpen = useCockpitStore((s) => s.setShortcutHelpOpen);
  const searchFocusNonce = useCockpitStore((s) => s.searchFocusNonce);

  const authenticated = usePlatformStore((s) => s.authenticated);
  const session = usePlatformStore((s) => s.session);
  const organization = usePlatformStore((s) => s.organization);
  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const modeLabel = usePlatformStore((s) => s.modeLabel);
  const account = usePlatformStore((s) => s.account);
  const switchMode = usePlatformStore((s) => s.switchMode);
  const setAuthModalOpen = usePlatformStore((s) => s.setAuthModalOpen);

  useEffect(() => {
    if (searchFocusNonce > 0) {
      searchRef.current?.focus();
      searchRef.current?.select();
    }
  }, [searchFocusNonce]);

  const feedTone = (state: ConnectionState) =>
    state === 'connected'
      ? 'normal'
      : state === 'degraded' || state === 'reconnecting' || state === 'stale'
        ? 'warning'
        : 'breach';

  const modeTone =
    operatingMode === 'HALTED' || localHalted
      ? 'halted'
      : operatingMode === 'CONTROLLED_LIVE_TRADING'
        ? 'breach'
        : operatingMode === 'PAPER_TRADING'
          ? 'warning'
          : 'normal';

  const displayModeLabel = localHalted ? 'SYSTEM HALTED' : modeLabel;

  const deribitLat = providerHealth.deribit.receiveLatencyMs;
  const deribitAge = providerHealth.deribit.ageMs;
  const btcSpot = underlyings.BTC?.price ?? underlyings.BTC_CG?.price;
  const ethSpot = underlyings.ETH?.price ?? underlyings.ETH_CG?.price;

  // Connection-loss detection: any provider beyond its stale threshold
  const isAnyFeedStale =
    providerHealth.deribit.state === 'stale' ||
    providerHealth.deribit.state === 'disconnected' ||
    providerHealth.binance.state === 'stale' ||
    providerHealth.binance.state === 'disconnected' ||
    providerHealth.coingecko.state === 'stale' ||
    providerHealth.coingecko.state === 'disconnected';
  const staleFeeds = [
    providerHealth.deribit.state === 'stale' || providerHealth.deribit.state === 'disconnected' ? 'Deribit' : null,
    providerHealth.binance.state === 'stale' || providerHealth.binance.state === 'disconnected' ? 'Binance' : null,
    providerHealth.coingecko.state === 'stale' || providerHealth.coingecko.state === 'disconnected' ? 'CoinGecko' : null,
  ].filter(Boolean) as string[];

  const selectOptions = options.slice(0, 80);
  if (
    selectedSymbol &&
    !selectOptions.some((o) => o.instrumentName === selectedSymbol)
  ) {
    const match = options.find((o) => o.instrumentName === selectedSymbol);
    if (match) selectOptions.unshift(match);
  }

  return (
    <header className="border-b border-[var(--border)] bg-[var(--bg-panel)] px-3 py-1.5 select-none">
      {/* Connection Loss Banner — shown when any public feed goes stale/disconnected */}
      {isAnyFeedStale && (
        <div className="bg-[var(--red-muted)] border border-[var(--red-risk)]/50 px-3 py-1.5 flex items-center gap-2 text-[11px] font-mono-num">
          <OctagonX className="h-3 w-3 text-[var(--red-risk)] animate-pulse" aria-hidden="true" />
          <span className="text-[var(--red-risk)] font-semibold">
            MARKET DATA STALE — {staleFeeds.join(', ')}
          </span>
          <span className="text-[var(--text-muted)]">prices may be frozen — do not trade on stale data</span>
        </div>
      )}
      {/* Row 1: Identity, Prominent Operating Mode, Auth/RBAC Context, Search, Layout, Kill Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/"
            aria-label="OptionX Dashboard"
            className="flex items-center gap-2 pr-2 border-r border-[var(--border)] shrink-0 focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--cyan-hyperiv)] rounded-sm"
          >
            <Image
              src="/optionx-logo-mark.png"
              alt="OptionX logo"
              width={32}
              height={32}
              unoptimized
              priority
              className="h-[28px] w-[28px] sm:h-[32px] sm:w-[32px] object-contain shrink-0"
            />
            <span className="hidden sm:inline font-semibold tracking-tight text-sm text-[var(--text-primary)]">
              OptionX
            </span>
          </Link>

          {/* Prominent Operating Mode Badge */}
          <StatusBadge label={displayModeLabel} tone={modeTone} compact />

          {/* Server-Backed Mode Selector (server-enforced RBAC) */}
          {authenticated && (
            <select
              aria-label="Operating Mode Selector"
              value={operatingMode}
              onChange={(e) => {
                void switchMode(e.target.value as OperatingMode);
              }}
              className="h-6 rounded border border-[var(--border)] bg-[var(--bg-base)] px-1.5 text-[10px] font-mono-num text-[var(--text-primary)] focus:outline-none"
            >
              <option value="READ_ONLY">READ_ONLY</option>
              <option value="PAPER_TRADING">PAPER_TRADING</option>
              <option value="CONTROLLED_LIVE_TRADING">CONTROLLED_LIVE_TRADING</option>
              <option value="HALTED">HALTED</option>
            </select>
          )}

          {/* Auth / Organization / Role Context Button */}
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="inline-flex h-6 items-center gap-1.5 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 text-[11px] font-mono-num hover:border-[var(--cyan-hyperiv)]"
          >
            <KeyRound className="h-3 w-3 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            {authenticated ? (
              <span>
                {session?.role} · {organization?.orgId}
              </span>
            ) : (
              <span>Sign In (RBAC)</span>
            )}
          </button>

          {/* Symbol Search & Active Deribit Instrument Selector */}
          <div className="flex items-center gap-1.5 ml-1">
            <div className="relative">
              <Search
                className="h-3 w-3 text-[var(--text-muted)] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchRef}
                type="search"
                value={symbolSearchQuery}
                onChange={(e) => setSymbolSearchQuery(e.target.value)}
                placeholder="Filter symbol (/)"
                aria-label="Filter symbol search"
                className="h-6 w-32 sm:w-40 rounded border border-[var(--border)] bg-[var(--bg-base)] pl-6 pr-2 text-[11px] font-mono-num text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--cyan-hyperiv)] focus:outline-none"
              />
            </div>

            <label className="sr-only" htmlFor="global-symbol-select">
              Active Instrument Context
            </label>
            <select
              id="global-symbol-select"
              value={selectedSymbol}
              onChange={(e) => selectSymbol(e.target.value)}
              aria-label="Active Instrument Context"
              className="h-6 max-w-44 rounded border border-[var(--cyan-hyperiv)]/45 bg-[var(--bg-base)] px-2 text-[11px] font-mono-num text-[var(--cyan-hyperiv)] focus:outline-none"
            >
              {selectOptions.length === 0 ? (
                <option value="">Discovering options...</option>
              ) : (
                selectOptions.map((o) => (
                  <option key={o.instrumentName} value={o.instrumentName}>
                    {o.instrumentName}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Workspace Controls + Global Kill Switch */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-1.5 py-0.5">
            <LayoutGrid className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
            <label htmlFor="layout-preset-select" className="sr-only">
              Saved Layout
            </label>
            <select
              id="layout-preset-select"
              value={layout.preset}
              onChange={(e) => applyLayoutPreset(e.target.value as LayoutPresetId)}
              aria-label="Saved Layout"
              className="bg-transparent text-[11px] text-[var(--text-primary)] focus:outline-none"
            >
              {Object.entries(PRESET_LAYOUTS).map(([id, cfg]) => (
                <option key={id} value={id} className="bg-[var(--bg-panel)]">
                  {cfg.label}
                </option>
              ))}
            </select>
            {layout.savedLocallyAt && (
              <span className="text-[10px] text-[var(--green-profit)] font-mono-num border-l border-[var(--border)] pl-1.5">
                Saved locally
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-1.5 py-0.5">
            <span className="text-[10px] text-[var(--text-muted)] uppercase">Density</span>
            <select
              value={layout.tableDensity}
              onChange={(e) => setTableDensity(e.target.value as TableDensity)}
              aria-label="Table Density"
              className="bg-transparent text-[11px] text-[var(--text-primary)] focus:outline-none"
            >
              <option value="compact" className="bg-[var(--bg-panel)]">
                Compact
              </option>
              <option value="standard" className="bg-[var(--bg-panel)]">
                Standard
              </option>
              <option value="comfortable" className="bg-[var(--bg-panel)]">
                Comfortable
              </option>
            </select>
          </div>

          <button
            type="button"
            onClick={resetWorkspaceLayout}
            title="Reset workspace panel layout"
            aria-label="Reset layout"
            className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span className="hidden md:inline">Reset</span>
          </button>

          <button
            type="button"
            onClick={() => setResearchMetricsOpen(true)}
            className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 text-[11px] text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)]"
          >
            <Award className="h-3 w-3 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <span className="hidden lg:inline">Metrics</span>
          </button>

          <button
            type="button"
            onClick={() => setShortcutHelpOpen(true)}
            aria-label="Keyboard Shortcuts Help"
            title="Keyboard shortcuts (?)"
            className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--cyan-hyperiv)]"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>

          {operatingMode === 'HALTED' || localHalted ? (
            <button
              type="button"
              onClick={async () => {
                recoverFromKillSwitch();
                if (authenticated) {
                  await switchMode('READ_ONLY', { reason: 'Operator cleared HALTED state' });
                }
              }}
              className="inline-flex h-6 items-center gap-1.5 rounded border border-[var(--green-profit)] bg-[var(--green-muted)] px-2.5 text-[11px] font-semibold text-[var(--green-profit)] hover:bg-[var(--green-profit)]/25"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Recover to READ_ONLY</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setKillSwitchDialogOpen(true)}
              className="inline-flex h-6 items-center gap-1.5 rounded border border-[var(--red-risk)] bg-[var(--red-muted)] px-2.5 text-[11px] font-semibold text-[var(--red-risk)] hover:bg-[var(--red-risk)] hover:text-white transition-colors"
            >
              <OctagonX className="h-3.5 w-3.5" aria-hidden="true" />
              <span>KILL SWITCH</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Live Provider Telemetry, Real Spot Prices, Mode-Aware Account Status */}
      <div className="mt-1.5 pt-1.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="flex items-center gap-1.5">
            <Activity className="h-3 w-3 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <span className="text-[var(--text-muted)]">Msg Receive Lat:</span>
            <span className="font-mono-num text-[var(--text-primary)]">
              {deribitLat !== null ? `${deribitLat} ms` : 'N/A'}
              {deribitAge !== null ? ` (age ${deribitAge} ms)` : ''}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-muted)]">Feeds:</span>
            <StatusBadge
              label={`Deribit ${providerHealth.deribit.state.toUpperCase()}`}
              tone={feedTone(providerHealth.deribit.state)}
              compact
            />
            <StatusBadge
              label={`Binance ${providerHealth.binance.state.toUpperCase()}`}
              tone={feedTone(providerHealth.binance.state)}
              compact
            />
            <StatusBadge
              label={`CoinGecko ${providerHealth.coingecko.state.toUpperCase()}`}
              tone={feedTone(providerHealth.coingecko.state)}
              compact
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div>
            <span className="text-[var(--text-muted)] mr-1">BTC Spot:</span>
            <span className="font-mono-num font-semibold text-[var(--cyan-hyperiv)]">
              {btcSpot ? formatUsd(btcSpot) : 'CONNECTING...'}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] mr-1">ETH Spot:</span>
            <span className="font-mono-num font-semibold text-[var(--cyan-hyperiv)]">
              {ethSpot ? formatUsd(ethSpot) : 'CONNECTING...'}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] mr-1">Account:</span>
            {operatingMode === 'READ_ONLY' || !account ? (
              <span className="font-mono-num text-[var(--amber-warning)]">
                PORTFOLIO ACCOUNT DATA NOT CONNECTED
              </span>
            ) : (
              <span className="font-mono-num text-[var(--green-profit)]">
                [{account.accountType}] {formatUsd(account.cashBalanceUsd)} ·{' '}
                {account.reconciliationStatus}
              </span>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
