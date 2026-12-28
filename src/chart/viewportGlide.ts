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
/** Clamp on the glide's start span in bars: bars never thinner than ~2px or fatter than pane/12. */
const MIN_START_SPAN_BARS = 12;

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
 * Maps the old timeframe's viewport onto the new bars by time (logical indices
 * are meaningless across timeframes) and returns the glide plan: a start range
 * that shows the same time window compressed into the new bar grid, and the
 * resting target range.
 */
export function planTimeframeGlide(params: {
  widthPx: number;
  oldBars: readonly Candle[];
  oldRange: LogicalRange;
  newBars: readonly Candle[];
}): { start: LogicalRange; target: LogicalRange } | null {
  const { widthPx, oldBars, oldRange, newBars } = params;
  if (oldBars.length === 0 || newBars.length === 0) return null;
  if (!Number.isFinite(oldRange.from) || !Number.isFinite(oldRange.to)) return null;

  const oldTo = Math.min(Math.max(Math.floor(oldRange.to), 0), oldBars.length - 1);
  const oldFrom = Math.min(Math.max(Math.floor(oldRange.from), 0), oldBars.length - 1);
  const anchorTime = Number(oldBars[oldTo].time);
  const leftTime = Number(oldBars[oldFrom].time);

  const anchorIndex = Math.min(firstIndexAtOrAfter(newBars, anchorTime), newBars.length - 1);
  const leftIndex = firstIndexAtOrAfter(newBars, leftTime);
  // Same time window on the new grid; clamped so bars stay drawable (coarse
  // -> fine can imply thousands of bars, fine -> coarse a handful of huge ones).
  const span = Math.max(MIN_START_SPAN_BARS, anchorIndex - leftIndex);
  // from may go negative when the anchor sits near the array start; logical
  // space extends there and the glide pulls it back to the resting target.
  const start: LogicalRange = { from: anchorIndex - span, to: anchorIndex };

  return { start, target: restingRange(newBars, widthPx) };
}

/** House easing, shared with IndicatorManager's pane tweens. */
export function easeInOutCubic(progress: number): number {
  return progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
}

/** Linear blend of two logical ranges at eased progress. */
export function glideRange(plan: { start: LogicalRange; target: LogicalRange }, eased: number): LogicalRange {
  return {
    from: plan.start.from + (plan.target.from - plan.start.from) * eased,
    to: plan.start.to + (plan.target.to - plan.start.to) * eased,
  };
}
