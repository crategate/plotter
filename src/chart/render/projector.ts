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
  lastTime: UTCTimestamp | null;
  count: number;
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
 * Times beyond the loaded bars (future whitespace, or an anchor from another
 * timeframe) are placed by extrapolating the bar interval.
 */
function extrapolateLogical(time: UTCTimestamp, meta: SeriesMeta): number | null {
  if (meta.lastTime === null || meta.barSeconds <= 0) return null;
  return meta.count - 1 + (Number(time) - Number(meta.lastTime)) / meta.barSeconds;
}

export function createProjector(chart: ProjectorChart, series: SeriesLike, meta: () => SeriesMeta): Projector {
  const xOf = (time: UTCTimestamp): number | null => {
    const scale = chart.timeScale();
    const logical = scale.timeToIndex(time, false) ?? extrapolateLogical(time, meta());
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
