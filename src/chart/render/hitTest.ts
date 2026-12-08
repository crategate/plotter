import { FIB_TIMEZONE_STEPS, type AnchorPair, type ChartAnchor, type Drawing, type HarmonicPoint } from '../../types/drawing';
import { distanceToSegment, lineEndpoints, toPoint, type Point, type Projected } from './geometry';
import type { Projector } from './projector';

/** `start`/`end` are draggable endpoint handles, `body` is the whole-drawing drag zone. */
export type HandleId = 'start' | 'end' | 'body' | HarmonicPoint;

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

/** x positions of the projected Fibonacci time zone lines for a two-anchor pair. */
export function timezoneXs(anchors: AnchorPair, project: Projector): number[] {
  const x0 = project.xOf(anchors[0].time);
  const barSeconds = project.barSeconds();
  if (x0 === null || barSeconds <= 0) return [];
  const bars = Math.max(1, Math.abs(Math.round((Number(anchors[1].time) - Number(anchors[0].time)) / barSeconds)));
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

  if (drawing.kind === 'harmonic_xabcd') {
    // Only its placed points are grabbable until the renderer exists.
    if (parts === 'body') return null;
    for (const [name, anchor] of Object.entries(drawing.anchors) as [HarmonicPoint, ChartAnchor | undefined][]) {
      if (anchor !== undefined && near(project.anchor(anchor), at, tolerance + HANDLE_BONUS_PX)) return hit(name);
    }
    return null;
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
      return timezoneXs(drawing.anchors, project).some((x) => Math.abs(x - at.x) <= tolerance) ? hit('body') : null;
    case 'measure':
      return between(at.x, from.x, to.x, tolerance) && between(at.y, from.y, to.y, tolerance) ? hit('body') : null;
  }
}
