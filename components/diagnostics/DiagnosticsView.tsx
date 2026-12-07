'use client';

import React from 'react';
import { Download, RotateCcw, Server } from 'lucide-react';
import { formatTimestampTime } from '@/lib/formatters';
import { UNAVAILABLE_PUBLIC_LABEL } from '@/lib/schemas/cockpit';
import { useCockpitStore } from '@/state/useCockpitStore';
import { usePlatformStore } from '@/state/usePlatformStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';

export function DiagnosticsView() {
  const providerHealth = useCockpitStore((s) => s.providerHealth);
  const pipelineStages = useCockpitStore((s) => s.pipelineStages);
  const localAuditEvents = useCockpitStore((s) => s.auditEvents);
  const surfaceBuildMs = useCockpitStore((s) => s.surfaceBuildMs);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const serverAuditEvents = usePlatformStore((s) => s.serverAuditEvents);
  const auditChainValid = usePlatformStore((s) => s.auditChainValid);
  const featureFlags = usePlatformStore((s) => s.featureFlags);
  const operatingMode = usePlatformStore((s) => s.operatingMode);
  const account = usePlatformStore((s) => s.account);
  const authenticated = usePlatformStore((s) => s.authenticated);

  const displayStages = React.useMemo(() => {
    if (operatingMode !== 'PAPER_TRADING' || !account) return pipelineStages;
    return pipelineStages.map((st) => {
      if (st.stage === 5) {
        return {
          ...st,
          detail: 'Simulated PaperTradingExchangeAdapter active · 19 risk checks enforced',
          status: account.killSwitchActive ? ('HALTED' as const) : ('LIVE' as const),
          timestamp: account.lastSnapshotAt,
        };
      }
      if (st.stage === 6) {
        return {
          ...st,
          detail: `Paper Equity $${(account.netLiquidationValueUsd ?? account.cashBalanceUsd).toLocaleString()} · Margin $${account.maintenanceMarginUsd.toLocaleString()}`,
          status:
            account.reconciliationStatus === 'RECONCILIATION_REQUIRED'
              ? ('DEGRADED' as const)
              : ('LIVE' as const),
          timestamp: account.lastSnapshotAt,
        };
      }
      return st;
    });
  }, [pipelineStages, operatingMode, account]);

  const panelOrder = layout.panelOrder.diagnostics;
  const anyCollapsed = panelOrder.some((id) => layout.collapsedPanels[id]);

  const toneForState = (state: string) =>
    state === 'connected' || state === 'LIVE'
      ? 'normal'
      : state === 'degraded' || state === 'reconnecting' || state === 'stale' || state === 'DEGRADED'
        ? 'warning'
        : state === 'HALTED'
          ? 'halted'
          : state === 'UNAVAILABLE'
            ? 'muted'
            : 'breach';

  const providersList = [
    providerHealth.deribit,
    providerHealth.binance,
    providerHealth.coingecko,
  ];

  const renderPanel = (id: string) => {
    switch (id) {
      case 'infra-telemetry':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="diagnostics"
            title="Live Public Provider Health & Freshness Telemetry"
            subtitle="Measured browser receive latency, message age, reconnects, and Zod rejections"
            critical
            defaultWide
            statusStrip={
              <span className="font-mono-num">
                Deribit: {providerHealth.deribit.state.toUpperCase()} · Binance:{' '}
                {providerHealth.binance.state.toUpperCase()} · CoinGecko:{' '}
                {providerHealth.coingecko.state.toUpperCase()}
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 font-mono-num">
                {providersList.map((p) => (
                  <div
                    key={p.source}
                    className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold uppercase text-[var(--cyan-hyperiv)]">
                        {p.source}
                      </span>
                      <StatusBadge
                        label={p.state.toUpperCase()}
                        tone={toneForState(p.state)}
                        compact
                      />
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] truncate">
                      {p.endpoint}
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[11px] pt-1 border-t border-[var(--border-subtle)]">
                      <span>Msgs: {p.messageCount}</span>
                      <span>Reconnects: {p.reconnectCount}</span>
                      <span>Age: {p.ageMs !== null ? `${p.ageMs} ms` : '--'}</span>
                      <span>
                        Recv Lat:{' '}
                        {p.receiveLatencyMs !== null ? `${p.receiveLatencyMs} ms` : '--'}
                      </span>
                      <span>Stale SLA: {p.staleAfterMs / 1000}s</span>
                      <span
                        className={
                          p.validationErrorCount > 0 ? 'text-[var(--red-risk)]' : ''
                        }
                      >
                        Zod Rejects: {p.validationErrorCount}
                      </span>
                    </div>
                    {p.lastError && (
                      <div className="text-[10px] text-[var(--red-risk)] break-words">
                        Last Error: {p.lastError}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 text-[11px] font-mono-num flex flex-wrap items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">
                  Hardware Telemetry (FPGA/NIC, DPDK/RDMA, DMA, C++/Rust):
                </span>
                <span className="text-[var(--amber-warning)]">
                  {UNAVAILABLE_PUBLIC_LABEL}
                </span>
              </div>
            </div>
          </WorkspacePanel>
        );

      case 'six-stage-pipeline':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="diagnostics"
            title="Data Pipeline & Read-Only Boundary"
            subtitle={`Surface interpolation build time: ${surfaceBuildMs !== null ? `${surfaceBuildMs} ms` : '--'}`}
            critical
            defaultWide
          >
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {displayStages.map((stage) => (
                <div
                  key={stage.stage}
                  className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-num font-semibold text-[var(--cyan-hyperiv)]">
                      Stage {stage.stage}: {stage.name}
                    </span>
                    <StatusBadge
                      label={stage.status}
                      tone={toneForState(stage.status)}
                      compact
                    />
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">{stage.detail}</p>
                  <div className="flex items-center justify-between text-[10px] font-mono-num text-[var(--text-muted)] pt-1 border-t border-[var(--border-subtle)]">
                    <span>
                      Measured:{' '}
                      {stage.latencyMs !== null ? `${stage.latencyMs.toFixed(2)} ms` : '--'}
                    </span>
                    <span>
                      {stage.timestamp ? formatTimestampTime(stage.timestamp) : '--'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </WorkspacePanel>
        );

      case 'roadmap-phases':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="diagnostics"
            title="Server Feature Flags, Security & Compliance Boundary"
            subtitle={`Mode: ${operatingMode}`}
          >
            <div className="space-y-2 text-xs font-mono-num">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">PAPER TRADING FLAG</div>
                  <StatusBadge
                    label={featureFlags.paperTradingEnabled ? 'ENABLED' : 'DISABLED'}
                    tone={featureFlags.paperTradingEnabled ? 'normal' : 'muted'}
                    compact
                  />
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">CONTROLLED LIVE FLAG</div>
                  <StatusBadge
                    label={featureFlags.controlledLiveTradingEnabled ? 'ENABLED' : 'DISABLED'}
                    tone={featureFlags.controlledLiveTradingEnabled ? 'breach' : 'normal'}
                    compact
                  />
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">AUDIT HASH CHAIN</div>
                  <StatusBadge
                    label={
                      auditChainValid === null
                        ? 'SIGN IN (RISK/ADMIN)'
                        : auditChainValid
                          ? 'VERIFIED SHA-256'
                          : 'CORRUPTED'
                    }
                    tone={
                      auditChainValid === null
                        ? 'muted'
                        : auditChainValid
                          ? 'normal'
                          : 'breach'
                    }
                    compact
                  />
                </div>
              </div>
              <p className="text-[11px] font-sans text-[var(--text-muted)]">
                Exchange credentials are managed strictly on the server via KMS/secret-store abstractions; browser code never accesses API keys or places direct exchange orders.
              </p>
            </div>
          </WorkspacePanel>
        );

      case 'audit-log':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="diagnostics"
            title="Immutable Server Audit Trail & Session Events"
            subtitle="Append-only SHA-256 hash-chained records"
            headerRight={
              authenticated && (
                <a
                  href="/api/paper/audit-events"
                  download="optionx-paper-audit.json"
                  className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[10px] text-[var(--cyan-hyperiv)] hover:border-[var(--cyan-hyperiv)]"
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  <span>Export Evidence JSON</span>
                </a>
              )
            }
          >
            <div className="max-h-72 overflow-y-auto space-y-1.5 text-xs">
              {serverAuditEvents.length === 0 && localAuditEvents.length === 0 ? (
                <div className="text-[var(--text-muted)] text-xs p-2">
                  No session or server audit events recorded yet. Sign in as RISK_MANAGER or ADMIN to view server audit logs.
                </div>
              ) : (
                <>
                  {serverAuditEvents.map((ev) => (
                    <div
                      key={ev.eventId}
                      className="rounded border border-[var(--cyan-hyperiv)]/30 bg-[var(--bg-base)] p-2 space-y-0.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono-num text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge
                            label={ev.action}
                            tone={ev.result === 'SUCCESS' ? 'normal' : 'breach'}
                            compact
                          />
                          <span className="text-[var(--cyan-hyperiv)]">{ev.target}</span>
                          <span className="text-[var(--text-muted)]">
                            {ev.actorId} ({ev.actorRole})
                          </span>
                        </div>
                        <span className="text-[var(--text-muted)]">
                          {formatTimestampTime(ev.createdAt)}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono-num text-[var(--text-muted)] truncate">
                        hash: {ev.eventHash} · corr: {ev.correlationId}
                      </div>
                    </div>
                  ))}
                  {localAuditEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2 space-y-0.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono-num text-[11px]">
                        <StatusBadge label={ev.category} tone="muted" compact />
                        <span className="text-[var(--text-muted)]">
                          {formatTimestampTime(ev.timestamp)}
                        </span>
                      </div>
                      <div className="font-medium text-[var(--text-primary)]">{ev.summary}</div>
                    </div>
                  ))}
                </>
              )}
            </div>
          </WorkspacePanel>
        );

      default:
        return null;
    }
  };

  return (
    <DataStateGate moduleTitle="Infrastructure and Audit Telemetry">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <div>
              <h1 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                Provider Diagnostics, Audit &amp; Operations
              </h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                Live public feed health, server feature flags, and immutable SHA-256 audit log
              </p>
            </div>
          </div>
          {anyCollapsed && (
            <button
              type="button"
              onClick={() => restoreAllPanels('diagnostics')}
              className="inline-flex items-center gap-1 rounded border border-[var(--cyan-hyperiv)]/50 bg-[var(--cyan-muted)] px-2.5 py-1 text-[11px] text-[var(--cyan-hyperiv)]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Restore Collapsed Panels</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {panelOrder.map((id) => renderPanel(id))}
        </div>
      </div>
    </DataStateGate>
  );
}
