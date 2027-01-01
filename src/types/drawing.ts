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
export type HarmonicAnchors = Partial<Record<HarmonicPoint, ChartAnchor>>;
export const HARMONIC_POINTS: readonly HarmonicPoint[] = ['X', 'A', 'B', 'C', 'D'];
export type TwoAnchorKind = 'trendline' | 'fib_retracement' | 'fib_timezone' | 'fib_speed_fan' | 'measure';
export type AxisLineKind = 'horizontal_line' | 'vertical_line';
export type DrawingKind = TwoAnchorKind | AxisLineKind | 'harmonic_xabcd' | 'fib_channel';
/**
 * Harmonic tools pick a shape: `harmonic_w` starts X on a bar high and
 * alternates wick sides (the W profile), `harmonic_m` starts on a bar low.
 * Both produce the same stored `harmonic_xabcd` drawing.
 */
export type HarmonicToolKind = 'harmonic_w' | 'harmonic_m';
export type ToolId = 'select' | TwoAnchorKind | AxisLineKind | HarmonicToolKind | 'fib_channel';
/** Base trendline start (0), far-right point on the baseline (1), and channel-height point on the top line (2). */
export type FibChannelAnchors = [ChartAnchor, ChartAnchor, ChartAnchor];

interface DrawingBase {
  id: string;
  kind: DrawingKind;
  symbol: string;
  workspaceId: string;
  ownerId: string;
  schemaVersion: number;
  createdAt: number;
  updatedAt: number;
  /**
   * Per-drawing style overrides. Absent keys follow the active theme, so a
   * drawing created on the default look re-themes with the palette.
   */
  style?: DrawingStyle;
}

/**
 * User overrides set from the selection toolbar. Every key is optional;
 * `undefined` means "use the theme color for this".
 */
export interface DrawingStyle {
  /** Stroke color (lines, harmonic legs). */
  line?: string;
  /** Fill color (fib bands, harmonic triangles, measure box). */
  fill?: string;
  /** Label text color. */
  text?: string;
  /** Fill transparency, 0..1. */
  fillOpacity?: number;
  /** Overall drawing opacity, 0..1. Also seeds the next drawing's opacity. */
  opacity?: number;
  /** Stroke width, 1..4. */
  lineWidth?: number;
}

const COLOR_PATTERN = /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))$/;

/**
 * Validates a style object coming from storage, keeping only known, well-formed
 * keys so junk in a workspace file can never reach the canvas.
 */
export function parseDrawingStyle(value: unknown): DrawingStyle | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const source = value as Record<string, unknown>;
  const style: DrawingStyle = {};
  for (const key of ['line', 'fill', 'text'] as const) {
    if (typeof source[key] === 'string' && COLOR_PATTERN.test(source[key] as string)) style[key] = source[key] as string;
  }
  if (
    typeof source.fillOpacity === 'number' &&
    Number.isFinite(source.fillOpacity) &&
    source.fillOpacity >= 0 &&
    source.fillOpacity <= 1
  ) {
    style.fillOpacity = source.fillOpacity;
  }
  if (typeof source.opacity === 'number' && Number.isFinite(source.opacity) && source.opacity >= 0 && source.opacity <= 1) {
    style.opacity = source.opacity;
  }
  if (typeof source.lineWidth === 'number' && Number.isInteger(source.lineWidth) && source.lineWidth >= 1 && source.lineWidth <= 4) {
    style.lineWidth = source.lineWidth;
  }
  return Object.keys(style).length > 0 ? style : undefined;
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

/** Two anchors; fan rays radiate from anchor 0 at Fibonacci fractions of the anchor 0 -> 1 move. */
export interface FibSpeedFanDrawing extends DrawingBase {
  kind: 'fib_speed_fan';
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

/** Both chart coordinates are persisted, but only price affects a horizontal line's visible geometry. */
export interface HorizontalLineDrawing extends DrawingBase {
  kind: 'horizontal_line';
  anchor: ChartAnchor;
}

/** Both chart coordinates are persisted, but only time affects a vertical line's visible geometry. */
export interface VerticalLineDrawing extends DrawingBase {
  kind: 'vertical_line';
  anchor: ChartAnchor;
}

/** Anchor placement is progressive, so most points are usually missing while the pattern is being plotted. */
export interface HarmonicDrawing extends DrawingBase {
  kind: 'harmonic_xabcd';
  anchors: HarmonicAnchors;
}

export interface FibChannelDrawing extends DrawingBase {
  kind: 'fib_channel';
  anchors: FibChannelAnchors;
  levels: number[];
  extendLeft: boolean;
  extendRight: boolean;
}

export type TwoAnchorDrawing = TrendlineDrawing | FibRetracementDrawing | FibTimezoneDrawing | FibSpeedFanDrawing | MeasureDrawing;
export type AxisLineDrawing = HorizontalLineDrawing | VerticalLineDrawing;
export type Drawing = TwoAnchorDrawing | AxisLineDrawing | HarmonicDrawing | FibChannelDrawing;

export const TWO_ANCHOR_KINDS: readonly TwoAnchorKind[] = ['trendline', 'fib_retracement', 'fib_timezone', 'fib_speed_fan', 'measure'];
export const AXIS_LINE_KINDS: readonly AxisLineKind[] = ['horizontal_line', 'vertical_line'];
export const DEFAULT_FIB_LEVELS: readonly number[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const DEFAULT_FIB_CHANNEL_LEVELS: readonly number[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];
/** Fibonacci bar counts used for time zone projections, starting at 0 on the first anchor and 1 on the second. */
export const FIB_TIMEZONE_STEPS: readonly number[] = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987];

export function isTwoAnchorTool(tool: ToolId): tool is TwoAnchorKind {
  return (TWO_ANCHOR_KINDS as readonly string[]).includes(tool);
}

export function isTwoAnchor(drawing: Drawing): drawing is TwoAnchorDrawing {
  return (TWO_ANCHOR_KINDS as readonly string[]).includes(drawing.kind);
}

export function isAxisLineTool(tool: ToolId): tool is AxisLineKind {
  return (AXIS_LINE_KINDS as readonly string[]).includes(tool);
}

export function isAxisLine(drawing: Drawing): drawing is AxisLineDrawing {
  return drawing.kind === 'horizontal_line' || drawing.kind === 'vertical_line';
}

export function isHarmonic(drawing: Drawing): drawing is HarmonicDrawing {
  return drawing.kind === 'harmonic_xabcd';
}

export function isHarmonicTool(tool: ToolId): tool is HarmonicToolKind {
  return tool === 'harmonic_w' || tool === 'harmonic_m';
}

export function isFibChannel(drawing: Drawing): drawing is FibChannelDrawing {
  return drawing.kind === 'fib_channel';
}

export function isFibChannelTool(tool: ToolId): tool is 'fib_channel' {
  return tool === 'fib_channel';
}

/** Which end of the bar each point anchors to, per shape: W alternates from the high, M from the low. */
const WICK_SIDES: Record<HarmonicToolKind, readonly ('high' | 'low')[]> = {
  harmonic_w: ['high', 'low', 'high', 'low', 'high'],
  harmonic_m: ['low', 'high', 'low', 'high', 'low'],
};

/** The wick side (bar high or low) the point at `index` anchors to for `shape`. */
export function harmonicWickSide(shape: HarmonicToolKind, index: number): 'high' | 'low' {
  const sides = WICK_SIDES[shape];
  return sides[Math.max(0, Math.min(index, sides.length - 1))];
}

export interface DrawingScope {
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
    case 'fib_speed_fan':
      return { ...base, id: crypto.randomUUID(), kind, anchors, levels: [...DEFAULT_FIB_LEVELS] };
    case 'fib_timezone':
    case 'measure':
      return { ...base, id: crypto.randomUUID(), kind, anchors };
  }
}

export function createAxisLineDrawing(
  kind: AxisLineKind,
  anchor: ChartAnchor,
  scope: DrawingScope,
  now: number = Date.now(),
): AxisLineDrawing {
  const base = { ...scope, schemaVersion: DRAWING_SCHEMA_VERSION, createdAt: now, updatedAt: now };
  const id = crypto.randomUUID();
  const copy = { ...anchor };
  return kind === 'horizontal_line'
    ? { ...base, id, kind, anchor: copy }
    : { ...base, id, kind, anchor: copy };
}

export function createHarmonicDrawing(
  anchors: HarmonicAnchors,
  scope: DrawingScope,
  now: number = Date.now(),
): HarmonicDrawing {
  const copy: HarmonicAnchors = {};
  for (const point of HARMONIC_POINTS) {
    const anchor = anchors[point];
    if (anchor !== undefined) copy[point] = { ...anchor };
  }
  return {
    ...scope,
    schemaVersion: DRAWING_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    id: crypto.randomUUID(),
    kind: 'harmonic_xabcd',
    anchors: copy,
  };
}

export function createFibChannelDrawing(
  anchors: FibChannelAnchors,
  scope: DrawingScope,
  now: number = Date.now(),
): FibChannelDrawing {
  return {
    ...scope,
    schemaVersion: DRAWING_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    id: crypto.randomUUID(),
    kind: 'fib_channel',
    anchors: anchors.map((anchor) => ({ ...anchor })) as FibChannelAnchors,
    levels: [...DEFAULT_FIB_CHANNEL_LEVELS],
    extendLeft: false,
    extendRight: true,
  };
}

/**
 * An independent copy for pasting: a new identity and timestamps, owned by the
 * scope it is pasted into, moved `offsetSeconds` along the time axis.
 */
export function cloneDrawing(
  source: Drawing,
  scope: DrawingScope,
  offsetSeconds: number,
  now: number = Date.now(),
): Drawing {
  const base = { ...scope, schemaVersion: DRAWING_SCHEMA_VERSION, createdAt: now, updatedAt: now };
  const moved = (anchor: ChartAnchor): ChartAnchor => ({
    time: (Number(anchor.time) + offsetSeconds) as UTCTimestamp,
    price: anchor.price,
  });

  if (isTwoAnchor(source)) {
    return { ...source, ...base, id: crypto.randomUUID(), anchors: [moved(source.anchors[0]), moved(source.anchors[1])] };
  }
  if (isAxisLine(source)) {
    // Moving the hidden coordinate keeps paste/duplicate consistent without changing the line's visible axis value.
    return { ...source, ...base, id: crypto.randomUUID(), anchor: moved(source.anchor) };
  }
  if (isFibChannel(source)) {
    return { ...source, ...base, id: crypto.randomUUID(), anchors: source.anchors.map(moved) as FibChannelAnchors };
  }
  const anchors: HarmonicDrawing['anchors'] = {};
  for (const [point, anchor] of Object.entries(source.anchors) as [HarmonicPoint, ChartAnchor | undefined][]) {
    if (anchor !== undefined) anchors[point] = moved(anchor);
  }
  return { ...source, ...base, id: crypto.randomUUID(), anchors };
}
