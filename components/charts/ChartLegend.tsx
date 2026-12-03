'use client';

import React from 'react';
import { formatDisplayTime } from '@/lib/charts/normalizeTime';

export type CrosshairLegendState = {
  timeUtc?: number;
  primaryValue?: number;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  changePct?: number;
  volume?: number;
  lineValues: Array<{ label: string; value: number; color: string }>;
};

export function ChartLegend({
  symbol,
  modeLabel,
  source,
  lastUpdated,
  crosshair,
  openInterest,
  volume24h,
  indicatorNotes,
}: {
  symbol: string;
  modeLabel: string;
  source: string;
  lastUpdated?: string;
  crosshair: CrosshairLegendState;
  openInterest?: number;
  volume24h?: number;
  indicatorNotes: string[];
}) {
  const isUp = (crosshair.changePct ?? 0) >= 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-base)] px-2.5 py-1.5 text-[11px] font-mono-num">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold text-[var(--cyan-hyperiv)]">{symbol}</span>
        <span className="text-[var(--text-muted)]">{modeLabel}</span>

        {crosshair.close !== undefined ? (
          <span className="flex items-center gap-2">
            <span>O {crosshair.open?.toFixed(2)}</span>
            <span>H {crosshair.high?.toFixed(2)}</span>
            <span>L {crosshair.low?.toFixed(2)}</span>
            <span className="font-semibold text-[var(--text-primary)]">
              C {crosshair.close.toFixed(2)}
            </span>
          </span>
        ) : crosshair.primaryValue !== undefined ? (
          <span className="font-semibold text-[var(--text-primary)]">
            Val {crosshair.primaryValue.toFixed(2)}
          </span>
        ) : null}

        {crosshair.changePct !== undefined && (
          <span
            className={
              isUp ? 'text-[var(--green-profit)]' : 'text-[var(--red-risk)]'
            }
          >
            {isUp ? '+' : ''}
            {crosshair.changePct.toFixed(2)}%
          </span>
        )}

        {crosshair.volume !== undefined && (
          <span className="text-[var(--text-muted)]">
            Vol {crosshair.volume.toFixed(2)}
          </span>
        )}

        {crosshair.lineValues.map((lv) => (
          <span key={lv.label} style={{ color: lv.color }}>
            {lv.label}: {lv.value.toFixed(2)}
          </span>
        ))}

        {openInterest !== undefined && (
          <span className="text-[var(--text-muted)]">OI {openInterest.toFixed(1)}</span>
        )}
        {volume24h !== undefined && (
          <span className="text-[var(--text-muted)]">24hV {volume24h.toFixed(1)}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-muted)]">
        {crosshair.timeUtc && <span>{formatDisplayTime(crosshair.timeUtc)}</span>}
        <span>Src: {source}</span>
        {lastUpdated && <span>{lastUpdated.slice(11, 19)}Z</span>}
        {indicatorNotes.map((note, idx) => (
          <span key={idx} className="text-[var(--amber-warning)]">
            {note}
          </span>
        ))}
      </div>
    </div>
  );
}
