'use client';

import React from 'react';
import { Activity, CheckCircle2, Cpu, RotateCcw, Server } from 'lucide-react';
import {
  formatLatencyMs,
  formatLatencyUs,
  formatTimestampTime,
} from '@/lib/formatters';
import { ROADMAP_PHASES } from '@/lib/mock/seedData';
import { useCockpitStore } from '@/state/useCockpitStore';
import { DataStateGate } from '@/components/primitives/DataStateGate';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { WorkspacePanel } from '@/components/primitives/WorkspacePanel';

export function DiagnosticsView() {
  const telemetry = useCockpitStore((s) => s.telemetry);
  const pipelineStages = useCockpitStore((s) => s.pipelineStages);
  const auditEvents = useCockpitStore((s) => s.auditEvents);
  const roadmapPhase = useCockpitStore((s) => s.roadmapPhase);
  const setRoadmapPhase = useCockpitStore((s) => s.setRoadmapPhase);
  const layout = useCockpitStore((s) => s.layout);
  const restoreAllPanels = useCockpitStore((s) => s.restoreAllPanels);

  const panelOrder = layout.panelOrder.diagnostics;
  const anyCollapsed = panelOrder.some((id) => layout.collapsedPanels[id]);

  const statusTone = (status: string) =>
    status === 'NORMAL'
      ? 'normal'
      : status === 'DEGRADED'
        ? 'warning'
        : status === 'HALTED'
          ? 'halted'
          : 'breach';

  const renderPanel = (id: string) => {
    switch (id) {
      case 'infra-telemetry':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="diagnostics"
            title="Simulated Infrastructure & Low-Latency Telemetry"
            subtitle="Visualizes production hardware/network targets (Simulated Frontend Only)"
            critical
            defaultWide
            statusStrip={
              <span className="font-mono-num">
                HyperIV {formatLatencyMs(telemetry.hyperIvLatencyMs)} (&lt;2ms) · OPHR {formatLatencyMs(telemetry.ophrLatencyMs)} (&lt;12ms) · {telemetry.packetRate.toLocaleString()} pkt/s
              </span>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="rounded border border-[var(--amber-warning)]/40 bg-[var(--amber-muted)] px-3 py-1.5 text-[11px] text-[var(--text-primary)]">
                <strong>Simulated Telemetry Disclaimer:</strong> This cockpit visualizes production infrastructure metrics (DPDK/RDMA, DMA, FPGA/NIC, C++/Rust execution engine) using deterministic mock streams. It does not execute exchange co-location, kernel-bypass networking, or live C++/Rust orders.
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 font-mono-num">
                <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Ingestion Latency
                  </div>
                  <div className="text-sm font-semibold text-[var(--cyan-hyperiv)] mt-0.5">
                    {formatLatencyUs(telemetry.feedLatencyUs)}
                  </div>
                </div>
                <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    UDP Multicast
                  </div>
                  <div className="text-sm font-semibold mt-0.5">
                    {formatLatencyUs(telemetry.udpMulticastUs)}
                  </div>
                </div>
                <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    HyperIV Target &lt;2 ms
                  </div>
                  <div className="text-sm font-semibold text-[var(--green-profit)] mt-0.5">
                    {formatLatencyMs(telemetry.hyperIvLatencyMs)}
                  </div>
                </div>
                <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    OPHR Target 12 ms
                  </div>
                  <div className="text-sm font-semibold text-[var(--green-profit)] mt-0.5">
                    {formatLatencyMs(telemetry.ophrLatencyMs)}
                  </div>
                </div>
                <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    Packet Throughput
                  </div>
                  <div className="text-sm font-semibold mt-0.5">
                    {(telemetry.packetRate / 1000).toFixed(1)}k /s
                  </div>
                </div>
                <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase">
                    GPU Utilization
                  </div>
                  <div className="text-sm font-semibold mt-0.5">{telemetry.gpuUtilization}%</div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 font-mono-num text-[11px]">
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">DPDK/RDMA</div>
                  <StatusBadge label={telemetry.dpdkRdmaStatus} tone={statusTone(telemetry.dpdkRdmaStatus)} compact />
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">DMA Routing</div>
                  <StatusBadge label={telemetry.dmaRoutingStatus} tone={statusTone(telemetry.dmaRoutingStatus)} compact />
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">FPGA/NIC</div>
                  <StatusBadge label={telemetry.fpgaNicStatus} tone={statusTone(telemetry.fpgaNicStatus)} compact />
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">C++/Rust Core</div>
                  <StatusBadge label={telemetry.cppRustEngineStatus} tone={statusTone(telemetry.cppRustEngineStatus)} compact />
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">Reconnects</div>
                  <div className="font-semibold">{telemetry.reconnectCount}</div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">Dropped Msgs</div>
                  <div className="font-semibold">{telemetry.droppedMessages}</div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">Stale Duration</div>
                  <div className="font-semibold">{telemetry.staleDurationMs} ms</div>
                </div>
                <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2">
                  <div className="text-[10px] text-[var(--text-muted)]">Jitter</div>
                  <div className="font-semibold">{telemetry.jitterUs} us</div>
                </div>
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
            title="Six-Stage Signal & Simulated Execution Pipeline"
            subtitle="Sub-second 9-Ref Ingestion -> HyperIV -> OP-Agent -> HR-Agent -> C++/Rust Sim -> Margin"
            critical
            defaultWide
            statusStrip={
              <span className="font-mono-num">
                {pipelineStages.filter((s) => s.status === 'NORMAL').length}/6 Stages NORMAL
              </span>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {pipelineStages.map((stage) => (
                <div
                  key={stage.stage}
                  className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-2.5 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-num font-semibold text-[var(--cyan-hyperiv)]">
                      Stage {stage.stage}: {stage.name}
                    </span>
                    <StatusBadge label={stage.status} tone={statusTone(stage.status)} compact />
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">{stage.detail}</p>
                  <div className="flex items-center justify-between text-[10px] font-mono-num text-[var(--text-muted)] pt-1 border-t border-[var(--border-subtle)]">
                    <span>
                      Lat: <strong className="text-[var(--text-primary)]">{stage.latencyMs.toFixed(2)} ms</strong> (target {stage.targetMs} ms)
                    </span>
                    <span>{formatTimestampTime(stage.timestamp)}</span>
                  </div>
                  {stage.failureReason && (
                    <div className="text-[11px] text-[var(--red-risk)] font-mono-num">
                      Fault: {stage.failureReason}
                    </div>
                  )}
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
            title="Product Roadmap State Controls"
            subtitle="Switch simulated deployment maturity phases (Phase I - Phase IV)"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {ROADMAP_PHASES.map((phase) => {
                const active = roadmapPhase === phase.id;
                return (
                  <button
                    key={phase.id}
                    type="button"
                    onClick={() => setRoadmapPhase(phase.id)}
                    aria-pressed={active}
                    className={`text-left rounded border p-2.5 space-y-1 transition-colors ${
                      active
                        ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)]'
                        : 'border-[var(--border)] bg-[var(--bg-base)] hover:border-[var(--text-muted)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono-num font-bold text-[var(--cyan-hyperiv)]">
                        {phase.code}: {phase.title}
                      </span>
                      {active && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
                      )}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--text-primary)]">
                      {phase.subtitle}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">{phase.details}</p>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {phase.constraints.map((c) => (
                        <span
                          key={c}
                          className="rounded border border-[var(--border)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] font-mono-num text-[var(--text-muted)]"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </WorkspacePanel>
        );

      case 'audit-log':
        return (
          <WorkspacePanel
            key={id}
            id={id}
            moduleId="diagnostics"
            title="Simulated Audit Event Log"
            subtitle="Kill-switch drills, checklist confirmations, alert acks, and policy updates"
          >
            <div className="max-h-72 overflow-y-auto space-y-1.5 text-xs">
              {auditEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] p-2 space-y-0.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono-num text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge
                        label={ev.category}
                        tone={
                          ev.category === 'KILL_SWITCH'
                            ? 'breach'
                            : ev.category === 'SIM_HEDGE'
                              ? 'cyan'
                              : 'muted'
                        }
                        compact
                      />
                      <span className="text-[var(--cyan-hyperiv)]">{ev.symbol}</span>
                      <span className="text-[var(--text-muted)]">{ev.actor}</span>
                    </div>
                    <span className="text-[var(--text-muted)]">
                      {formatTimestampTime(ev.timestamp)}
                    </span>
                  </div>
                  <div className="font-medium text-[var(--text-primary)]">{ev.summary}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">{ev.details}</div>
                </div>
              ))}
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
                Infrastructure, Pipeline &amp; Audit Telemetry
              </h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                Simulated 6-stage signal/execution pipeline, roadmap states, and full audit history
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] font-mono-num">
              <Cpu className="h-3 w-3 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
              <span>HyperIV 2ms / OPHR 12ms</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] font-mono-num">
              <Activity className="h-3 w-3 text-[var(--green-profit)]" aria-hidden="true" />
              <span>{auditEvents.length} Audit Events</span>
            </span>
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
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {panelOrder.map((id) => renderPanel(id))}
        </div>
      </div>
    </DataStateGate>
  );
}
