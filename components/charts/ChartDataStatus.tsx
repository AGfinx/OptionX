'use client';

import React from 'react';
import { StatusBadge } from '@/components/primitives/StatusBadge';
import { formatTimestampTime } from '@/lib/formatters';

export type ChartFeedStatus =
  | 'live'
  | 'stale'
  | 'reconnecting'
  | 'unavailable'
  | 'error';

export function ChartDataStatus({
  status,
  source,
  operatingModeLabel,
  lastUpdated,
  statusNote,
}: {
  status: ChartFeedStatus;
  source: string;
  operatingModeLabel: string;
  lastUpdated?: string;
  statusNote?: string;
}) {
  const tone =
    status === 'live'
      ? 'normal'
      : status === 'stale' || status === 'reconnecting'
        ? 'warning'
        : status === 'error'
          ? 'breach'
          : 'muted';

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge label={`FEED: ${status.toUpperCase()}`} tone={tone} compact />
        <StatusBadge label={`SRC: ${source}`} tone="cyan" compact />
        <StatusBadge label={operatingModeLabel} tone="muted" compact />
      </div>
      <div className="flex flex-wrap items-center gap-2 font-mono-num text-[10px] text-[var(--text-muted)]">
        {statusNote && <span>{statusNote}</span>}
        {lastUpdated && <span>Updated {formatTimestampTime(lastUpdated)}</span>}
      </div>
    </div>
  );
}
