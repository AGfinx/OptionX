'use client';

import React, { useState } from 'react';
import { Maximize2, Minimize2, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { ChartInterval, ChartMode } from '@/lib/schemas/cockpit';
import type { IndicatorId } from '@/components/charts/indicators';

const INTERVALS: ChartInterval[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

const MODE_OPTIONS: Array<{ id: ChartMode; label: string }> = [
  { id: 'price', label: 'Price' },
  { id: 'option-price', label: 'Option Price' },
  { id: 'implied-volatility', label: 'IV' },
  { id: 'iv-rv-spread', label: 'IV/RV' },
  { id: 'surface-slice', label: 'Surface Slice' },
];

const INDICATOR_OPTIONS: Array<{ id: IndicatorId; label: string }> = [
  { id: 'EMA_12', label: 'EMA 12' },
  { id: 'EMA_26', label: 'EMA 26' },
  { id: 'SMA_20', label: 'SMA 20' },
  { id: 'VWAP', label: 'VWAP' },
  { id: 'RSI_14', label: 'RSI 14' },
  { id: 'MACD_12_26_9', label: 'MACD 12/26/9' },
];

export function ChartToolbar({
  mode,
  interval,
  activeIndicators,
  showVolume,
  isFullscreen,
  onModeChange,
  onIntervalChange,
  onToggleIndicator,
  onToggleVolume,
  onResetView,
  onToggleFullscreen,
}: {
  mode: ChartMode;
  interval: ChartInterval;
  activeIndicators: IndicatorId[];
  showVolume: boolean;
  isFullscreen: boolean;
  onModeChange?: (mode: ChartMode) => void;
  onIntervalChange?: (interval: ChartInterval) => void;
  onToggleIndicator: (id: IndicatorId) => void;
  onToggleVolume: () => void;
  onResetView: () => void;
  onToggleFullscreen: () => void;
}) {
  const [indMenuOpen, setIndMenuOpen] = useState(false);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2 text-[11px]">
      {/* Mode Buttons */}
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Chart Mode">
        {MODE_OPTIONS.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onModeChange?.(m.id)}
            aria-pressed={mode === m.id}
            className={`rounded border px-2 py-0.5 ${
              mode === m.id
                ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)] font-semibold'
                : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Interval Buttons */}
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Chart Interval">
        {INTERVALS.map((iv) => (
          <button
            key={iv}
            type="button"
            onClick={() => onIntervalChange?.(iv)}
            aria-pressed={interval === iv}
            className={`rounded border px-1.5 py-0.5 font-mono-num ${
              interval === iv
                ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)] font-semibold'
                : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {iv}
          </button>
        ))}
      </div>

      {/* Indicators, Volume, Reset, Fullscreen */}
      <div className="flex flex-wrap items-center gap-1.5 relative">
        <button
          type="button"
          onClick={onToggleVolume}
          aria-pressed={showVolume}
          className={`rounded border px-2 py-0.5 ${
            showVolume
              ? 'border-[var(--cyan-hyperiv)]/60 bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)]'
              : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)]'
          }`}
        >
          Vol
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setIndMenuOpen((v) => !v)}
            aria-expanded={indMenuOpen}
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)]"
          >
            <SlidersHorizontal className="h-3 w-3 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <span>Indicators ({activeIndicators.length})</span>
          </button>

          {indMenuOpen && (
            <div
              role="menu"
              aria-label="Technical Indicators"
              className="absolute right-0 mt-1 z-30 w-48 rounded border border-[var(--border)] bg-[var(--bg-panel)] p-2 shadow-xl space-y-1"
            >
              {INDICATOR_OPTIONS.map((ind) => {
                const checked = activeIndicators.includes(ind.id);
                return (
                  <label
                    key={ind.id}
                    className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    <span>{ind.label}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleIndicator(ind.id)}
                      className="accent-[var(--cyan-hyperiv)]"
                    />
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onResetView}
          aria-label="Reset chart view"
          className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[var(--text-muted)] hover:text-[var(--cyan-hyperiv)]"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span>Reset</span>
        </button>

        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? 'Exit focus mode' : 'Enter focus mode'}
          className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-base)] px-2 py-0.5 text-[var(--text-muted)] hover:text-[var(--cyan-hyperiv)]"
        >
          {isFullscreen ? (
            <Minimize2 className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Maximize2 className="h-3 w-3" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}
