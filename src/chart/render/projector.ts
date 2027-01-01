import type { BarPrice, Coordinate, Logical, Time, UTCTimestamp } from 'lightweight-charts';
import type { ChartAnchor } from '../../types/drawing';
import type { Projected } from './geometry';

/**
 * Converts chart coordinates (time, price) to media-space CSS pixels. Rendering
 * and hit-testing go through this single interface so they can never disagree.
 */
export interface Projector {
  anchor(anchor: ChartAnchor): Projected;
  /** x of any bar time, including times past the loaded data. Null only when no bars are loaded. */
  xOf(time: UTCTimestamp): number | null;
  /** x of a bar index (logical), including indexes past the loaded data. */
  xOfLogical(logical: number): number | null;
  /** y of a price, or null when the price scale cannot place it. */
  yOf(price: number): number | null;
  /** Current on-screen width of one bar in pixels. */
  barWidth(): number;
  barSeconds(): number;
}

export interface SeriesMeta {
  barSeconds: number;
  firstTime: UTCTimestamp | null;
  lastTime: UTCTimestamp | null;
  count: number;
  /** Ascending bar open times in seconds. Lets anchors from other timeframes pin to the nearest real bar. */
  times: readonly number[];
}

interface ScaleLike {
  timeToIndex(time: Time, findNearest?: boolean): number | null;
  logicalToCoordinate(logical: number): Coordinate | null;
  coordinateToLogical(x: number): Logical | null;
  options(): { barSpacing: number };
}

interface SeriesLike {
  priceToCoordinate(price: number): Coordinate | null;
  coordinateToPrice(coordinate: number): BarPrice | null;
}

/** Minimal structural types so the projector is testable without a real chart and works for any series type. */
export type ProjectorChart = { timeScale(): ScaleLike };
export type ProjectorSeries = SeriesLike;

/**
 * Last bar index whose open time is <= `time`, or null when `time` sits outside
 * the loaded range. This is what pins a drawing placed on another timeframe to
 * the candle it actually belongs to, instead of drifting across session gaps.
 */
export function floorBarIndex(times: readonly number[], time: number): number | null {
  if (times.length === 0) return null;
  const last = times.length - 1;
  if (time < times[0] || time > times[last]) return null;
  let low = 0;
  let high = last;
  while (low < high) {
    const mid = (low + high + 1) >>> 1;
    if (times[mid] <= time) low = mid;
    else high = mid - 1;
  }
  return low;
}

/**
 * Logical (bar index) position of a bar time. Inside the loaded data the anchor
 * pins to the nearest bar at or before it — exact when the time is a bar open
 * on this timeframe, floored when the anchor came from a different timeframe.
 * Beyond either edge the bar interval extrapolates, so fib time zones and
 * future anchors keep working past the data.
 */
export function logicalOfTime(time: UTCTimestamp, meta: SeriesMeta): number | null {
  const { barSeconds, firstTime, lastTime, count, times } = meta;
  if (barSeconds <= 0 || firstTime === null || lastTime === null) return null;
  const at = Number(time);
  if (at >= Number(firstTime) && at <= Number(lastTime)) return floorBarIndex(times, at);
  if (at > Number(lastTime)) return count - 1 + (at - Number(lastTime)) / barSeconds;
  return -(Number(firstTime) - at) / barSeconds;
}

export function createProjector(chart: ProjectorChart, series: SeriesLike, meta: () => SeriesMeta): Projector {
  const xOf = (time: UTCTimestamp): number | null => {
    const scale = chart.timeScale();
    const logical = scale.timeToIndex(time, false) ?? logicalOfTime(time, meta());
    return logical === null ? null : scale.logicalToCoordinate(logical);
  };
  return {
    anchor: (anchor) => ({ x: xOf(anchor.time), y: series.priceToCoordinate(anchor.price) }),
    xOf,
    xOfLogical: (logical) => chart.timeScale().logicalToCoordinate(logical),
    yOf: (price) => series.priceToCoordinate(price),
    barWidth: () => chart.timeScale().options().barSpacing,
    barSeconds: () => meta().barSeconds,
  };
}

/** Same projector expressed in bitmap (device pixel) units for crisp rendering on HiDPI screens. */
export function scaleProjector(projector: Projector, xRatio: number, yRatio: number): Projector {
  const scaleX = (value: number | null): number | null => (value === null ? null : value * xRatio);
  const scaleY = (value: number | null): number | null => (value === null ? null : value * yRatio);
  return {
    anchor: (anchor) => {
      const projected = projector.anchor(anchor);
      return { x: scaleX(projected.x), y: scaleY(projected.y) };
    },
    xOf: (time) => scaleX(projector.xOf(time)),
    xOfLogical: (logical) => scaleX(projector.xOfLogical(logical)),
    yOf: (price) => scaleY(projector.yOf(price)),
    barWidth: () => projector.barWidth() * xRatio,
    barSeconds: projector.barSeconds,
  };
}
