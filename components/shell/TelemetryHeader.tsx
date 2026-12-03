'use client';

import React, { useEffect, useRef } from 'react';
import {
  Activity,
  Award,
  Cpu,
  HelpCircle,
  LayoutGrid,
  OctagonX,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  formatLatencyUs,
  formatPct,
  formatSignedUsd,
  formatUsd,
} from '@/lib/formatters';
import type {
  DataViewState,
  LayoutPresetId,
  TableDensity,
} from '@/lib/schemas/cockpit';
import {
  PRESET_LAYOUTS,
  useCockpitStore,
} from '@/state/useCockpitStore';
import { StatusBadge } from '@/components/primitives/StatusBadge';

export function TelemetryHeader() {
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const symbolSearchQuery = useCockpitStore((s) => s.symbolSearchQuery);
  const straddles = useCockpitStore((s) => s.straddles);
  const selectSymbol = useCockpitStore((s) => s.selectSymbol);
  const setSymbolSearchQuery = useCockpitStore((s) => s.setSymbolSearchQuery);
  const telemetry = useCockpitStore((s) => s.telemetry);
  const risk = useCockpitStore((s) => s.risk);
  const isHalted = useCockpitStore((s) => s.isHalted);
  const roadmapPhase = useCockpitStore((s) => s.roadmapPhase);
  const dataViewState = useCockpitStore((s) => s.dataViewState);
  const setDataViewState = useCockpitStore((s) => s.setDataViewState);
  const layout = useCockpitStore((s) => s.layout);
  const applyLayoutPreset = useCockpitStore((s) => s.applyLayoutPreset);
  const setTableDensity = useCockpitStore((s) => s.setTableDensity);
  const resetWorkspaceLayout = useCockpitStore((s) => s.resetWorkspaceLayout);
  const setKillSwitchDialogOpen = useCockpitStore((s) => s.setKillSwitchDialogOpen);
  const recoverFromKillSwitch = useCockpitStore((s) => s.recoverFromKillSwitch);
  const setResearchMetricsOpen = useCockpitStore((s) => s.setResearchMetricsOpen);
  const setShortcutHelpOpen = useCockpitStore((s) => s.setShortcutHelpOpen);
  const searchFocusNonce = useCockpitStore((s) => s.searchFocusNonce);

  useEffect(() => {
    if (searchFocusNonce > 0) {
      searchRef.current?.focus();
      searchRef.current?.select();
    }
  }, [searchFocusNonce]);

  const feedTone = (state: string) =>
    state === 'connected'
      ? 'normal'
      : state === 'degraded' || state === 'reconnecting'
        ? 'warning'
        : 'breach';

  const cbTone = isHalted
    ? 'halted'
    : risk.thresholdState === 'breach'
      ? 'breach'
      : risk.thresholdState === 'warning'
        ? 'warning'
        : 'normal';

  const cbLabel = isHalted
    ? 'HALTED'
    : risk.thresholdState === 'breach'
      ? 'BREACH'
      : risk.thresholdState === 'warning'
        ? 'DEGRADED'
        : 'NORMAL';

  return (
    <header className="border-b border-[var(--border)] bg-[var(--bg-panel)] px-3 py-1.5 select-none">
      {/* Row 1: Identity, Simulation Disclaimer, Search, Workspace Controls, Kill Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 pr-2 border-r border-[var(--border)]">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--cyan-hyperiv)]/60 bg-[var(--cyan-muted)] text-[11px] font-bold text-[var(--cyan-hyperiv)] font-mono-num">
              IV
            </span>
            <span className="font-semibold tracking-tight text-sm text-[var(--text-primary)]">
              HyperIV Cockpit
            </span>
          </div>

          <StatusBadge
            label="SIMULATED / RESEARCH ONLY"
            tone="cyan"
            compact
            title="All market data, models, telemetry, and actions are deterministic simulations."
          />
          <StatusBadge
            label={roadmapPhase.replace('_', ' ')}
            tone="muted"
            compact
            title="Current product roadmap state (configurable in Diagnostics)"
          />

          {/* Symbol Search & Context Selector */}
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
                className="h-6 w-36 sm:w-44 rounded border border-[var(--border)] bg-[var(--bg-base)] pl-6 pr-2 text-[11px] font-mono-num text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--cyan-hyperiv)] focus:outline-none"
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
              className="h-6 rounded border border-[var(--cyan-hyperiv)]/45 bg-[var(--bg-base)] px-2 text-[11px] font-mono-num text-[var(--cyan-hyperiv)] focus:outline-none"
            >
              {straddles.map((s) => (
                <option key={s.symbol} value={s.symbol}>
                  {s.symbol}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Workspace Controls + Kill Switch */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-1.5 py-0.5">
            <LayoutGrid className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
            <label htmlFor="layout-preset-select" className="sr-only">
              Saved Demo Layout
            </label>
            <select
              id="layout-preset-select"
              value={layout.preset}
              onChange={(e) => applyLayoutPreset(e.target.value as LayoutPresetId)}
              aria-label="Saved Demo Layout"
              className="bg-transparent text-[11px] text-[var(--text-primary)] focus:outline-none"
            >
              {Object.entries(PRESET_LAYOUTS).map(([id, cfg]) => (
                <option key={id} value={id} className="bg-[var(--bg-panel)]">
                  {cfg.label}
                </option>
              ))}
            </select>
            {layout.savedLocallyAt && (
              <span
                className="text-[10px] text-[var(--green-profit)] font-mono-num border-l border-[var(--border)] pl-1.5"
                title={`Display preferences saved locally at ${layout.savedLocallyAt}`}
              >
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

          <div className="flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-1.5 py-0.5">
            <span className="text-[10px] text-[var(--text-muted)] uppercase">Sim Feed</span>
            <select
              value={dataViewState}
              onChange={(e) => setDataViewState(e.target.value as DataViewState)}
              aria-label="Simulated Feed State"
              className="bg-transparent text-[11px] font-mono-num text-[var(--text-primary)] focus:outline-none"
            >
              <option value="ready" className="bg-[var(--bg-panel)]">
                CONNECTED
              </option>
              <option value="stale" className="bg-[var(--bg-panel)]">
                STALE
              </option>
              <option value="disconnected" className="bg-[var(--bg-panel)]">
                DISCONNECTED
              </option>
              <option value="loading" className="bg-[var(--bg-panel)]">
                LOADING
              </option>
              <option value="empty" className="bg-[var(--bg-panel)]">
                EMPTY
              </option>
              <option value="error" className="bg-[var(--bg-panel)]">
                ERROR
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
            <span className="hidden md:inline">Reset Layout</span>
          </button>

          <button
            type="button"
            onClick={() => setResearchMetricsOpen(true)}
            className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 text-[11px] text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)]"
          >
            <Award className="h-3 w-3 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <span className="hidden lg:inline">PRD Metrics</span>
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

          {isHalted ? (
            <button
              type="button"
              onClick={recoverFromKillSwitch}
              className="inline-flex h-6 items-center gap-1.5 rounded border border-[var(--green-profit)] bg-[var(--green-muted)] px-2.5 text-[11px] font-semibold text-[var(--green-profit)] hover:bg-[var(--green-profit)]/25"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Demo Recovery</span>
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

      {/* Row 2: Persistent Telemetry & Portfolio Strip */}
      <div className="mt-1.5 pt-1.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="flex items-center gap-1.5">
            <Activity className="h-3 w-3 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <span className="text-[var(--text-muted)]">T2T:</span>
            <span className="font-mono-num text-[var(--text-primary)]">
              {formatLatencyUs(telemetry.feedLatencyUs)}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <Cpu className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
            <span className="text-[var(--text-muted)]">DMA/FPGA NIC:</span>
            <StatusBadge
              label={`${telemetry.fpgaNicStatus}`}
              tone={telemetry.fpgaNicStatus === 'NORMAL' ? 'normal' : 'warning'}
              compact
            />
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-muted)]">Feeds:</span>
            <StatusBadge label={`Deribit ${telemetry.deribitFeed.toUpperCase()}`} tone={feedTone(telemetry.deribitFeed)} compact />
            <StatusBadge label={`CBOE ${telemetry.cboeFeed.toUpperCase()}`} tone={feedTone(telemetry.cboeFeed)} compact />
            <StatusBadge label={`Perp ${telemetry.perpFeed.toUpperCase()}`} tone={feedTone(telemetry.perpFeed)} compact />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div>
            <span className="text-[var(--text-muted)] mr-1">Net Value:</span>
            <span className="font-mono-num font-medium text-[var(--text-primary)]">
              {formatUsd(risk.portfolioNetValue, true)}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] mr-1">Daily PnL:</span>
            <span
              className={`font-mono-num font-medium ${
                risk.dailyPnl >= 0 ? 'text-[var(--green-profit)]' : 'text-[var(--red-risk)]'
              }`}
            >
              {formatSignedUsd(risk.dailyPnl)}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] mr-1">Unrlz Gamma:</span>
            <span
              className={`font-mono-num font-medium ${
                risk.unrealizedGammaPnl >= 0
                  ? 'text-[var(--green-profit)]'
                  : 'text-[var(--red-risk)]'
              }`}
            >
              {formatSignedUsd(risk.unrealizedGammaPnl)}
            </span>
          </div>
          <div>
            <span className="text-[var(--text-muted)] mr-1">Maint Margin:</span>
            <span className="font-mono-num text-[var(--text-primary)]">
              {formatUsd(risk.maintenanceMargin, true)}
            </span>
            <span
              className={`ml-1 font-mono-num ${
                risk.cashMarginRatio >= 0.5
                  ? 'text-[var(--red-risk)]'
                  : risk.cashMarginRatio >= 0.43
                    ? 'text-[var(--amber-warning)]'
                    : 'text-[var(--cyan-hyperiv)]'
              }`}
            >
              ({formatPct(risk.cashMarginRatio, 1)} / 50%)
            </span>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[var(--text-muted)]">Breaker:</span>
            <StatusBadge label={cbLabel} tone={cbTone} compact />
          </div>
        </div>
      </div>
    </header>
  );
}
