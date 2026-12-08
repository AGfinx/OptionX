'use client';

import React from 'react';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Eraser,
  Layout,
  Minus,
  Move,
  Redo,
  Square,
  Target,
  Text,
  Trash2,
  TrendingUp,
  Undo,
  X,
} from 'lucide-react';
import type { DrawingToolMode } from '@/lib/charts/drawings';

type ChartDrawingToolsProps = {
  activeTool: DrawingToolMode;
  setActiveTool: (tool: DrawingToolMode) => void;
  selectedId: string | null;
  drawingsCount: number;
  onDeleteSelected: () => void;
  onClearAll: () => void;
  onUndo: () => void;
  onRedo: () => void;
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  onSetStyle: (patch: {
    color?: string;
    lineWidth?: number;
    lineStyle?: 'solid' | 'dashed' | 'dotted';
  }) => void;
};

const TOOLS: Array<{
  id: DrawingToolMode;
  label: string;
  shortcut?: string;
  icon: React.ElementType;
}> = [
  { id: 'cursor', label: 'Select', shortcut: 'V', icon: Move },
  { id: 'trend-line', label: 'Trend line', shortcut: 'T', icon: TrendingUp },
  { id: 'horizontal-line', label: 'Horizontal', shortcut: 'H', icon: Minus },
  { id: 'vertical-line', label: 'Vertical', shortcut: 'I', icon: ArrowUp },
  { id: 'ray', label: 'Ray', shortcut: 'R', icon: ArrowUpRight },
  { id: 'rectangle', label: 'Rectangle', shortcut: 'G', icon: Square },
  { id: 'fibonacci', label: 'Fibonacci', shortcut: 'F', icon: Target },
  {
    id: 'parallel-channel',
    label: 'Channel',
    shortcut: 'C',
    icon: Layout,
  },
  { id: 'text', label: 'Text', shortcut: 'A', icon: Text },
  { id: 'arrow', label: 'Arrow', shortcut: 'L', icon: ArrowRight },
];

function isCreationTool(tool: DrawingToolMode): boolean {
  return tool !== 'cursor' && tool !== 'eraser';
}

export function ChartDrawingTools({
  activeTool,
  setActiveTool,
  selectedId,
  drawingsCount,
  onDeleteSelected,
  onClearAll,
  onUndo,
  onRedo,
  color,
  lineWidth,
  lineStyle,
  onSetStyle,
}: ChartDrawingToolsProps) {
  const isActive = (id: DrawingToolMode) => activeTool === id;

  return (
    <div
      data-testid="optionx-drawing-toolbar"
      className="flex flex-wrap items-center gap-1.5 border border-[var(--border-subtle)] rounded bg-[var(--bg-panel)] p-1.5 shadow-sm"
      role="toolbar"
      aria-label="Chart drawing tools"
    >
      {/* Tools */}
      <div className="flex flex-wrap items-center gap-1 small-tools" role="group" aria-label="Drawing tool">
        {TOOLS.map((tool) => {
          const active = isActive(tool.id);
          return (
            <button
              key={tool.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setActiveTool(tool.id)}
              title={`${tool.label}${tool.shortcut ? ` (${tool.shortcut})` : ''}${
                active ? ' — active' : ''
              }`}
              aria-label={tool.label}
              data-testid={`optionx-drawing-tool-${tool.id}`}
              className={`rounded border px-1.5 py-1.5 text-xs ${
                active
                  ? 'border-[var(--cyan-hyperiv)] bg-[var(--cyan-muted)] text-[var(--cyan-hyperiv)] shadow-sm'
                  : 'border-transparent bg-[var(--bg-base)] text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--text-primary)]'
              }`}
            >
              <tool.icon className="h-3 w-3" aria-hidden="true" />
            </button>
          );
        })}
      </div>

      <div className="h-3 w-px bg-[var(--border-subtle)] mx-0.5" aria-hidden="true" />

      {/* Eraser & actions */}
      <button
        type="button"
        onClick={() => setActiveTool('eraser')}
        aria-pressed={activeTool === 'eraser'}
        title="Eraser — click a drawing to delete it (E)"
        aria-label="Eraser"
        data-testid="optionx-drawing-tool-eraser"
        className={`rounded border px-1.5 py-1.5 text-xs ${
          activeTool === 'eraser'
            ? 'border-[var(--red-risk)] bg-[var(--red-risk)]/10 text-[var(--red-risk)]'
            : 'border-transparent bg-[var(--bg-base)] text-[var(--text-muted)] hover:border-[var(--border)]'
        }`}
      >
        <Eraser className="h-3 w-3" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onDeleteSelected}
        disabled={selectedId === null}
        title="Delete selected drawing (Delete)"
        aria-label="Delete selected drawing"
        data-testid="optionx-drawing-delete-selected"
        className="rounded border px-1.5 py-1.5 text-xs text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--red-risk)] disabled:opacity-50 disabled:pointer-events-none"
      >
        <Trash2 className="h-3 w-3" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onClearAll}
        disabled={drawingsCount === 0}
        title="Clear all drawings"
        aria-label="Clear all drawings"
        data-testid="optionx-drawing-clear-all"
        className="rounded border px-1.5 py-1.5 text-xs text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--red-risk)] disabled:opacity-50 disabled:pointer-events-none"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>

      <div className="h-3 w-px bg-[var(--border-subtle)] mx-0.5" aria-hidden="true" />

      <button
        type="button"
        onClick={onUndo}
        disabled={true}
        title="Undo (Ctrl/Cmd + Z)"
        aria-label="Undo"
        data-testid="optionx-drawing-undo"
        className="rounded border px-1.5 py-1.5 text-xs text-[var(--text-muted)] hover:border-[var(--border)]"
        aria-disabled="true"
      >
        <Undo className="h-3 w-3" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onRedo}
        disabled={true}
        title="Redo (Ctrl/Cmd + Shift + Z)"
        aria-label="Redo"
        data-testid="optionx-drawing-redo"
        className="rounded border px-1.5 py-1.5 text-xs text-[var(--text-muted)] hover:border-[var(--border)]"
        aria-disabled="true"
      >
        <Redo className="h-3 w-3" aria-hidden="true" />
      </button>

      <div className="h-3 w-px bg-[var(--border-subtle)] mx-0.5" aria-hidden="true" />

      {/* Style controls */}
      <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
        <label className="flex items-center gap-1 cursor-pointer" title="Drawing color">
          <input
            type="color"
            value={color}
            onChange={(e) =>
              onSetStyle({ color: e.currentTarget.value })
            }
            className="h-5 w-5 border-0 bg-transparent cursor-pointer p-0"
            aria-label="Drawing color"
          />
        </label>

        <label className="flex items-center gap-1 cursor-pointer" title="Line width">
          <input
            type="range"
            min="1"
            max="6"
            step="1"
            value={lineWidth}
            onChange={(e) =>
              onSetStyle({ lineWidth: Number(e.currentTarget.value) })
            }
            className="h-1.5 w-12 accent-[var(--cyan-hyperiv)] cursor-pointer"
            aria-label="Line width"
          />
          <span className="text-[9px] font-mono-num">{lineWidth}</span>
        </label>

        <label className="flex items-center gap-1 cursor-pointer" title="Line style">
          <select
            value={lineStyle}
            onChange={(e) =>
              onSetStyle({ lineStyle: e.currentTarget.value as 'solid' | 'dashed' | 'dotted' })
            }
            className="rounded border border-[var(--border)] bg-[var(--bg-base)] text-[9px] px-1 py-0.5 cursor-pointer"
            aria-label="Line style"
          >
            <option value="solid">Solid</option>
            <option value="dashed">Dashed</option>
            <option value="dotted">Dotted</option>
          </select>
        </label>
      </div>

      <div className="h-3 w-px bg-[var(--border-subtle)] mx-0.5" aria-hidden="true" />

      {isCreationTool(activeTool) && (
        <div className="flex items-center gap-1 text-[10px]">
          <span className="text-[var(--text-muted)]">Tip:</span>{' '}
          <span className="text-[var(--cyan-hyperiv)] font-mono-num">
            Click chart to place {activeTool.replace('-', ' ')}
          </span>
        </div>
      )}
    </div>
  );
}
