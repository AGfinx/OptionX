'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  FileText,
  Layers,
  PauseCircle,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { evaluateHyperIvSigma } from '@/lib/calculations';
import {
  formatNumber,
  formatPct,
  formatSignedVolPts,
  formatTimestampTime,
  formatUsd,
} from '@/lib/formatters';
import {
  generateInstrumentHistory,
  generateLiquidityLadder,
} from '@/lib/mock/seedData';
import { useCockpitStore } from '@/state/useCockpitStore';
import { StatusBadge } from '@/components/primitives/StatusBadge';

type WorkbenchTab = 'chart' | 'slice' | 'ladder' | 'activity';

export function InstrumentWorkbench() {
  const router = useRouter();
  const [tab, setTab] = useState<WorkbenchTab>('chart');

  const selectedSymbol = useCockpitStore((s) => s.selectedSymbol);
  const straddles = useCockpitStore((s) => s.straddles);
  const references = useCockpitStore((s) => s.references);
  const surfaceConfig = useCockpitStore((s) => s.surfaceConfig);
  const hrAgent = useCockpitStore((s) => s.hrAgent);
  const opAgent = useCockpitStore((s) => s.opAgent);
  const auditEvents = useCockpitStore((s) => s.auditEvents);
  const layout = useCockpitStore((s) => s.layout);
  const updateChartSettings = useCockpitStore((s) => s.updateChartSettings);
  const openSimulatedAction = useCockpitStore((s) => s.openSimulatedAction);
  const triggerSimulatedDislocationAlert = useCockpitStore(
    (s) => s.triggerSimulatedDislocationAlert
  );

  const position = useMemo(
    () => straddles.find((s) => s.symbol === selectedSymbol) ?? straddles[0],
    [straddles, selectedSymbol]
  );

  const history = useMemo(
    () => (position ? generateInstrumentHistory(position, layout.chartRange) : []),
    [position, layout.chartRange]
  );

  const ladder = useMemo(
    () => (position ? generateLiquidityLadder(position) : []),
    [position]
  );

  const smileSlice = useMemo(() => {
    if (!position) return [];
    const ks = [-0.3, -0.2, -0.1, -0.05, 0, 0.05, 0.1, 0.2, 0.3];
    return ks.map((k) => ({
      k,
      sigma: evaluateHyperIvSigma(
        k,
        position.maturityYears,
        references,
        surfaceConfig.interpolation
      ),
    }));
  }, [position, references, surfaceConfig.interpolation]);

  if (!position) return null;

  const isReference = references.some((r) => r.symbol === position.symbol);

  const ivValues = history.map((h) => h.iv);
  const rvValues = history.map((h) => h.rv);
  const allVols = layout.showRvSeries ? [...ivValues, ...rvValues] : ivValues;
  const minV = Math.min(...allVols) - 0.01;
  const maxV = Math.max(...allVols) + 0.01;
  const spanV = Math.max(maxV - minV, 0.01);

  const toPoints = (vals: number[]) =>
    vals
      .map((v, i) => {
        const x = (i / Math.max(vals.length - 1, 1)) * 560 + 36;
        const norm = layout.normalizeSeries
          ? (v - (vals[0] ?? v)) * 6 + 0.5
          : (v - minV) / spanV;
        const y = 148 - Math.max(0.05, Math.min(0.95, norm)) * 128;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const instrumentHedges = hrAgent.hedgeExecutions.filter(
    (h) => h.instrument === position.symbol
  );
  const instrumentTrades = opAgent.tradeHistory.filter(
    (t) => t.symbol === position.symbol
  );
  const instrumentAudits = auditEvents.filter(
    (a) => a.symbol === position.symbol || a.symbol === 'ALL'
  );

  return (
    <div className="space-y-3">
      {/* Instrument Context Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--bg-base)] px-3 py-2">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div>
            <span className="text-[10px] uppercase text-[var(--text-muted)] block">
              Selected Instrument
            </span>
            <span className="font-mono-num font-semibold text-[var(--cyan-hyperiv)]">
              {position.symbol}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-[var(--text-muted)] block">
              HyperIV / Pred RV
            </span>
            <span className="font-mono-num text-[var(--text-primary)]">
              {formatPct(position.iv)} / {formatPct(position.predictedRv)}{' '}
              <span
                className={
                  position.ivRvSpread >= 0
                    ? 'text-[var(--green-profit)]'
                    : 'text-[var(--amber-warning)]'
                }
              >
                ({formatSignedVolPts(position.ivRvSpread)})
              </span>
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase text-[var(--text-muted)] block">
              Mark / Liquidity
            </span>
            <span className="font-mono-num text-[var(--text-primary)]">
              {formatUsd(position.markPriceUsd)} · Score {position.liquidityScore}/100
            </span>
          </div>
          <StatusBadge
            label={isReference ? '9-REF ANCHOR' : 'INTERPOLATED'}
            tone={isReference ? 'cyan' : 'muted'}
            compact
          />
        </div>

        {/* Action controls near motivating analysis */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              triggerSimulatedDislocationAlert(position.symbol);
              openSimulatedAction('INSPECT_SPREAD', position.symbol);
            }}
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] hover:border-[var(--cyan-hyperiv)]"
          >
            <SlidersHorizontal className="h-3 w-3 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
            <span>Inspect IV/RV spread</span>
          </button>
          <button
            type="button"
            onClick={() => openSimulatedAction('SIMULATE_HEDGE', position.symbol)}
            className="inline-flex items-center gap-1 rounded border border-[var(--cyan-hyperiv)]/50 bg-[var(--cyan-muted)] px-2 py-1 text-[11px] text-[var(--cyan-hyperiv)] hover:bg-[var(--cyan-hyperiv)]/25"
          >
            <Activity className="h-3 w-3" aria-hidden="true" />
            <span>Simulate hedge</span>
          </button>
          <button
            type="button"
            onClick={() => router.push('/risk')}
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] hover:border-[var(--amber-warning)]"
          >
            <ShieldAlert className="h-3 w-3 text-[var(--amber-warning)]" aria-hidden="true" />
            <span>Open stress test</span>
          </button>
          <button
            type="button"
            onClick={() => openSimulatedAction('PREPARE_RESEARCH_TICKET', position.symbol)}
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] hover:border-[var(--cyan-hyperiv)]"
          >
            <FileText className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
            <span>Prepare research ticket</span>
          </button>
          <button
            type="button"
            onClick={() => openSimulatedAction('PAUSE_SIMULATED_STRATEGY', position.symbol)}
            className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] hover:border-[var(--red-risk)]"
          >
            <PauseCircle className="h-3 w-3 text-[var(--amber-warning)]" aria-hidden="true" />
            <span>Pause simulated strategy</span>
          </button>
        </div>
      </div>

      {/* Tabs + Compact Chart Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Instrument Context Views">
          {(
            [
              { id: 'chart', label: 'IV / Price Chart' },
              { id: 'slice', label: 'Surface Slice' },
              { id: 'ladder', label: 'Volatility-Liquidity Ladder' },
              { id: 'activity', label: 'Hedge & Activity History' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded border px-2.5 py-1 text-[11px] ${
                tab === t.id
                  ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)] font-medium'
                  : 'border-[var(--border)] bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'chart' && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(['1H', '1D', '1W'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => updateChartSettings({ chartRange: r })}
                className={`rounded border px-1.5 py-0.5 font-mono-num ${
                  layout.chartRange === r
                    ? 'border-[var(--cyan-hyperiv)] text-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)]'
                    : 'border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                {r}
              </button>
            ))}
            <span className="border-l border-[var(--border)] pl-1.5 text-[var(--text-muted)]">
              Preset:
            </span>
            {(['Default', 'Surface', 'Residual', 'Stress'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  updateChartSettings({ chartPreset: p });
                  if (p === 'Surface') setTab('slice');
                  if (p === 'Stress') router.push('/risk');
                }}
                className={`rounded border px-1.5 py-0.5 ${
                  layout.chartPreset === p
                    ? 'border-[var(--cyan-hyperiv)] text-[var(--cyan-hyperiv)]'
                    : 'border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                {p}
              </button>
            ))}
            <label className="inline-flex items-center gap-1 ml-1 text-[var(--text-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={layout.showRvSeries}
                onChange={(e) => updateChartSettings({ showRvSeries: e.target.checked })}
                className="accent-[var(--cyan-hyperiv)]"
              />
              <span>RV</span>
            </label>
            <label className="inline-flex items-center gap-1 text-[var(--text-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={layout.normalizeSeries}
                onChange={(e) => updateChartSettings({ normalizeSeries: e.target.checked })}
                className="accent-[var(--cyan-hyperiv)]"
              />
              <span>Normalize</span>
            </label>
          </div>
        )}
      </div>

      {/* Tab Content */}
      {tab === 'chart' && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3">
          <div className="flex items-center justify-between text-[11px] mb-2">
            <span className="text-[var(--text-muted)]">
              {position.symbol} Implied vs Realized Volatility ({layout.chartRange}) —{' '}
              <span className="text-[var(--cyan-hyperiv)]">Cyan: IV</span>
              {layout.showRvSeries && (
                <span className="text-[var(--amber-warning)] ml-2">Amber: RV</span>
              )}
            </span>
            <span className="font-mono-num text-[var(--text-muted)]">
              Range {formatPct(minV, 1)} – {formatPct(maxV, 1)}
            </span>
          </div>
          <svg
            viewBox="0 0 610 170"
            className="w-full h-44"
            role="img"
            aria-label={`Volatility chart for ${position.symbol}. Current IV ${formatPct(position.iv)} vs RV ${formatPct(position.rv)}.`}
          >
            {[0, 1, 2, 3].map((idx) => {
              const y = 20 + idx * 42;
              const val = maxV - (idx / 3) * spanV;
              return (
                <g key={idx}>
                  <line x1="36" y1={y} x2="596" y2={y} stroke="#21262D" strokeWidth="1" />
                  <text x="4" y={y + 3} fill="#8B949E" fontSize="9" fontFamily="monospace">
                    {(val * 100).toFixed(0)}%
                  </text>
                </g>
              );
            })}
            <polyline
              fill="none"
              stroke="#00E5FF"
              strokeWidth="2"
              points={toPoints(ivValues)}
            />
            {layout.showRvSeries && (
              <polyline
                fill="none"
                stroke="#FFB300"
                strokeWidth="1.6"
                strokeDasharray="4 3"
                points={toPoints(rvValues)}
              />
            )}
            {history
              .filter((_, i) => i % 6 === 0 || i === history.length - 1)
              .map((pt, idx, arr) => {
                const origIdx = history.indexOf(pt);
                const x = (origIdx / Math.max(history.length - 1, 1)) * 560 + 36;
                return (
                  <text
                    key={`${pt.label}-${idx}`}
                    x={idx === arr.length - 1 ? x - 18 : x - 8}
                    y="165"
                    fill="#8B949E"
                    fontSize="9"
                    fontFamily="monospace"
                  >
                    {pt.label}
                  </text>
                );
              })}
          </svg>
        </div>
      )}

      {tab === 'slice' && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-[var(--cyan-hyperiv)]" aria-hidden="true" />
              <span>
                HyperIV Maturity Slice at t={position.maturityYears.toFixed(3)}y ({position.expiry})
              </span>
            </div>
            <button
              type="button"
              onClick={() => router.push('/hyperiv')}
              className="text-[var(--cyan-hyperiv)] hover:underline"
            >
              Open Full 3D Studio →
            </button>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-9 gap-1.5 text-center font-mono-num text-[11px]">
            {smileSlice.map((pt) => (
              <div
                key={pt.k}
                className={`rounded border p-1.5 ${
                  Math.abs(pt.k - position.logMoneyness) < 0.06
                    ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-panel)]'
                }`}
              >
                <div className="text-[10px] text-[var(--text-muted)]">
                  k={pt.k >= 0 ? '+' : ''}
                  {pt.k.toFixed(2)}
                </div>
                <div className="text-[var(--text-primary)] font-semibold">
                  {formatPct(pt.sigma, 1)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'ladder' && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-[var(--text-muted)]">
              Volatility-Liquidity Ladder — <strong>Market Context Only (Not Live Order Entry)</strong>
            </span>
            <div className="flex items-center gap-3 font-mono-num">
              <span>
                Midpoint: <strong className="text-[var(--text-primary)]">{formatUsd(position.markPriceUsd)}</strong>
              </span>
              <span>
                Spread: <strong className="text-[var(--amber-warning)]">{position.bidAskSpreadBps} bps</strong>
              </span>
              <span>
                Ref Status:{' '}
                <strong className="text-[var(--cyan-hyperiv)]">
                  {isReference ? '9-REF ANCHOR' : 'SECONDARY'}
                </strong>
              </span>
              <span>
                Liquidity: <strong className="text-[var(--green-profit)]">{position.liquidityScore}/100</strong>
              </span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-right font-mono-num text-[11px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-[10px] uppercase text-[var(--text-muted)]">
                  <th className="py-1 px-2 text-left">Lvl</th>
                  <th className="py-1 px-2">Bid Size</th>
                  <th className="py-1 px-2">Bid IV</th>
                  <th className="py-1 px-2">Bid ($)</th>
                  <th className="py-1 px-2">Ask ($)</th>
                  <th className="py-1 px-2">Ask IV</th>
                  <th className="py-1 px-2">Ask Size</th>
                </tr>
              </thead>
              <tbody>
                {ladder.map((row) => (
                  <tr key={row.level} className="border-b border-[var(--border-subtle)]">
                    <td className="py-1 px-2 text-left text-[var(--text-muted)]">L{row.level}</td>
                    <td className="py-1 px-2 text-[var(--green-profit)]">{row.bidSize}</td>
                    <td className="py-1 px-2 text-[var(--green-profit)]">{formatPct(row.bidVol, 2)}</td>
                    <td className="py-1 px-2 text-[var(--text-primary)]">{formatNumber(row.bidPrice, 2)}</td>
                    <td className="py-1 px-2 text-[var(--text-primary)]">{formatNumber(row.askPrice, 2)}</td>
                    <td className="py-1 px-2 text-[var(--red-risk)]">{formatPct(row.askVol, 2)}</td>
                    <td className="py-1 px-2 text-[var(--red-risk)]">{row.askSize}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'activity' && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg-base)] p-3 space-y-2 text-[11px]">
          <div className="text-[var(--text-muted)] uppercase text-[10px] font-semibold">
            Simulated Hedge &amp; Audit Activity for {position.symbol}
          </div>
          {instrumentHedges.length === 0 && instrumentTrades.length === 0 && instrumentAudits.length === 0 ? (
            <div className="text-[var(--text-muted)]">No simulated hedge events recorded yet for this instrument.</div>
          ) : (
            <div className="space-y-1.5">
              {instrumentHedges.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 font-mono-num"
                >
                  <span>
                    <strong className="text-[var(--cyan-hyperiv)]">[SIM HEDGE]</strong> {h.perpSymbol}{' '}
                    qty {h.hedgeQty >= 0 ? '+' : ''}
                    {h.hedgeQty} @ {formatNumber(h.execPrice, 1)} ({h.policy})
                  </span>
                  <span className="text-[var(--text-muted)]">
                    Delta {h.deltaBefore.toFixed(3)} → {h.deltaAfter.toFixed(3)} · {formatTimestampTime(h.timestamp)}
                  </span>
                </div>
              ))}
              {instrumentAudits.slice(0, 4).map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5"
                >
                  <span>
                    <strong className="text-[var(--amber-warning)] font-mono-num">[{a.category}]</strong>{' '}
                    {a.summary}
                  </span>
                  <span className="font-mono-num text-[var(--text-muted)]">
                    {formatTimestampTime(a.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
