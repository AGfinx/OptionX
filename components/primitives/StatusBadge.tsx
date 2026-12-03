'use client';

import {
  AlertTriangle,
  CheckCircle2,
  OctagonX,
  PauseCircle,
  Radio,
  ShieldAlert,
} from 'lucide-react';
import React from 'react';

export type BadgeTone =
  | 'normal'
  | 'cyan'
  | 'warning'
  | 'breach'
  | 'halted'
  | 'muted';

const TONE_MAP: Record<BadgeTone, string> = {
  normal:
    'bg-[var(--green-muted)] text-[var(--green-profit)] border-[var(--green-profit)]/40',
  cyan:
    'bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)] border-[var(--cyan-hyperiv)]/40',
  warning:
    'bg-[var(--amber-muted)] text-[var(--amber-warning)] border-[var(--amber-warning)]/45',
  breach:
    'bg-[var(--red-muted)] text-[var(--red-risk)] border-[var(--red-risk)]/50',
  halted:
    'bg-[var(--red-risk)] text-white border-[var(--red-risk)] font-semibold',
  muted:
    'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border)]',
};

function renderIcon(tone: BadgeTone) {
  switch (tone) {
    case 'normal':
      return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'cyan':
      return <Radio className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'breach':
      return <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'halted':
      return <OctagonX className="h-3 w-3 shrink-0" aria-hidden="true" />;
    default:
      return <PauseCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
}

export function StatusBadge({
  label,
  tone = 'muted',
  compact = false,
  title,
}: {
  label: string;
  tone?: BadgeTone;
  compact?: boolean;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded border font-mono-num tracking-wide uppercase ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${TONE_MAP[tone]}`}
    >
      {renderIcon(tone)}
      <span>{label}</span>
    </span>
  );
}
