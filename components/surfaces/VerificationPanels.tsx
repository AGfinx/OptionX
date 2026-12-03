'use client';

import React, { useState } from 'react';
import type { SurfaceGridData } from '@/lib/schemas/cockpit';
import { StatusBadge } from '@/components/primitives/StatusBadge';

export function VerificationPanels({ grid }: { grid: SurfaceGridData }) {
  const [hoveredBin, setHoveredBin] = useState<SurfaceGridData['residualBins'][number] | null>(
    null
  );

  // 1. Calendar spread arbitrage check
  const hasCalendarViolation = grid.calendarSeries.some((s) => s.hasViolation);
  const maxVar = Math.max(
    0.05,
    ...grid.calendarSeries.flatMap((s) => s.points.map((p) => p.totalVariance))
  );

  // 2. Butterfly arbitrage density check
  const hasButterflyViolation = grid.butterflyDensity.some((s) => s.hasViolation);
  const allDensities = grid.butterflyDensity.flatMap((s) => s.points.map((p) => p.density));
  const minD = Math.min(-0.05, ...allDensities);
  const maxD = Math.max(1.0, ...allDensities);
  const spanD = Math.max(maxD - minD, 0.2);

  const calColors = ['#00E5FF', '#00C853', '#E6EDF3', '#FFB300', '#7C4DFF'];
  const butColors = ['#00E5FF', '#00C853', '#FFB300'];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
      {/* 1. Calendar Spread Arbitrage */}
      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              1. Calendar Spread Arbitrage
            </h3>
            <p className="text-[10px] text-[var(--text-muted)]">
              Total variance w(k,t) = sigma²·t vs maturity t
            </p>
          </div>
          <StatusBadge
            label={hasCalendarViolation ? 'CROSSING' : 'MONOTONIC'}
            tone={hasCalendarViolation ? 'breach' : 'normal'}
            compact
          />
        </div>

        <svg
          viewBox="0 0 320 155"
          className="w-full h-36"
          role="img"
          aria-label={`Calendar spread total variance chart. Status: ${hasCalendarViolation ? 'Violation detected' : 'Monotonic growth verified'}.`}
        >
          <line x1="34" y1="130" x2="305" y2="130" stroke="#30363D" strokeWidth="1" />
          <line x1="34" y1="14" x2="34" y2="130" stroke="#30363D" strokeWidth="1" />
          {grid.calendarSeries.map((series, idx) => {
            const pts = series.points
              .map((p, i) => {
                const x = 34 + (i / Math.max(series.points.length - 1, 1)) * 265;
                const y = 130 - (p.totalVariance / maxVar) * 110;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ');
            return (
              <polyline
                key={series.label}
                fill="none"
                stroke={calColors[idx % calColors.length]}
                strokeWidth="1.6"
                points={pts}
              />
            );
          })}
          <text x="34" y="147" fill="#8B949E" fontSize="9" fontFamily="monospace">
            t=min
          </text>
          <text x="270" y="147" fill="#8B949E" fontSize="9" fontFamily="monospace">
            t=max
          </text>
        </svg>

        <div className="flex flex-wrap gap-2 text-[10px] font-mono-num">
          {grid.calendarSeries.map((s, idx) => (
            <span key={s.label} style={{ color: calColors[idx % calColors.length] }}>
              {s.label}
            </span>
          ))}
        </div>
      </div>

      {/* 2. Butterfly Arbitrage Density */}
      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              2. Butterfly Arbitrage Density
            </h3>
            <p className="text-[10px] text-[var(--text-muted)]">
              Risk-neutral density g(k); negative = arbitrage violation
            </p>
          </div>
          <StatusBadge
            label={hasButterflyViolation ? 'NEGATIVE DENSITY' : 'DENSITY >= 0'}
            tone={hasButterflyViolation ? 'breach' : 'normal'}
            compact
          />
        </div>

        <svg
          viewBox="0 0 320 155"
          className="w-full h-36"
          role="img"
          aria-label={`Butterfly arbitrage risk-neutral density chart. Status: ${hasButterflyViolation ? 'Negative density violation' : 'All densities non-negative'}.`}
        >
          {(() => {
            const zeroY = 130 - ((0 - minD) / spanD) * 112;
            return (
              <>
                <rect
                  x="34"
                  y={zeroY}
                  width="270"
                  height={Math.max(0, 130 - zeroY)}
                  fill="rgba(255, 23, 68, 0.14)"
                />
                <line
                  x1="34"
                  y1={zeroY}
                  x2="304"
                  y2={zeroY}
                  stroke="#FF1744"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              </>
            );
          })()}
          <line x1="34" y1="14" x2="34" y2="130" stroke="#30363D" strokeWidth="1" />
          {grid.butterflyDensity.map((slice, idx) => {
            const pts = slice.points
              .map((p, i) => {
                const x = 34 + (i / Math.max(slice.points.length - 1, 1)) * 265;
                const y = 130 - ((p.density - minD) / spanD) * 112;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ');
            return (
              <polyline
                key={slice.maturityLabel}
                fill="none"
                stroke={slice.hasViolation ? '#FF1744' : butColors[idx % butColors.length]}
                strokeWidth="1.7"
                points={pts}
              />
            );
          })}
          <text x="34" y="147" fill="#8B949E" fontSize="9" fontFamily="monospace">
            k=-0.35
          </text>
          <text x="155" y="147" fill="#8B949E" fontSize="9" fontFamily="monospace">
            k=0
          </text>
          <text x="266" y="147" fill="#8B949E" fontSize="9" fontFamily="monospace">
            k=+0.35
          </text>
        </svg>

        <div className="flex flex-wrap gap-2 text-[10px] font-mono-num">
          {grid.butterflyDensity.map((s, idx) => (
            <span
              key={s.maturityLabel}
              style={{
                color: s.hasViolation ? '#FF1744' : butColors[idx % butColors.length],
              }}
            >
              {s.maturityLabel} (min {s.minDensity.toFixed(2)})
            </span>
          ))}
        </div>
      </div>

      {/* 3. Residual MAE Heatmap */}
      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              3. Residual MAE Heatmap
            </h3>
            <p className="text-[10px] text-[var(--text-muted)]">
              Vol-point MAE across moneyness-maturity bins
            </p>
          </div>
          <span className="font-mono-num text-[10px] text-[var(--cyan-hyperiv)]">
            {hoveredBin
              ? `${hoveredBin.tLabel} · ${hoveredBin.kLabel}: ${hoveredBin.maeVolPts.toFixed(2)}v`
              : 'Hover/focus bin'}
          </span>
        </div>

        <div className="grid grid-cols-6 gap-1 font-mono-num text-[10px]">
          {grid.residualBins.map((bin) => {
            const intensity = Math.min(1, bin.maeVolPts / 1.6);
            const bg =
              bin.maeVolPts < 0.8
                ? `rgba(0, 200, 83, ${0.18 + intensity * 0.25})`
                : bin.maeVolPts < 1.25
                  ? `rgba(0, 229, 255, ${0.18 + intensity * 0.3})`
                  : `rgba(255, 179, 0, ${0.24 + intensity * 0.35})`;
            return (
              <button
                key={`${bin.tIndex}-${bin.kIndex}`}
                type="button"
                onMouseEnter={() => setHoveredBin(bin)}
                onFocus={() => setHoveredBin(bin)}
                title={`${bin.tLabel} | k ${bin.kLabel} | MAE ${bin.maeVolPts}v (${bin.sampleCount} samples)`}
                style={{ backgroundColor: bg }}
                className="rounded border border-[var(--border-subtle)] py-2 text-center text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)]"
              >
                {bin.maeVolPts.toFixed(2)}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] font-mono-num">
          <span>Bins: &lt;-0.25 to &gt;+0.25</span>
          <span>Target MAE &lt; 1.60v</span>
        </div>
      </div>
    </div>
  );
}
