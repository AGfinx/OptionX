/**
 * OptionX chart drawing tools data model & helpers.
 *
 * Drawings are stored in *chart coordinates* (time + price) so they remain
 * anchored to the same market point across resize, zoom, pan, fullscreen and
 * interval changes. Screen coordinates are derived on every render via the
 * Lightweight Charts time/price scale conversion APIs.
 */

export type DrawingType =
  | 'trend-line'
  | 'horizontal-line'
  | 'vertical-line'
  | 'ray'
  | 'rectangle'
  | 'fibonacci'
  | 'parallel-channel'
  | 'text'
  | 'arrow';

export type DrawingToolMode =
  | 'cursor'
  | 'eraser'
  | DrawingType;

export function isCreationTool(tool: DrawingToolMode): tool is DrawingType {
  return tool !== 'cursor' && tool !== 'eraser';
}

export type LineStyle = 'solid' | 'dashed' | 'dotted';

export type ChartAnchor = {
  time: number;
  price: number;
};

export type ChartDrawing = {
  id: string;
  type: DrawingType;
  anchors: ChartAnchor[];
  color: string;
  lineWidth: number;
  lineStyle: LineStyle;
  fillColor?: string;
  text?: string;
  visible: boolean;
  selected?: boolean;
};

export const DEFAULT_DRAWING_COLOR = '#00E5FF'; // OptionX cyan
const DEFAULT_FILL_COLOR = 'rgba(0, 229, 255, 0.12)';

const MIN_ANCHORS: Record<DrawingType, number> = {
  'trend-line': 2,
  'horizontal-line': 1,
  'vertical-line': 1,
  ray: 2,
  rectangle: 2,
  fibonacci: 2,
  'parallel-channel': 3,
  text: 1,
  arrow: 2,
};

const MAX_ANCHORS: Record<DrawingType, number> = {
  'trend-line': 2,
  'horizontal-line': 1,
  'vertical-line': 1,
  ray: 2,
  rectangle: 2,
  fibonacci: 2,
  'parallel-channel': 3,
  text: 1,
  arrow: 2,
};

export function minAnchorsFor(type: DrawingType): number {
  return MIN_ANCHORS[type];
}

export function maxAnchorsFor(type: DrawingType): number {
  return MAX_ANCHORS[type];
}

export function isComplete(type: DrawingType, anchors: ChartAnchor[]): boolean {
  return anchors.length >= minAnchorsFor(type);
}

export function defaultStyleFor() {
  return {
    color: DEFAULT_DRAWING_COLOR,
    lineWidth: 2,
    lineStyle: 'solid' as LineStyle,
    fillColor: DEFAULT_FILL_COLOR,
    text: '',
  } as const;
}

// Fibonacci retracement levels (0% .. 100%)
export const FIBONACCI_LEVELS: Array<{ label: string; ratio: number }> = [
  { label: '100%', ratio: 0 },
  { label: '78.6%', ratio: 0.786 },
  { label: '61.8%', ratio: 0.618 },
  { label: '50%', ratio: 0.5 },
  { label: '38.2%', ratio: 0.382 },
  { label: '23.6%', ratio: 0.236 },
  { label: '0%', ratio: 1 },
];

export function fibonacciPrices(p1: number, p2: number): number[] {
  return FIBONACCI_LEVELS.map(({ ratio }) => p1 + (p2 - p1) * ratio);
}

let drawingIdCounter = 0;

export function generateId(): string {
  drawingIdCounter += 1;
  return `draw-${Date.now().toString(36)}-${drawingIdCounter}`;
}

export function isTimeBased(value: number | string): value is number {
  return typeof value === 'number';
}

export function normalizeAnchor(
  time: number | string,
  price: number
): ChartAnchor {
  return {
    time: typeof time === 'number' ? time : Number(time) || 0,
    price: Number(price) || 0,
  };
}
