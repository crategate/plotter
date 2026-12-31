import {
  FIB_TIMEZONE_STEPS,
  HARMONIC_POINTS,
  isFibChannel,
  type AnchorPair,
  type Drawing,
  type HarmonicPoint,
} from '../../types/drawing';
import { channelLevelLine, distanceToSegment, lineEndpoints, pointInTriangle, toPoint, type Point, type Projected } from './geometry';
import type { Projector } from './projector';

/** `start`/`end`/`top`, `anchor`, or `X`..`D` are draggable handles; `body` is the whole-drawing drag zone. */
export type HandleId = 'start' | 'end' | 'top' | 'anchor' | 'body' | HarmonicPoint;

export interface HitResult {
  drawingId: string;
  handle: HandleId;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface HitOptions {
  /** Distance in pixels within which a drawing counts as under the cursor. */
  tolerance?: number;
  /** Restrict the test to draggable handles or to the body. The default checks handles first, then the body. */
  parts?: 'all' | 'handle' | 'body';
}

export const HIT_TOLERANCE_PX = 6;
/** Handles are easier to grab than lines. */
const HANDLE_BONUS_PX = 6;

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

/**
 * x positions of the projected Fibonacci time zone lines for a two-anchor pair.
 * Line 0 sits on anchor 0, line 1 on anchor 1, then 2, 3, 5, 8, 13, ... in the
 * direction from anchor 0 to anchor 1 (matching TradingView).
 */
export function timezoneXs(anchors: AnchorPair, project: Projector): number[] {
  const x0 = project.xOf(anchors[0].time);
  const barSeconds = project.barSeconds();
  if (x0 === null || barSeconds <= 0) return [];
  const rawBars = Math.round((Number(anchors[1].time) - Number(anchors[0].time)) / barSeconds);
  const bars = rawBars === 0 ? 1 : rawBars;
  const step = bars * project.barWidth();
  return FIB_TIMEZONE_STEPS.map((n) => x0 + n * step);
}

const near = (projected: Projected, at: Point, radius: number): boolean =>
  projected.x !== null && projected.y !== null && Math.hypot(projected.x - at.x, projected.y - at.y) <= radius;

const between = (value: number, a: number, b: number, pad: number): boolean =>
  value >= Math.min(a, b) - pad && value <= Math.max(a, b) + pad;

/** Hit of one drawing under the cursor, in media-space pixels, or null. */
export function hitTestDrawing(
  drawing: Drawing,
  project: Projector,
  at: Point,
  viewport: Viewport,
  options: HitOptions = {},
): HitResult | null {
  const tolerance = options.tolerance ?? HIT_TOLERANCE_PX;
  const parts = options.parts ?? 'all';
  const hit = (handle: HandleId): HitResult => ({ drawingId: drawing.id, handle });

  if (drawing.kind === 'horizontal_line' || drawing.kind === 'vertical_line') {
    const projected = project.anchor(drawing.anchor);
    if (parts !== 'body' && near(projected, at, tolerance + HANDLE_BONUS_PX)) return hit('anchor');
    if (parts === 'handle') return null;
    const coordinate = drawing.kind === 'horizontal_line' ? projected.y : projected.x;
    const distance = drawing.kind === 'horizontal_line' ? at.y : at.x;
    return coordinate !== null && Math.abs(distance - coordinate) <= tolerance ? hit('body') : null;
  }

  if (drawing.kind === 'harmonic_xabcd') {
    const projected: Partial<Record<HarmonicPoint, Point>> = {};
    for (const name of HARMONIC_POINTS) {
      const anchor = drawing.anchors[name];
      if (anchor === undefined) continue;
      const p = project.anchor(anchor);
      if (parts !== 'body' && near(p, at, tolerance + HANDLE_BONUS_PX)) return hit(name);
      const pt = toPoint(p);
      if (pt !== null) projected[name] = pt;
    }
    if (parts === 'handle') return null;

    for (const [fromKey, toKey] of HARMONIC_LEGS) {
      const a = projected[fromKey];
      const b = projected[toKey];
      if (a !== undefined && b !== undefined && distanceToSegment(at, a, b) <= tolerance) return hit('body');
    }
    for (const [p1, p2, p3] of HARMONIC_TRIANGLES) {
      const a = projected[p1];
      const b = projected[p2];
      const c = projected[p3];
      if (a !== undefined && b !== undefined && c !== undefined && pointInTriangle(at, a, b, c)) return hit('body');
    }
    return null;
  }

  if (isFibChannel(drawing)) {
    const [a0, a1, a2] = drawing.anchors;
    if (parts !== 'body') {
      if (near(project.anchor(a0), at, tolerance + HANDLE_BONUS_PX)) return hit('start');
      if (near(project.anchor(a2), at, tolerance + HANDLE_BONUS_PX)) return hit('top');
      if (near(project.anchor(a1), at, tolerance + HANDLE_BONUS_PX)) return hit('end');
    }
    if (parts === 'handle') return null;
    const pa = toPoint(project.anchor(a0));
    const pb = toPoint(project.anchor(a1));
    const pc = toPoint(project.anchor(a2));
    if (pa === null || pb === null || pc === null) return null;
    return drawing.levels.some((level) => {
      const [start, end] = channelLevelLine(pa, pb, pc, level, drawing.extendLeft, drawing.extendRight, viewport.width, viewport.height);
      return distanceToSegment(at, start, end) <= tolerance;
    })
      ? hit('body')
      : null;
  }

  if (parts !== 'body') {
    if (near(project.anchor(drawing.anchors[0]), at, tolerance + HANDLE_BONUS_PX)) return hit('start');
    if (near(project.anchor(drawing.anchors[1]), at, tolerance + HANDLE_BONUS_PX)) return hit('end');
  }
  if (parts === 'handle') return null;

  const from = toPoint(project.anchor(drawing.anchors[0]));
  const to = toPoint(project.anchor(drawing.anchors[1]));
  if (from === null || to === null) return null;

  switch (drawing.kind) {
    case 'trendline': {
      const [start, end] = lineEndpoints(from, to, drawing.extendLeft, drawing.extendRight, viewport.width, viewport.height);
      return distanceToSegment(at, start, end) <= tolerance ? hit('body') : null;
    }
    case 'fib_retracement': {
      // Lines start at the left anchor and run to the right edge.
      if (at.x < Math.min(from.x, to.x) - tolerance) return null;
      return drawing.levels.some((level) => Math.abs(from.y + level * (to.y - from.y) - at.y) <= tolerance) ? hit('body') : null;
    }
    case 'fib_timezone':
      if (distanceToSegment(at, from, to) <= tolerance) return hit('body');
      return timezoneXs(drawing.anchors, project).some((x) => Math.abs(x - at.x) <= tolerance) ? hit('body') : null;
    case 'measure':
      return between(at.x, from.x, to.x, tolerance) && between(at.y, from.y, to.y, tolerance) ? hit('body') : null;
  }
}
