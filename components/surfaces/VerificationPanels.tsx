'use client';

import React, { useState } from 'react';
import type { SurfaceGridData } from '@/lib/schemas/cockpit';
import { StatusBadge } from '@/components/primitives/StatusBadge';

export function VerificationPanels({ grid }: { grid: SurfaceGridData }) {
  const [hoveredBin, setHoveredBin] = useState<SurfaceGridData['coverageBins'][number] | null>(
    null
  );

  const hasCalendarViolation = grid.calendarSeries.some((s) => s.hasViolation);
  const maxVar = Math.max(
    0.05,
    ...grid.calendarSeries.flatMap((s) => s.points.map((p) => p.totalVariance))
  );
  const maxT = Math.max(
    0.1,
    ...grid.calendarSeries.flatMap((s) => s.points.map((p) => p.t))
  );

  const calColors = ['#00E5FF', '#00C853', '#E6EDF3', '#FFB300', '#7C4DFF'];

  const bf = grid.butterflyDensity;
  const bfDensities = bf.points.map((p) => p.density);
  const minD = bfDensities.length ? Math.min(-0.02, ...bfDensities) : -0.05;
  const maxD = bfDensities.length ? Math.max(0.5, ...bfDensities) : 1.0;
  const spanD = Math.max(maxD - minD, 0.1);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
      {/* 1. Calendar Total Variance (Real Matched Observations Only) */}
      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              1. Calendar Total Variance (Approx)
            </h3>
            <p className="text-[10px] text-[var(--text-muted)]">
              w(k,t) = IV(k,t)²·t from matched Deribit expiries only
            </p>
          </div>
          <StatusBadge
            label={
              grid.calendarSeries.length === 0
                ? 'INSUFFICIENT'
                : hasCalendarViolation
                  ? 'CROSSING'
                  : 'MONOTONIC'
            }
            tone={
              grid.calendarSeries.length === 0
                ? 'muted'
                : hasCalendarViolation
                  ? 'breach'
                  : 'normal'
            }
            compact
          />
        </div>

        {grid.calendarSeries.length === 0 ? (
          <div className="h-36 flex items-center justify-center text-[11px] text-[var(--text-muted)] font-mono-num">
            Insufficient matched observations across maturities.
          </div>
        ) : (
          <svg
            viewBox="0 0 320 155"
            className="w-full h-36"
            role="img"
            aria-label="Real Deribit calendar total variance check"
          >
            <line x1="34" y1="130" x2="305" y2="130" stroke="#30363D" strokeWidth="1" />
            <line x1="34" y1="14" x2="34" y2="130" stroke="#30363D" strokeWidth="1" />
            {grid.calendarSeries.map((series, idx) => {
              const pts = series.points
                .map((p) => {
                  const x = 34 + (p.t / maxT) * 265;
                  const y = 130 - (p.totalVariance / maxVar) * 110;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');
              return (
                <polyline
                  key={series.kBucketLabel}
                  fill="none"
                  stroke={calColors[idx % calColors.length]}
                  strokeWidth="1.6"
                  points={pts}
                />
              );
            })}
          </svg>
        )}

        <div className="flex flex-wrap gap-2 text-[10px] font-mono-num">
          {grid.calendarSeries.map((s, idx) => (
            <span key={s.kBucketLabel} style={{ color: calColors[idx % calColors.length] }}>
              {s.kBucketLabel} ({s.points.length})
            </span>
          ))}
        </div>
      </div>

      {/* 2. Approximate Butterfly Strike Density */}
      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              2. Butterfly Check (Approx Market Surface)
            </h3>
            <p className="text-[10px] text-[var(--text-muted)]">
              {bf.expiry
                ? `Common expiry ${bf.expiry} (${bf.points.length} strikes); heuristic only`
                : 'Requires common expiry with >= 5 real call strikes'}
            </p>
          </div>
          <StatusBadge
            label={
              bf.points.length === 0
                ? 'UNAVAILABLE'
                : bf.hasViolation
                  ? 'NEGATIVE DENSITY'
                  : 'DENSITY >= 0'
            }
            tone={
              bf.points.length === 0
                ? 'muted'
                : bf.hasViolation
                  ? 'breach'
                  : 'normal'
            }
            compact
          />
        </div>

        {bf.points.length === 0 ? (
          <div className="h-36 flex items-center justify-center text-[11px] text-[var(--text-muted)] font-mono-num text-center px-2">
            {bf.reason ?? 'Insufficient real common-expiry strikes'}
          </div>
        ) : (
          <svg
            viewBox="0 0 320 155"
            className="w-full h-36"
            role="img"
            aria-label="Approximate butterfly density check from common-expiry Deribit call strikes"
          >
            {(() => {
              const zeroY = 130 - ((0 - minD) / spanD) * 112;
              return (
                <line
                  x1="34"
                  y1={zeroY}
                  x2="304"
                  y2={zeroY}
                  stroke="#FF1744"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              );
            })()}
            <line x1="34" y1="14" x2="34" y2="130" stroke="#30363D" strokeWidth="1" />
            <polyline
              fill="none"
              stroke={bf.hasViolation ? '#FF1744' : '#00E5FF'}
              strokeWidth="1.7"
              points={bf.points
                .map((p, i) => {
                  const x = 34 + (i / Math.max(bf.points.length - 1, 1)) * 265;
                  const y = 130 - ((p.density - minD) / spanD) * 112;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ')}
            />
          </svg>
        )}

        <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
          Approx check only — sparse public quotes do not prove global no-arbitrage.
        </div>
      </div>

      {/* 3. Real Observation Coverage & Bid-Ask Spread Heatmap */}
      <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              3. Market Coverage &amp; Spread Heatmap
            </h3>
            <p className="text-[10px] text-[var(--text-muted)]">
              Count of live Deribit quotes per (k, t) bin (model MAE unavailable)
            </p>
          </div>
          <span className="font-mono-num text-[10px] text-[var(--cyan-hyperiv)]">
            {hoveredBin
              ? `${hoveredBin.tLabel} · ${hoveredBin.kLabel}: n=${hoveredBin.sampleCount}${
                  hoveredBin.avgSpreadBps !== null ? ` (${hoveredBin.avgSpreadBps}bps)` : ''
                }`
              : 'Hover/focus bin'}
          </span>
        </div>

        <div className="grid grid-cols-6 gap-1 font-mono-num text-[10px]">
          {grid.coverageBins.map((bin) => {
            const bg =
              bin.sampleCount === 0
                ? 'rgba(48, 54, 61, 0.25)'
                : bin.sampleCount >= 5
                  ? 'rgba(0, 200, 83, 0.28)'
                  : 'rgba(0, 229, 255, 0.22)';
            return (
              <button
                key={`${bin.tIndex}-${bin.kIndex}`}
                type="button"
                onMouseEnter={() => setHoveredBin(bin)}
                onFocus={() => setHoveredBin(bin)}
                title={`${bin.tLabel} | k ${bin.kLabel} | ${bin.sampleCount} quotes`}
                style={{ backgroundColor: bg }}
                className="rounded border border-[var(--border-subtle)] py-2 text-center text-[var(--text-primary)] hover:border-[var(--cyan-hyperiv)]"
              >
                {bin.sampleCount === 0 ? '--' : bin.sampleCount}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] font-mono-num">
          <span>Bins: &lt;-0.25 to &gt;+0.25</span>
          <span>-- = No public quote in bin</span>
        </div>
      </div>
    </div>
  );
}
