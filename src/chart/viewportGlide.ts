import type { Candle } from '../types/market';

/**
 * Timeframe-switch viewport math (approach A: "viewport glide").
 *
 * The chart's time scale is a uniform logical-index grid, so candle positions
 * and widths are a pure function of the visible logical range. Feeding an
 * interpolated range to `timeScale().setVisibleLogicalRange` per frame slides,
 * squashes and thickens the candles without touching any renderer.
 */

/** A visible logical range as plain numbers (library types are branded). */
export interface LogicalRange {
  from: number;
  to: number;
}

/** Target on-screen width of one candle at rest, in CSS px. */
const RESTING_BAR_SPACING_PX = 8;
const MIN_RESTING_BARS = 40;
const MAX_RESTING_BARS = 220;
/** Bars of empty space left of the right edge for projections. */
export const RIGHT_OFFSET_BARS = 12;
/** Extra start-of-glide span per doubling of the timeframe ratio. */
const ZOOM_OUT_PER_OCTAVE = 0.1;
/** Cap on how far the swap starts zoomed out relative to the resting span. */
const MAX_ZOOM_OUT_FACTOR = 1.65;

/** Bar count for the resting view: fills the pane at RESTING_BAR_SPACING_PX, clamped. */
export function restingBarCount(widthPx: number): number {
  const bySpacing = Math.max(1, widthPx) / RESTING_BAR_SPACING_PX;
  return Math.round(Math.min(MAX_RESTING_BARS, Math.max(MIN_RESTING_BARS, bySpacing)));
}

/** The default viewport after any load: the newest bars, sized to the pane. */
export function restingRange(bars: readonly Candle[], widthPx: number): LogicalRange {
  return {
    from: Math.max(0, bars.length - restingBarCount(widthPx)),
    to: bars.length + RIGHT_OFFSET_BARS,
  };
}

/**
 * How much wider (in bars) the glide's start window is than resting, scaled by
 * timeframe distance in octaves and capped. Going 1m -> 1D starts further out
 * than 1m -> 15m, but never so far that candles shrink into a flat line.
 */
export function timeframeZoomOutFactor(oldSeconds: number, newSeconds: number): number {
  if (!(oldSeconds > 0) || !(newSeconds > 0)) return 1.2;
  const octaves = Math.abs(Math.log2(newSeconds / oldSeconds));
  return Math.min(MAX_ZOOM_OUT_FACTOR, 1 + ZOOM_OUT_PER_OCTAVE * octaves);
}

/**
 * Timeframe-switch plan: swap the candles in place, then one eased glide from
 * a gently zoomed-out start into the resting view. The start window expands
 * the resting window symmetrically around its midpoint by a factor scaled to
 * the timeframe distance, so every switch starts slightly wider and zooms in
 * gracefully instead of cutting to an extreme scale.
 */
export function planTimeframeSwap(params: {
  oldBars: readonly Candle[];
  oldRange: LogicalRange;
  oldSeconds: number;
  newBars: readonly Candle[];
  newSeconds: number;
  widthPx: number;
}): { start: LogicalRange; target: LogicalRange } | null {
  const { oldBars, oldRange, oldSeconds, newBars, newSeconds, widthPx } = params;
  if (oldBars.length === 0 || newBars.length === 0) return null;
  if (!Number.isFinite(oldRange.from) || !Number.isFinite(oldRange.to) || oldRange.to <= oldRange.from) return null;

  const target = restingRange(newBars, widthPx);
  const zoomOut = timeframeZoomOutFactor(oldSeconds, newSeconds);
  const mid = (target.from + target.to) / 2;
  const start: LogicalRange = {
    from: mid - (mid - target.from) * zoomOut,
    to: mid + (target.to - mid) * zoomOut,
  };
  return { start, target };
}

/** House easing, shared with IndicatorManager's pane tweens. */
export function easeInOutCubic(progress: number): number {
  return progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
}

/** A price-scale visible range (`{ from: lowPrice, to: highPrice }`). */
export interface PriceRange {
  from: number;
  to: number;
}

/** Linear blend of two price ranges at eased progress. */
export function glidePriceRange(plan: { start: PriceRange; target: PriceRange }, eased: number): PriceRange {
  return {
    from: plan.start.from + (plan.target.from - plan.start.from) * eased,
    to: plan.start.to + (plan.target.to - plan.start.to) * eased,
  };
}

/** Linear blend of two logical ranges at eased progress. */
export function glideRange(plan: { start: LogicalRange; target: LogicalRange }, eased: number): LogicalRange {
  return {
    from: plan.start.from + (plan.target.from - plan.start.from) * eased,
    to: plan.start.to + (plan.target.to - plan.start.to) * eased,
  };
}
