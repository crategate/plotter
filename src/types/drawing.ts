import type { UTCTimestamp } from 'lightweight-charts';

/** Bump when the serialized shape of any drawing changes. Repositories use it to migrate or discard old snapshots. */
export const DRAWING_SCHEMA_VERSION = 1;

/**
 * An anchor is stored in chart coordinates, never screen pixels, so drawings
 * survive pan, zoom, resize, and device pixel ratio changes.
 */
export interface ChartAnchor {
  time: UTCTimestamp;
  price: number;
}

export type AnchorPair = [ChartAnchor, ChartAnchor];
export type HarmonicPoint = 'X' | 'A' | 'B' | 'C' | 'D';
export type TwoAnchorKind = 'trendline' | 'fib_retracement' | 'fib_timezone' | 'measure';
export type DrawingKind = TwoAnchorKind | 'harmonic_xabcd';
/** `select` is the cursor tool. Every other id is a drawing tool. */
export type ToolId = 'select' | DrawingKind;

interface DrawingBase {
  id: string;
  kind: DrawingKind;
  symbol: string;
  workspaceId: string;
  ownerId: string;
  schemaVersion: number;
  createdAt: number;
  updatedAt: number;
}

export interface TrendlineDrawing extends DrawingBase {
  kind: 'trendline';
  anchors: AnchorPair;
  extendLeft: boolean;
  extendRight: boolean;
}

export interface FibRetracementDrawing extends DrawingBase {
  kind: 'fib_retracement';
  anchors: AnchorPair;
  levels: number[];
}

export interface FibTimezoneDrawing extends DrawingBase {
  kind: 'fib_timezone';
  anchors: AnchorPair;
}

export interface MeasureDrawing extends DrawingBase {
  kind: 'measure';
  anchors: AnchorPair;
}

/** Anchor placement is progressive, so most points are usually missing while the pattern is being plotted. */
export interface HarmonicDrawing extends DrawingBase {
  kind: 'harmonic_xabcd';
  anchors: Partial<Record<HarmonicPoint, ChartAnchor>>;
}

export type TwoAnchorDrawing = TrendlineDrawing | FibRetracementDrawing | FibTimezoneDrawing | MeasureDrawing;
export type Drawing = TwoAnchorDrawing | HarmonicDrawing;

export const TWO_ANCHOR_KINDS: readonly TwoAnchorKind[] = ['trendline', 'fib_retracement', 'fib_timezone', 'measure'];
export const DEFAULT_FIB_LEVELS: readonly number[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
/** Fibonacci bar counts used for time zone projections. */
export const FIB_TIMEZONE_STEPS: readonly number[] = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987];

export function isTwoAnchorTool(tool: ToolId): tool is TwoAnchorKind {
  return (TWO_ANCHOR_KINDS as readonly string[]).includes(tool);
}

export function isTwoAnchor(drawing: Drawing): drawing is TwoAnchorDrawing {
  return Array.isArray(drawing.anchors);
}

interface DrawingScope {
  symbol: string;
  workspaceId: string;
  ownerId: string;
}

export function createTwoAnchorDrawing(
  kind: TwoAnchorKind,
  anchors: AnchorPair,
  scope: DrawingScope,
  now: number = Date.now(),
): TwoAnchorDrawing {
  const base = { ...scope, schemaVersion: DRAWING_SCHEMA_VERSION, createdAt: now, updatedAt: now };
  switch (kind) {
    case 'trendline':
      return { ...base, id: crypto.randomUUID(), kind, anchors, extendLeft: false, extendRight: false };
    case 'fib_retracement':
      return { ...base, id: crypto.randomUUID(), kind, anchors, levels: [...DEFAULT_FIB_LEVELS] };
    case 'fib_timezone':
    case 'measure':
      return { ...base, id: crypto.randomUUID(), kind, anchors };
  }
}
