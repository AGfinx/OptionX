'use client';

import React from 'react';
import { AlertTriangle, BarChart2 } from 'lucide-react';
import type { ChartFeedStatus } from '@/components/charts/ChartDataStatus';

export function ChartEmptyState({
  symbol,
  status,
  reason,
}: {
  symbol: string;
  status: ChartFeedStatus;
  reason: string;
}) {
  return (
    <div
      role="status"
      className="h-[320px] rounded border border-[var(--border)] bg-[var(--bg-base)] flex flex-col items-center justify-center p-4 text-center space-y-2"
    >
      {status === 'error' ? (
        <AlertTriangle className="h-6 w-6 text-[var(--red-risk)]" aria-hidden="true" />
      ) : (
        <BarChart2 className="h-6 w-6 text-[var(--text-muted)]" aria-hidden="true" />
      )}
      <div className="text-xs font-semibold font-mono-num text-[var(--text-primary)]">
        {symbol || 'No Contract Selected'} — {status.toUpperCase()}
      </div>
      <p className="text-[11px] text-[var(--text-muted)] max-w-md font-mono-num">
        {reason}
      </p>
    </div>
  );
}
