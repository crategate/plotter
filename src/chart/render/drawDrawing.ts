import { assistHarmonic } from '../../drawings/harmonics';
import {
  FIB_TIMEZONE_STEPS,
  HARMONIC_POINTS,
  type Drawing,
  type AxisLineDrawing,
  type FibChannelDrawing,
  type FibRetracementDrawing,
  type FibSpeedFanDrawing,
  type FibTimezoneDrawing,
  type HarmonicDrawing,
  type HarmonicAnchors,
  type HarmonicPoint,
  type MeasureDrawing,
  type TrendlineDrawing,
} from '../../types/drawing';
import type { DrawingColors } from '../../theme/palettes';
import { channelLevelLine, lineEndpoints, toPoint, type Point, type Projected } from './geometry';
import { timezoneXs } from './hitTest';
import type { Projector } from './projector';

const HANDLE_RADIUS = 5;
const LABEL_FONT = 'ui-sans-serif, system-ui, sans-serif';
/** Durations for the harmonic placement animations, in ms. Mirrored in DrawingsPrimitive. */
const PREVIEW_SLIDE_MS = 340;
const RATIO_FADE_MS = 600;
const LOCK_FLOURISH_MS = 600;
const CELEBRATE_MS = 750;
/** Fade duration for the placement preview's valid/invalid color change. Mirrored in DrawingsPrimitive. */
const VALIDITY_FADE_MS = 400;

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
/** Overshoots slightly past 1 then settles, for the lock-in boop. */
const easeOutBack = (t: number): number => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

const HARMONIC_LEGS: readonly [HarmonicPoint, HarmonicPoint][] = [
  ['X', 'A'],
  ['A', 'B'],
  ['B', 'C'],
  ['C', 'D'],
];

const HARMONIC_TRIANGLES: readonly [HarmonicPoint, HarmonicPoint, HarmonicPoint][] = [
  ['X', 'A', 'B'],
  ['B', 'C', 'D'],
];

/** Geometry pass uses bitmap (device pixel) coordinates, the label pass uses media (CSS pixel) coordinates. */
export type Phase = 'geometry' | 'labels';

export interface Frame {
  ctx: CanvasRenderingContext2D;
  /** Projector already expressed in this frame's units. */
  project: Projector;
  width: number;
  height: number;
  /** Multiplier turning CSS pixels into this frame's units (device pixel ratio in bitmap space, 1 in media space). */
  scale: number;
  phase: Phase;
  selected: boolean;
  /** Theme-derived colors. Per-drawing style overrides are resolved on top by `drawDrawing`. */
  colors: DrawingColors;
  /** True when the cursor hovers this drawing, lighting up its anchor handles like TradingView. */
  hovered?: boolean;
  /** True while the drawing is still being placed. */
  preview?: boolean;
  /** Overall drawing opacity multiplier (0..1, default 1). */
  opacity?: number;
  /** Animation state for the pending harmonic; absent for committed drawings and other kinds. */
  anim?: HarmonicAnim;
}

/** Frame-driven harmonic placement animations. Times are `performance.now()` ms. */
export interface HarmonicAnim {
  now: number;
  /** The point being placed slides from the previous candle to the cursor candle. */
  previewFromLogical?: number;
  previewToLogical?: number;
  previewFromPrice?: number;
  previewToPrice?: number;
  previewT0?: number;
  /** The live ratio label pulses whenever its value changes. */
  ratioPulseT0?: number;
  /** Tint level (0..1 toward PRZ) the fade started from, so rapid changes chase instead of snapping. */
  ratioFadeFrom?: number;
  /** The freshly locked label flourishes (big, letter-spaced, PRZ color) then settles into its locked style. */
  lockT0?: number;
  /** Diagonal keys ('XB', 'AC', 'BD', 'XD') that just locked, pipe-separated. */
  lockKey?: string;
  /** The whole-shape lock-in celebration: vertices pop outward, legs thicken, then settle. */
  celebrateT0?: number;
  /** Whether the placed points still match at least one textbook pattern (always current, even when animations are settled). */
  validNow?: boolean;
  /** Timestamp of the last valid/invalid flip, and the tint level it faded from. */
  validT0?: number;
  validFadeFrom?: number;
}

export function formatPrice(price: number): string {
  const abs = Math.abs(price);
  const digits = abs >= 1000 ? 1 : abs >= 1 ? 2 : 5;
  return price.toFixed(digits);
}

export function formatDuration(seconds: number): string {
  const units: [number, string][] = [
    [86400, 'd'],
    [3600, 'h'],
    [60, 'm'],
    [1, 's'],
  ];
  let rest = Math.max(0, Math.round(seconds));
  const parts: string[] = [];
  for (const [size, suffix] of units) {
    const count = Math.floor(rest / size);
    if (count > 0) parts.push(`${count}${suffix}`);
    rest -= count * size;
  }
  return parts.join(' ') || '0s';
}

function stroke(frame: Frame, color: string, width: number): void {
  const { ctx } = frame;
  ctx.strokeStyle = color;
  ctx.lineWidth = width * frame.scale;
  ctx.lineCap = 'round';
}

/**
 * Stroke color and width for a drawing: selection amber wins, then the user's
 * style override, then the theme default. Selection still respects the width.
 */
function strokeOf(frame: Frame, drawing: Drawing, kindColor: string, kindWidth: number): { color: string; width: number } {
  const style = drawing.style;
  return {
    color: frame.selected ? frame.colors.selected : (style?.line ?? kindColor),
    width: style?.lineWidth ?? kindWidth,
  };
}

/** Fill color and alpha for a drawing's shaded areas, with the same override order. */
function fillOf(drawing: Drawing, kindColor: string, kindAlpha: number): { color: string; alpha: number } {
  const style = drawing.style;
  return { color: style?.fill ?? kindColor, alpha: style?.fillOpacity ?? kindAlpha };
}

interface LabelOptions {
  /** Font size in CSS pixels (before frame scale). */
  fontSize?: number;
  /** Overrides the label background color for flourishes. */
  background?: string;
  /** Background opacity (default 0.88), for translucent flourish chips. */
  bgAlpha?: number;
  /** Text opacity multiplier. */
  alpha?: number;
  /** Extra letter spacing in CSS pixels, for flourishes. */
  letterSpacing?: number;
}

function drawLabel(frame: Frame, text: string, x: number, y: number, align: CanvasTextAlign = 'left', textColor: string = frame.colors.label, options: LabelOptions = {}): void {
  const { ctx, scale } = frame;
  const fontSize = options.fontSize ?? 11;
  ctx.font = `${fontSize * scale}px ${LABEL_FONT}`;
  if (options.letterSpacing !== undefined && 'letterSpacing' in ctx) ctx.letterSpacing = `${options.letterSpacing * scale}px`;
  const padX = 4 * scale;
  const height = fontSize * 1.36 * scale;
  const width = ctx.measureText(text).width + padX * 2;
  const left = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
  const op = frame.opacity ?? 1;
  ctx.globalAlpha = (options.bgAlpha ?? 0.88) * op;
  ctx.fillStyle = options.background ?? frame.colors.labelBackground;
  ctx.fillRect(left, y - height / 2, width, height);
  ctx.globalAlpha = (options.alpha ?? 1) * op;
  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + padX, y);
  if (options.letterSpacing !== undefined && 'letterSpacing' in ctx) ctx.letterSpacing = '0px';
  ctx.globalAlpha = op;
}

/** Mixes two hex colors; falls back to `b` when either side is not #rgb/#rrggbb. */
function mixHex(a: string, b: string, t: number): string {
  const parse = (hex: string): [number, number, number] | null => {
    const match = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec(hex);
    if (match === null) return null;
    const digits = match[1]!;
    const full = digits.length === 3 ? digits.split('').map((c) => c + c).join('') : digits;
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
  };
  const from = parse(a);
  const to = parse(b);
  if (from === null || to === null) return b;
  const channel = (index: number): string =>
    Math.round(from[index]! + (to[index]! - from[index]!) * t)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

function drawAxisLine(drawing: AxisLineDrawing, projected: Projected, frame: Frame): void {
  if (frame.phase !== 'geometry') return;
  const coordinate = drawing.kind === 'horizontal_line' ? projected.y : projected.x;
  if (coordinate === null) return;
  const { color, width } = strokeOf(frame, drawing, frame.colors.line, 1);
  frame.ctx.globalAlpha = frame.opacity ?? 1;
  stroke(frame, color, width);
  frame.ctx.beginPath();
  if (drawing.kind === 'horizontal_line') {
    frame.ctx.moveTo(0, coordinate);
    frame.ctx.lineTo(frame.width, coordinate);
  } else {
    frame.ctx.moveTo(coordinate, 0);
    frame.ctx.lineTo(coordinate, frame.height);
  }
  frame.ctx.stroke();
}

function drawTrendline(drawing: TrendlineDrawing, pa: Projected, pb: Projected, frame: Frame): void {
  const from = toPoint(pa);
  const to = toPoint(pb);
  if (frame.phase !== 'geometry' || from === null || to === null) return;
  const [start, end] = lineEndpoints(from, to, drawing.extendLeft, drawing.extendRight, frame.width, frame.height);
  const { color, width } = strokeOf(frame, drawing, frame.colors.line, 1);
  stroke(frame, color, width);
  frame.ctx.globalAlpha = frame.opacity ?? 1;
  frame.ctx.beginPath();
  frame.ctx.moveTo(start.x, start.y);
  frame.ctx.lineTo(end.x, end.y);
  frame.ctx.stroke();
}

function drawFibRetracement(drawing: FibRetracementDrawing, pa: Projected, pb: Projected, frame: Frame): void {
  if (pa.y === null || pb.y === null) return;
  const left = Math.max(0, Math.min(pa.x ?? 0, pb.x ?? 0));
  const { color, width } = strokeOf(frame, drawing, frame.colors.line, 1);
  const op = frame.opacity ?? 1;
  // Rainbow per level, same spectrum the fib channel walks (unless style.line pins one color).
  const rainbow = frame.colors.channel;
  const colorAt = (index: number): string => drawing.style?.line ?? rainbow[index % rainbow.length] ?? color;
  if (frame.phase === 'geometry' && pa.x !== null && pb.x !== null) {
    // Bands default to a faint rainbow wash tinted per level; a Fill override
    // in the style editor replaces both the color and the default alpha.
    for (let index = 0; index < drawing.levels.length - 1; index++) {
      const top = pa.y + drawing.levels[index]! * (pb.y - pa.y);
      const bottom = pa.y + drawing.levels[index + 1]! * (pb.y - pa.y);
      const fillColor = drawing.style?.fill ?? colorAt(index);
      const fillAlpha = drawing.style?.fillOpacity ?? (drawing.style?.fill !== undefined ? 0.08 : 0.07);
      if (Math.abs(bottom - top) < 1 || fillAlpha <= 0) continue;
      frame.ctx.globalAlpha = fillAlpha * op;
      frame.ctx.fillStyle = fillColor;
      frame.ctx.fillRect(left, Math.min(top, bottom), frame.width - left, Math.abs(bottom - top));
      frame.ctx.globalAlpha = frame.opacity ?? 1;
    }
    // Dashed trendline connecting the 0 and 1 anchors, just like TradingView.
    frame.ctx.globalAlpha = 0.55 * op;
    stroke(frame, color, Math.min(width, 1));
    frame.ctx.setLineDash([4 * frame.scale, 4 * frame.scale]);
    frame.ctx.beginPath();
    frame.ctx.moveTo(pa.x, pa.y);
    frame.ctx.lineTo(pb.x, pb.y);
    frame.ctx.stroke();
    frame.ctx.setLineDash([]);
    frame.ctx.globalAlpha = frame.opacity ?? 1;
  }
  const ya = pa.y;
  const yb = pb.y;
  drawing.levels.forEach((level, index) => {
    const y = ya! + level * (yb! - ya!);
    if (frame.phase === 'geometry') {
      const levelWidth = level === 0 || level === 1 ? width : Math.min(width, 1);
      stroke(frame, colorAt(index), levelWidth);
      frame.ctx.setLineDash(level === 0 || level === 0.5 || level === 1 ? [] : [4 * frame.scale, 4 * frame.scale]);
      frame.ctx.beginPath();
      frame.ctx.moveTo(left, y);
      frame.ctx.lineTo(frame.width, y);
      frame.ctx.stroke();
      frame.ctx.setLineDash([]);
      return;
    }
    if (y < -frame.height || y > frame.height * 2) return;
    const price = drawing.anchors[0].price + level * (drawing.anchors[1].price - drawing.anchors[0].price);
    drawLabel(frame, `${level}  ${formatPrice(price)}`, frame.width - 6 * frame.scale, y, 'right', drawing.style?.text ?? colorAt(index));
  });
}

/** Ray from `a` through `b`, extended to the right viewport edge. */
function rayToEdge(a: Point, b: Point, width: number, height: number): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 1e-9) return { x: a.x, y: dy >= 0 ? height : 0 };
  const endX = width;
  return { x: endX, y: a.y + (dy / dx) * (endX - a.x) };
}

function drawFibSpeedFan(drawing: FibSpeedFanDrawing, pa: Projected, pb: Projected, frame: Frame): void {
  const from = toPoint(pa);
  const pivot = toPoint(pb);
  if (frame.phase !== 'geometry' || from === null || pivot === null) return;
  const { color, width } = strokeOf(frame, drawing, frame.colors.line, 1);
  const op = frame.opacity ?? 1;
  const rainbow = frame.colors.channel;
  // Dashed trendline connecting the anchors, so the fan's basis is visible.
  frame.ctx.globalAlpha = 0.55 * op;
  stroke(frame, color, Math.min(width, 1));
  frame.ctx.setLineDash([4 * frame.scale, 4 * frame.scale]);
  frame.ctx.beginPath();
  frame.ctx.moveTo(from.x, from.y);
  frame.ctx.lineTo(pivot.x, pivot.y);
  frame.ctx.stroke();
  frame.ctx.setLineDash([]);
  drawing.levels.forEach((level, index) => {
    const colorAtLevel = drawing.style?.line ?? rainbow[index % rainbow.length] ?? color;
    const through = { x: pivot.x, y: from.y + level * (pivot.y - from.y) };
    const [start, end] = level === 0
      ? [{ x: from.x, y: from.y }, rayToEdge(from, { x: pivot.x, y: from.y }, frame.width, frame.height)]
      : [from, rayToEdge(from, through, frame.width, frame.height)];
    stroke(frame, colorAtLevel, level === 0 || level === 1 ? width : Math.min(width, 1));
    frame.ctx.globalAlpha = op;
    frame.ctx.beginPath();
    frame.ctx.moveTo(start.x, start.y);
    frame.ctx.lineTo(end.x, end.y);
    frame.ctx.stroke();
  });
  frame.ctx.globalAlpha = frame.opacity ?? 1;
  // Level labels ride each ray's right-edge end, like the channel's level tags.
  const textColor = drawing.style?.text ?? frame.colors.label;
  drawing.levels.forEach((level, index) => {
    const through = { x: pivot.x, y: from.y + level * (pivot.y - from.y) };
    const end = level === 0
      ? rayToEdge(from, { x: pivot.x, y: from.y }, frame.width, frame.height)
      : rayToEdge(from, through, frame.width, frame.height);
    if (end.y < -20 || end.y > frame.height + 20) return;
    const colorAtLevel = drawing.style?.text ?? drawing.style?.line ?? rainbow[index % rainbow.length] ?? textColor;
    drawLabel(frame, `${level}`, frame.width - 6 * frame.scale, end.y, 'right', colorAtLevel, { bgAlpha: 0 });
  });
}

function drawFibTimezone(drawing: FibTimezoneDrawing, pa: Projected, pb: Projected, frame: Frame): void {
  const { color, width } = strokeOf(frame, drawing, frame.colors.line, 1);
  const textColor = drawing.style?.text ?? frame.colors.label;
  const op = frame.opacity ?? 1;
  // TradingView baseline connecting anchor 0 and anchor 1 so handles are visibly tied to the interval.
  if (frame.phase === 'geometry' && pa.x !== null && pa.y !== null && pb.x !== null && pb.y !== null) {
    frame.ctx.globalAlpha = 0.7 * op;
    stroke(frame, color, Math.min(width, 1));
    frame.ctx.setLineDash([4 * frame.scale, 4 * frame.scale]);
    frame.ctx.beginPath();
    frame.ctx.moveTo(pa.x, pa.y);
    frame.ctx.lineTo(pb.x, pb.y);
    frame.ctx.stroke();
    frame.ctx.setLineDash([]);
    frame.ctx.globalAlpha = frame.opacity ?? 1;
  }

  timezoneXs(drawing.anchors, frame.project).forEach((x, index) => {
    if (x < -20 * frame.scale || x > frame.width + 20 * frame.scale) return;
    const step = FIB_TIMEZONE_STEPS[index];
    if (frame.phase === 'geometry') {
      frame.ctx.globalAlpha = (step === 0 || step === 1 ? 0.95 : 0.75) * op;
      stroke(frame, color, step === 0 || step === 1 ? width : Math.min(width, 1));
      frame.ctx.beginPath();
      frame.ctx.moveTo(x, 0);
      frame.ctx.lineTo(x, frame.height);
      frame.ctx.stroke();
      frame.ctx.globalAlpha = frame.opacity ?? 1;
      return;
    }
    drawLabel(frame, String(step), x + 3 * frame.scale, Math.max(12 * frame.scale, frame.height - 14 * frame.scale), 'left', textColor);
  });
}

function drawMeasure(drawing: MeasureDrawing, pa: Projected, pb: Projected, frame: Frame): void {
  if (pa.x === null || pa.y === null || pb.x === null || pb.y === null) return;
  const x = Math.min(pa.x, pb.x);
  const y = Math.min(pa.y, pb.y);
  const width = Math.abs(pb.x - pa.x);
  const height = Math.abs(pb.y - pa.y);
  const rising = drawing.anchors[1].price >= drawing.anchors[0].price;
  const { color } = strokeOf(frame, drawing, rising ? frame.colors.up : frame.colors.down, 1);
  const fill = fillOf(drawing, rising ? frame.colors.up : frame.colors.down, 0.18);

  if (frame.phase === 'geometry') {
    frame.ctx.globalAlpha = fill.alpha * (frame.opacity ?? 1);
    frame.ctx.fillStyle = fill.color;
    frame.ctx.fillRect(x, y, width, height);
    frame.ctx.globalAlpha = frame.opacity ?? 1;
    stroke(frame, color, strokeOf(frame, drawing, color, 1).width);
    frame.ctx.strokeRect(x, y, width, height);
    return;
  }

  const [a, b] = drawing.anchors;
  const delta = b.price - a.price;
  const percent = a.price !== 0 ? (delta / a.price) * 100 : 0;
  const barSeconds = frame.project.barSeconds();
  const bars = barSeconds > 0 ? Math.round(Math.abs(Number(b.time) - Number(a.time)) / barSeconds) : null;
  const lines = [`${delta >= 0 ? '+' : ''}${formatPrice(delta)}  (${percent >= 0 ? '+' : ''}${percent.toFixed(2)}%)`];
  if (bars !== null) lines.push(`${bars} bars  ${formatDuration(bars * barSeconds)}`);
  const textColor = drawing.style?.text ?? frame.colors.label;
  lines.forEach((text, index) =>
    drawLabel(frame, text, x + width / 2, y + height / 2 + (index - (lines.length - 1) / 2) * 16 * frame.scale, 'center', textColor),
  );
}

/** Places a vertex label above peaks and below troughs so letters stay clear of the harmonic legs. */
function vertexLabelOffsetY(point: HarmonicPoint, pts: Partial<Record<HarmonicPoint, Point>>, scale: number): number {
  const current = pts[point];
  if (current === undefined) return -14 * scale;
  const index = HARMONIC_POINTS.indexOf(point);
  const neighbors = [pts[HARMONIC_POINTS[index - 1]], pts[HARMONIC_POINTS[index + 1]]].filter(
    (neighbor): neighbor is Point => neighbor !== undefined,
  );
  if (neighbors.length === 0) return -14 * scale;
  const avgNeighborY = neighbors.reduce((sum, n) => sum + n.y, 0) / neighbors.length;
  // In canvas coordinates, smaller y is higher on the chart (a peak).
  return current.y <= avgNeighborY ? -14 * scale : 14 * scale;
}

/** While placing, the newest point in XABCD order is the one the cursor is choosing; its ratios render live. */
function lastPlacedPoint(anchors: HarmonicAnchors): HarmonicPoint | null {
  for (let index = HARMONIC_POINTS.length - 1; index >= 0; index--) {
    const point = HARMONIC_POINTS[index];
    if (point !== undefined && anchors[point] !== undefined) return point;
  }
  return null;
}

function drawHarmonic(drawing: HarmonicDrawing, frame: Frame): void {
  const projectedList: Projected[] = [];
  const pts: Partial<Record<HarmonicPoint, Point>> = {};
  for (const name of HARMONIC_POINTS) {
    const anchor = drawing.anchors[name];
    if (anchor === undefined) continue;
    const p = frame.project.anchor(anchor);
    projectedList.push(p);
    const pt = toPoint(p);
    if (pt !== null) pts[name] = pt;
  }

  const assist = assistHarmonic(drawing.anchors);
  const { color: kindColor, width: legWidth } = strokeOf(frame, drawing, frame.colors.harmonic, 1);
  const anim = frame.preview === true ? frame.anim : undefined;
  // While placing, a partial shape that matches no textbook pattern fades
  // toward the invalid color (and back) — a steady shift, never a flash.
  let invalidTint = 0;
  if (frame.preview === true) {
    const target = anim?.validNow === false ? 1 : 0;
    const from = anim?.validFadeFrom ?? target;
    const age = anim?.validT0 !== undefined ? anim.now - anim.validT0 : Number.POSITIVE_INFINITY;
    invalidTint = age < VALIDITY_FADE_MS ? from + (target - from) * easeOutCubic(Math.min(1, Math.max(0, age / VALIDITY_FADE_MS))) : target;
  }
  const strokeColor = invalidTint > 0 ? mixHex(kindColor, frame.colors.invalid, invalidTint) : kindColor;
  const fill = fillOf(drawing, invalidTint > 0 ? mixHex(frame.colors.harmonicFill, frame.colors.invalid, invalidTint) : frame.colors.harmonicFill, 0.24);
  const textColor = drawing.style?.text ?? frame.colors.label;
  const placingPoint = frame.preview === true ? lastPlacedPoint(drawing.anchors) : null;
  const diagonals: [HarmonicPoint, HarmonicPoint, number | null][] = [
    ['X', 'B', assist.ratios.ab],
    ['A', 'C', assist.ratios.bc],
    ['B', 'D', assist.ratios.cd],
    ['X', 'D', assist.ratios.ad],
  ];

  // The point being placed slides from the previous candle to the cursor candle instead of teleporting — x and y both.
  if (
    placingPoint !== null &&
    anim?.previewFromLogical !== undefined &&
    anim.previewToLogical !== undefined &&
    anim.previewT0 !== undefined &&
    pts[placingPoint] !== undefined
  ) {
    const t = Math.min(1, Math.max(0, (anim.now - anim.previewT0) / PREVIEW_SLIDE_MS));
    const eased = easeOutCubic(t);
    const logical = anim.previewFromLogical + (anim.previewToLogical - anim.previewFromLogical) * eased;
    const x = frame.project.xOfLogical(logical);
    const y =
      anim.previewFromPrice !== undefined && anim.previewToPrice !== undefined
        ? frame.project.yOf(anim.previewFromPrice + (anim.previewToPrice - anim.previewFromPrice) * eased)
        : null;
    if (x !== null) pts[placingPoint] = { x, y: y ?? pts[placingPoint]!.y };
  }

  // Lock-in celebration: every vertex pops outward from the shape's centroid and the legs swell, then all settle back.
  let legBoost = 1;
  if (anim?.celebrateT0 !== undefined) {
    const t = (anim.now - anim.celebrateT0) / CELEBRATE_MS;
    if (t >= 0 && t <= 1) {
      const defined = Object.values(pts);
      const centroid = {
        x: defined.reduce((sum, pt) => sum + pt.x, 0) / defined.length,
        y: defined.reduce((sum, pt) => sum + pt.y, 0) / defined.length,
      };
      const push = Math.sin(Math.PI * t) * 12 * frame.scale;
      for (const [name, pt] of Object.entries(pts) as [HarmonicPoint, Point][]) {
        const dx = pt.x - centroid.x;
        const dy = pt.y - centroid.y;
        const length = Math.hypot(dx, dy);
        if (length < 0.01) continue;
        pts[name] = { x: pt.x + (dx / length) * push, y: pt.y + (dy / length) * push };
      }
      legBoost = 1 + 1.4 * Math.sin(Math.PI * t);
    }
  }

  if (frame.phase === 'geometry') {
    // Shaded XAB and BCD triangles (TradingView XABCD signature fill).
    for (const [p1, p2, p3] of HARMONIC_TRIANGLES) {
      const a = pts[p1];
      const b = pts[p2];
      const c = pts[p3];
      if (a === undefined || b === undefined || c === undefined) continue;
      frame.ctx.globalAlpha = fill.alpha * (frame.opacity ?? 1);
      frame.ctx.fillStyle = fill.color;
      frame.ctx.beginPath();
      frame.ctx.moveTo(a.x, a.y);
      frame.ctx.lineTo(b.x, b.y);
      frame.ctx.lineTo(c.x, c.y);
      frame.ctx.closePath();
      frame.ctx.fill();
      frame.ctx.globalAlpha = frame.opacity ?? 1;
    }

    // Dashed ratio diagonals (XB, AC, BD, XD).
    frame.ctx.setLineDash([4 * frame.scale, 4 * frame.scale]);
    frame.ctx.globalAlpha = 0.95 * (frame.opacity ?? 1);
    stroke(frame, strokeColor, Math.min(legWidth, 1));
    for (const [fromKey, toKey] of diagonals) {
      const a = pts[fromKey];
      const b = pts[toKey];
      if (a === undefined || b === undefined) continue;
      frame.ctx.beginPath();
      frame.ctx.moveTo(a.x, a.y);
      frame.ctx.lineTo(b.x, b.y);
      frame.ctx.stroke();
    }
    frame.ctx.setLineDash([]);
    frame.ctx.globalAlpha = frame.opacity ?? 1;

    // Solid outer legs (XA, AB, BC, CD).
    stroke(frame, strokeColor, (frame.selected ? Math.max(legWidth, 2) : legWidth) * legBoost);
    for (const [fromKey, toKey] of HARMONIC_LEGS) {
      const a = pts[fromKey];
      const b = pts[toKey];
      if (a === undefined || b === undefined) continue;
      frame.ctx.beginPath();
      frame.ctx.moveTo(a.x, a.y);
      frame.ctx.lineTo(b.x, b.y);
      frame.ctx.stroke();
    }

    if (frame.selected || frame.hovered === true) drawHandles(projectedList, frame, strokeColor, legWidth * legBoost);
    return;
  }

  // Labels pass (media space).
  for (const name of HARMONIC_POINTS) {
    const pt = pts[name];
    if (pt === undefined) continue;
    drawLabel(frame, name, pt.x, pt.y + vertexLabelOffsetY(name, pts, frame.scale), 'center', strokeColor);
  }

  // While placing, the ratio that involves the point being placed is the live one: big and highlighted.
  // Ratios already locked render smaller and dimmed so the eye stays on the changing number.
  for (const [fromKey, toKey, value] of diagonals) {
    const a = pts[fromKey];
    const b = pts[toKey];
    if (a === undefined || b === undefined || value === null) continue;
    const key = `${fromKey}${toKey}`;
    const isLive = placingPoint !== null && (fromKey === placingPoint || toKey === placingPoint);
    const now = anim?.now ?? Number.POSITIVE_INFINITY;
    // Lock-in boop: the label springs out big, letter-spaced, in the PRZ color on a soft PRZ chip,
    // then eases back with a slight overshoot into its small locked style.
    const lockAge = anim?.lockT0 !== undefined ? now - anim.lockT0 : Number.POSITIVE_INFINITY;
    const locking = anim?.lockKey?.split('|').includes(key) === true && lockAge < LOCK_FLOURISH_MS;
    const lockT = locking ? Math.min(1, Math.max(0, lockAge / LOCK_FLOURISH_MS)) : 1;
    const settled = easeOutBack(lockT);
    // Live value change: the color eases one direction toward the PRZ tint (chasing from its
    // current tint) and holds there — a steady deepening, no bounce, no flashing, fixed size.
    const fadeAge = anim?.ratioPulseT0 !== undefined ? now - anim.ratioPulseT0 : Number.POSITIVE_INFINITY;
    const fadeT =
      isLive && fadeAge < RATIO_FADE_MS && anim?.ratioFadeFrom !== undefined
        ? anim.ratioFadeFrom + (0.4 - anim.ratioFadeFrom) * easeOutCubic(Math.min(1, Math.max(0, fadeAge / RATIO_FADE_MS)))
        : isLive
          ? 0.4
          : 0;
    drawLabel(frame, value.toFixed(3), (a.x + b.x) / 2, (a.y + b.y) / 2, 'center', locking && lockT < 0.45 ? frame.colors.prz : isLive ? mixHex(textColor, frame.colors.prz, fadeT) : textColor, {
      fontSize: locking ? Math.max(8, 26 - 13 * settled) : isLive ? 19 : 13,
      letterSpacing: locking ? 5 * (1 - lockT) : undefined,
      background: locking ? frame.colors.prz : undefined,
      bgAlpha: locking ? 0.3 * (1 - lockT) : undefined,
    });
  }

  // Matched harmonic pattern badge near D once complete.
  const matched = assist.candidates.filter((candidate) => candidate.complete).map((candidate) => candidate.name);
  if (matched.length > 0 && pts.D !== undefined) {
    const offset = vertexLabelOffsetY('D', pts, frame.scale);
    drawLabel(frame, matched.join(' / '), pts.D.x, pts.D.y + offset * 2.1, 'center', frame.colors.prz);
  }
}

/**
 * Fib channel: parallel 1px rainbow lines from the base trendline (anchors 0 -> 1)
 * offset toward anchor 2 (which sits on level 1). Keeps its rainbow when selected
 * — selection shows through the amber handles — unless `style.line` overrides it.
 */
function drawFibChannel(drawing: FibChannelDrawing, pa: Projected, pb: Projected, pc: Projected, frame: Frame): void {
  const a = toPoint(pa);
  const b = toPoint(pb);
  const c = toPoint(pc);
  if (a === null || b === null || c === null) return;
  const heightPx = Math.hypot(c.x - a.x, c.y - a.y);
  const width = drawing.style?.lineWidth ?? 1;
  const rainbow = frame.colors.channel;

  if (frame.phase === 'geometry') {
    drawing.levels.forEach((level, index) => {
      if (level !== 0 && heightPx < 0.5) return;
      const color = drawing.style?.line ?? rainbow[index % rainbow.length] ?? frame.colors.line;
      const [start, end] = channelLevelLine(a, b, c, level, drawing.extendLeft, drawing.extendRight, frame.width, frame.height);
      stroke(frame, color, level === 0 || level === 1 ? width : Math.min(width, 1));
      frame.ctx.globalAlpha = frame.opacity ?? 1;
      frame.ctx.beginPath();
      frame.ctx.moveTo(start.x, start.y);
      frame.ctx.lineTo(end.x, end.y);
      frame.ctx.stroke();
    });
    if (frame.selected || frame.hovered === true) {
      drawHandles([pa, pc, pb], frame, frame.colors.selected, width);
    }
    return;
  }

  drawing.levels.forEach((level, index) => {
    if (level !== 0 && heightPx < 0.5) return;
    const [, end] = channelLevelLine(a, b, c, level, drawing.extendLeft, drawing.extendRight, frame.width, frame.height);
    const color = drawing.style?.text ?? drawing.style?.line ?? rainbow[index % rainbow.length] ?? frame.colors.line;
    drawLabel(frame, `${level}`, end.x - 6 * frame.scale, end.y - 9 * frame.scale, 'right', color, { bgAlpha: 0 });
  });
}

function drawHandles(points: Projected[], frame: Frame, lineColor: string, lineWidth: number): void {
  // Handles stay full strength so a translucent drawing is still easy to grab.
  frame.ctx.globalAlpha = 1;
  for (const point of points) {
    if (point.x === null || point.y === null) continue;
    frame.ctx.beginPath();
    frame.ctx.arc(point.x, point.y, HANDLE_RADIUS * frame.scale, 0, Math.PI * 2);
    frame.ctx.fillStyle = frame.colors.handleFill;
    frame.ctx.fill();
    stroke(frame, frame.selected ? frame.colors.selected : lineColor, frame.selected ? 2 : Math.min(lineWidth, 2));
    frame.ctx.stroke();
  }
}

/** Draws one drawing. Geometry and labels are separate passes so text stays crisp on HiDPI screens. */
export function drawDrawing(drawing: Drawing, frame: Frame): void {
  if (drawing.kind === 'horizontal_line' || drawing.kind === 'vertical_line') {
    const projected = frame.project.anchor(drawing.anchor);
    drawAxisLine(drawing, projected, frame);
    if (frame.phase === 'geometry' && (frame.selected || frame.hovered === true)) {
      const { color, width } = strokeOf(frame, drawing, frame.colors.line, 1);
      drawHandles([projected], frame, color, width);
    }
    return;
  }
  if (drawing.kind === 'harmonic_xabcd') {
    drawHarmonic(drawing, frame);
    return;
  }
  if (drawing.kind === 'fib_channel') {
    drawFibChannel(drawing, frame.project.anchor(drawing.anchors[0]), frame.project.anchor(drawing.anchors[1]), frame.project.anchor(drawing.anchors[2]), frame);
    return;
  }
  const pa = frame.project.anchor(drawing.anchors[0]);
  const pb = frame.project.anchor(drawing.anchors[1]);
  switch (drawing.kind) {
    case 'trendline':
      drawTrendline(drawing, pa, pb, frame);
      break;
    case 'fib_retracement':
      drawFibRetracement(drawing, pa, pb, frame);
      break;
    case 'fib_speed_fan':
      drawFibSpeedFan(drawing, pa, pb, frame);
      break;
    case 'fib_timezone':
      drawFibTimezone(drawing, pa, pb, frame);
      break;
    case 'measure':
      drawMeasure(drawing, pa, pb, frame);
      break;
  }
  if (frame.phase === 'geometry' && (frame.selected || frame.hovered === true)) {
    const { color, width } = strokeOf(frame, drawing, frame.colors.line, 1);
    drawHandles([pa, pb], frame, color, width);
  }
}
