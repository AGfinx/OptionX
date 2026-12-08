/**
 * Client-side persistence for chart drawings.
 *
 * Drawings are keyed by chart instance: account + instrument + timeframe so
 * they restore when returning to the same chart. Stored in localStorage (read
 * only, never sent to the exchange or order API). Undo/redo is kept in memory
 * for the lifetime of the store.
 */

import { create } from 'zustand';
import type { ChartDrawing, DrawingToolMode } from '@/lib/charts/drawings';

const STORAGE_PREFIX = 'optionx.chart-drawings.';
const HISTORY_LIMIT = 50;

function storageKey(chartId: string): string {
  return `${STORAGE_PREFIX}${chartId}`;
}

export function savedChartIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const keys = Object.keys(window.localStorage).filter((k) =>
      k.startsWith(STORAGE_PREFIX)
    );
    return keys.map((k) => k.slice(STORAGE_PREFIX.length));
  } catch {
    return [];
  }
}

function loadDrawings(chartId: string): ChartDrawing[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey(chartId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChartDrawing[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDrawings(chartId: string, drawings: ChartDrawing[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(chartId), JSON.stringify(drawings));
  } catch {
    // Ignore quota / restricted-mode errors
  }
}

export type DrawingStore = {
  chartId: string;
  drawings: ChartDrawing[];
  selectedId: string | null;
  activeTool: DrawingToolMode;
  // Styling applied to newly created drawings
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  fillColor: string;
  text: string;
  // Undo / redo stacks (array of drawing snapshots)
  undoStack: ChartDrawing[][];
  redoStack: ChartDrawing[][];

  setChartId: (chartId: string) => void;
  setDrawings: (drawings: ChartDrawing[]) => void;
  addDrawing: (drawing: ChartDrawing) => void;
  updateDrawing: (id: string, patch: Partial<ChartDrawing>) => void;
  deleteDrawing: (id: string) => void;
  clearDrawings: () => void;
  selectDrawing: (id: string | null) => void;
  setActiveTool: (tool: DrawingToolMode) => void;
  setDrawingStyle: (patch: {
    color?: string;
    lineWidth?: number;
    lineStyle?: 'solid' | 'dashed' | 'dotted';
    fillColor?: string;
    text?: string;
  }) => void;
  moveAnchor: (id: string, anchorIndex: number, anchor: { time?: number; price?: number }) => void;
  moveDrawing: (id: string, deltaTime: number, deltaPrice: number) => void;
  undo: () => void;
  redo: () => void;
  pushHistory: () => void;
};

const DEFAULT_LINE_WIDTH = 2;

export const useDrawingStore = create<DrawingStore>((set, get) => ({
  chartId: '',
  drawings: [],
  selectedId: null,
  activeTool: 'cursor',
  color: '#00E5FF',
  lineWidth: DEFAULT_LINE_WIDTH,
  lineStyle: 'solid',
  fillColor: 'rgba(0, 229, 255, 0.12)',
  text: '',
  undoStack: [],
  redoStack: [],

  setChartId: (chartId) => {
    const drawings = loadDrawings(chartId);
    set({
      chartId,
      drawings,
      selectedId: null,
      undoStack: [],
      redoStack: [],
    });
  },

  setDrawings: (drawings) => {
    const { chartId } = get();
    set({ drawings });
    saveDrawings(chartId, drawings);
  },

  pushHistory: () => {
    const state = get();
    const next = [...state.undoStack, state.drawings].slice(-HISTORY_LIMIT);
    set({ undoStack: next, redoStack: [] });
  },

  addDrawing: (drawing) => {
    const state = get();
    state.pushHistory();
    const next = [...state.drawings, { ...drawing, selected: false }];
    const { chartId } = state;
    set({ drawings: next, selectedId: drawing.id });
    saveDrawings(chartId, next);
  },

  updateDrawing: (id, patch) => {
    const state = get();
    state.pushHistory();
    const next = state.drawings.map((d) =>
      d.id === id ? { ...d, ...patch } : d
    );
    const { chartId } = state;
    set({ drawings: next });
    saveDrawings(chartId, next);
  },

  deleteDrawing: (id) => {
    const state = get();
    state.pushHistory();
    const next = state.drawings.filter((d) => d.id !== id);
    const { chartId } = state;
    set({
      drawings: next,
      selectedId: state.selectedId === id ? null : state.selectedId,
    });
    saveDrawings(chartId, next);
  },

  clearDrawings: () => {
    const state = get();
    if (state.drawings.length === 0 && state.selectedId === null) return;
    state.pushHistory();
    const { chartId } = state;
    set({ drawings: [], selectedId: null });
    saveDrawings(chartId, []);
  },

  selectDrawing: (id) => set({ selectedId: id }),

  setActiveTool: (tool) => {
    // Selecting a drawing only makes sense under cursor/eraser tools.
    if (tool === 'cursor' || tool === 'eraser') {
      set({ activeTool: tool });
    } else {
      // Switching to a creation tool clears selection until a new drawing exists.
      set({ activeTool: tool, selectedId: null });
    }
  },

  setDrawingStyle: (patch) =>
    set((state) => ({
      color: patch.color ?? state.color,
      lineWidth: patch.lineWidth ?? state.lineWidth,
      lineStyle: patch.lineStyle ?? state.lineStyle,
      fillColor: patch.fillColor ?? state.fillColor,
      text: patch.text ?? state.text,
    })),

  moveAnchor: (id, anchorIndex, patch) => {
    const state = get();
    state.pushHistory();
    const next = state.drawings.map((d) => {
      if (d.id !== id) return d;
      const anchors = [...d.anchors];
      const cur = anchors[anchorIndex];
      if (!cur) return d;
      anchors[anchorIndex] = {
        time: patch.time ?? cur.time,
        price: patch.price ?? cur.price,
      };
      return { ...d, anchors };
    });
    const { chartId } = state;
    set({ drawings: next });
    saveDrawings(chartId, next);
  },

  moveDrawing: (id, deltaTime, deltaPrice) => {
    const state = get();
    state.pushHistory();
    const next = state.drawings.map((d) => {
      if (d.id !== id) return d;
      return {
        ...d,
        anchors: d.anchors.map((a) => ({
          time: a.time + deltaTime,
          price: a.price + deltaPrice,
        })),
      };
    });
    const { chartId } = state;
    set({ drawings: next });
    saveDrawings(chartId, next);
  },

  undo: () => {
    const state = get();
    const prev = state.undoStack[state.undoStack.length - 1];
    if (!prev) return;
    const nextUndo = state.undoStack.slice(0, -1);
    set({
      undoStack: nextUndo,
      redoStack: [...state.redoStack, state.drawings],
      drawings: prev,
      selectedId: null,
    });
    saveDrawings(state.chartId, prev);
  },

  redo: () => {
    const state = get();
    const next = state.redoStack[state.redoStack.length - 1];
    if (!next) return;
    const nextRedo = state.redoStack.slice(0, -1);
    set({
      redoStack: nextRedo,
      undoStack: [...state.undoStack, state.drawings],
      drawings: next,
      selectedId: null,
    });
    saveDrawings(state.chartId, next);
  },
}));
