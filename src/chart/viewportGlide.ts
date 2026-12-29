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
/** Extra vertical price-span multiplier at glide start per octave of timeframe distance. */
const Y_ZOOM_OUT_PER_OCTAVE = 0.06;
/** Cap on start vertical price-span multiplier so candles never flatten into a line. */
const MAX_Y_ZOOM_OUT_FACTOR = 1.45;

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

/** Index of the first bar whose time is >= the given seconds, or bars.length. */
function firstIndexAtOrAfter(bars: readonly Candle[], timeSeconds: number): number {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (Number(bars[mid].time) < timeSeconds) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Timeframe-switch plan: swap the candles in place, then one eased glide to
 * the resting view. The swap frame preserves the old view's pixel layout —
 * same bar count and spacing (span), right-anchored on the same time — so
 * there is no zoom cut on the X axis in either direction.
 */
export function planTimeframeSwap(params: {
  oldBars: readonly Candle[];
  oldRange: LogicalRange;
  oldSeconds: number;
  newBars: readonly Candle[];
  widthPx: number;
}): { start: LogicalRange; target: LogicalRange } | null {
  const { oldBars, oldRange, oldSeconds, newBars, widthPx } = params;
  if (oldBars.length === 0 || newBars.length === 0) return null;
  if (!Number.isFinite(oldRange.from) || !Number.isFinite(oldRange.to) || oldRange.to <= oldRange.from) return null;

  const oldTo = Math.min(Math.max(Math.floor(oldRange.to), 0), oldBars.length - 1);
  // Not clamped: a negative `from` is whitespace left of the data start, and
  // preserving it keeps the swap frame's layout identical to the old view.
  const oldFrom = Math.floor(oldRange.from);
  // Anchor on the old right-edge bar's CLOSE, not its open: the bar's visible
  // right edge is its close, and anchoring on the open (coarse -> fine) puts
  // the view a full old bar into the past — a backwards jerk before the glide.
  const anchorCloseTime = Number(oldBars[oldTo].time) + (oldSeconds > 0 ? oldSeconds : 0);
  const anchorIndex = Math.min(Math.max(firstIndexAtOrAfter(newBars, anchorCloseTime) - 1, 0), newBars.length - 1);
  const barsSpan = oldTo - oldFrom;
  const rightGap = oldRange.to - oldTo;
  const start: LogicalRange = { from: anchorIndex - barsSpan, to: anchorIndex + rightGap };
  return { start, target: restingRange(newBars, widthPx) };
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

/**
 * Vertical price-range zoom-out factor for the start of a timeframe glide,
 * scaled by timeframe distance in octaves and capped. Bigger moves (1m -> 1D)
 * start further out on Y than small ones (1m -> 15m), never enough to flatten.
 */
export function priceZoomOutFactor(oldSeconds: number, newSeconds: number): number {
  if (!(oldSeconds > 0) || !(newSeconds > 0)) return 1.15;
  const octaves = Math.abs(Math.log2(newSeconds / oldSeconds));
  return Math.min(MAX_Y_ZOOM_OUT_FACTOR, 1 + Y_ZOOM_OUT_PER_OCTAVE * octaves);
}

/** Expand a price range symmetrically around its midpoint by `factor`. */
export function expandPriceRange(range: PriceRange, factor: number): PriceRange {
  const mid = (range.from + range.to) / 2;
  const half = ((range.to - range.from) / 2) * factor;
  return { from: mid - half, to: mid + half };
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
