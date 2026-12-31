/** Pure 2D geometry in pixel space. No canvas or chart imports, so it is unit-testable in Node. */

export interface Point {
  x: number;
  y: number;
}

/** A projected anchor. Either axis is null when the chart cannot place it (off-scale price, unknown time). */
export interface Projected {
  x: number | null;
  y: number | null;
}

/** The same projection as a plain point, or null when either axis could not be placed. */
export function toPoint(projected: Projected): Point | null {
  return projected.x === null || projected.y === null ? null : { x: projected.x, y: projected.y };
}

function intersectX(origin: Point, dx: number, dy: number, x: number): Point {
  return { x, y: origin.y + ((x - origin.x) * dy) / dx };
}

/** Endpoints of a line through `a` and `b`, optionally extended to the viewport edges. */
export function lineEndpoints(
  a: Point,
  b: Point,
  extendLeft: boolean,
  extendRight: boolean,
  width: number,
  height: number,
): [Point, Point] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return [a, b];
  if (dx === 0) return extendLeft || extendRight ? [{ x: a.x, y: 0 }, { x: a.x, y: height }] : [a, b];
  return [extendLeft ? intersectX(a, dx, dy, 0) : a, extendRight ? intersectX(a, dx, dy, width) : b];
}

/**
 * Pixel segment of one fib channel level: offset `level` of the vector from the
 * baseline start `pa` to the top-line point `pc`, parallel to baseline `pa -> pb`.
 * Level 1 starts exactly at `pc`, so the top-left handle always sits on the top line.
 */
export function channelLevelLine(
  pa: Point,
  pb: Point,
  pc: Point,
  level: number,
  extendLeft: boolean,
  extendRight: boolean,
  width: number,
  height: number,
): [Point, Point] {
  const origin = { x: pa.x + level * (pc.x - pa.x), y: pa.y + level * (pc.y - pa.y) };
  const along = { x: origin.x + (pb.x - pa.x), y: origin.y + (pb.y - pa.y) };
  return lineEndpoints(origin, along, extendLeft, extendRight, width, height);
}

export function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/** True when `p` lies inside or on the boundary of triangle `a-b-c`. */
export function pointInTriangle(p: Point, a: Point, b: Point, c: Point): boolean {
  const cross = (u: Point, v: Point, w: Point): number => (u.x - w.x) * (v.y - w.y) - (v.x - w.x) * (u.y - w.y);
  const d1 = cross(p, a, b);
  const d2 = cross(p, b, c);
  const d3 = cross(p, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/**
 * TradingView Shift-snap for trendlines: locks the endpoint to the nearest 45-degree
 * screen ray (horizontal 0°, vertical 90°, or ±45° diagonal) relative to `origin`.
 */
export function snapAnglePoint(origin: Point, target: Point): Point {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return target;
  const snappedAngle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: origin.x + Math.cos(snappedAngle) * dist,
    y: origin.y + Math.sin(snappedAngle) * dist,
  };
}
