'use client';

import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import type { ModuleId } from '@/lib/schemas/cockpit';
import { useCockpitStore } from '@/state/useCockpitStore';

export function WorkspacePanel({
  id,
  moduleId,
  title,
  subtitle,
  statusStrip,
  headerRight,
  critical = false,
  defaultWide = false,
  children,
}: {
  id: string;
  moduleId: ModuleId;
  title: string;
  subtitle?: string;
  statusStrip?: React.ReactNode;
  headerRight?: React.ReactNode;
  critical?: boolean;
  defaultWide?: boolean;
  children: React.ReactNode;
}) {
  const collapsed = useCockpitStore((s) => Boolean(s.layout.collapsedPanels[id]));
  const wideOverride = useCockpitStore((s) => s.layout.widePanels[id]);
  const isWide = wideOverride ?? defaultWide;
  const order = useCockpitStore((s) => s.layout.panelOrder[moduleId]);
  const toggleCollapsed = useCockpitStore((s) => s.togglePanelCollapsed);
  const toggleWide = useCockpitStore((s) => s.togglePanelWide);
  const movePanel = useCockpitStore((s) => s.movePanel);

  const idx = order?.indexOf(id) ?? -1;
  const canMoveUp = idx > 0;
  const canMoveDown = idx !== -1 && order ? idx < order.length - 1 : false;

  return (
    <section
      aria-label={title}
      className={`rounded border border-[var(--border)] bg-[var(--bg-panel)] flex flex-col min-w-0 ${
        isWide ? 'xl:col-span-2' : ''
      }`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5 bg-[var(--bg-elevated)]/60">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => toggleCollapsed(id)}
            aria-expanded={!collapsed}
            aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${title}`}
            className="text-[var(--text-muted)] hover:text-[var(--cyan-hyperiv)] p-0.5 rounded"
          >
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)] truncate">
            {title}
          </h2>
          {subtitle && (
            <span className="hidden sm:inline text-[11px] text-[var(--text-muted)] truncate">
              {subtitle}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {headerRight}
          <div className="flex items-center border-l border-[var(--border)] pl-1.5 gap-0.5">
            <button
              type="button"
              onClick={() => movePanel(moduleId, id, 'up')}
              disabled={!canMoveUp}
              title="Move panel up"
              aria-label={`Move ${title} up`}
              className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => movePanel(moduleId, id, 'down')}
              disabled={!canMoveDown}
              title="Move panel down"
              aria-label={`Move ${title} down`}
              className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => toggleWide(id)}
              title={isWide ? 'Compact width' : 'Expand full width'}
              aria-label={isWide ? `Shrink ${title}` : `Expand ${title} width`}
              className="hidden xl:inline-flex p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--cyan-hyperiv)]"
            >
              {isWide ? (
                <Minimize2 className="h-3 w-3" />
              ) : (
                <Maximize2 className="h-3 w-3" />
              )}
            </button>
          </div>
        </div>
      </header>

      {collapsed ? (
        <div className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[var(--bg-base)]/40">
          <div className="flex items-center gap-2 text-[var(--text-muted)]">
            <span className="font-mono-num uppercase text-[10px] border border-[var(--border)] px-1.5 py-0.5 rounded">
              {critical ? 'CRITICAL STRIP' : 'COLLAPSED'}
            </span>
            {statusStrip ?? <span>Panel minimized — click chevron to restore.</span>}
          </div>
          <button
            type="button"
            onClick={() => toggleCollapsed(id)}
            className="text-[11px] text-[var(--cyan-hyperiv)] hover:underline"
          >
            Restore
          </button>
        </div>
      ) : (
        <div className="p-3 min-w-0">{children}</div>
      )}
    </section>
  );
}
