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
/** Entry-state clamps: new-grid bars never thinner than 2px or fatter than pane/6. */
const MIN_ENTRY_SPACING_PX = 2;
const MIN_ENTRY_BARS = 6;

/** One phase of the flip: an eased glide between two logical ranges. */
export interface GlidePhase {
  start: LogicalRange;
  target: LogicalRange;
}

/**
 * Timeframe-switch plan using the flip technique (first, last, inverse play):
 *
 * 1. `pre` — on the OLD data, ease the old viewport into an entry state whose
 *    bar spacing equals what the new grid's entry state will show. At the seam
 *    the bars land on identical x positions and widths, so the data swap is
 *    invisible — the candles just become the other timeframe's bodies.
 * 2. `main` — on the NEW data, ease from that entry state out to the resting
 *    view (the inverse of the pre motion).
 */
export function planTimeframeFlip(params: {
  widthPx: number;
  oldBars: readonly Candle[];
  oldRange: LogicalRange;
  oldSeconds: number;
  newBars: readonly Candle[];
  newSeconds: number;
}): { pre: GlidePhase; main: GlidePhase } | null {
  const { widthPx, oldBars, oldRange, oldSeconds, newBars, newSeconds } = params;
  if (oldBars.length === 0 || newBars.length === 0) return null;
  if (!Number.isFinite(oldRange.from) || !Number.isFinite(oldRange.to) || oldRange.to <= oldRange.from) return null;
  if (!(oldSeconds > 0) || !(newSeconds > 0)) return null;

  const oldTo = Math.min(Math.max(Math.floor(oldRange.to), 0), oldBars.length - 1);
  const anchorTime = Number(oldBars[oldTo].time);
  const anchorIndex = Math.min(firstIndexAtOrAfter(newBars, anchorTime), newBars.length - 1);

  // Entry spacing carries the old view's pixels-per-time onto the new grid so
  // the swap at the seam is invisible. Clamped to a drawable range: coarse ->
  // fine can imply sub-pixel spacing, fine -> coarse whole-pane candles.
  const ratio = newSeconds / oldSeconds;
  const oldSpacing = widthPx / (oldRange.to - oldRange.from);
  const entrySpacing = Math.min(Math.max(oldSpacing * ratio, MIN_ENTRY_SPACING_PX), widthPx / MIN_ENTRY_BARS);
  const entrySpan = widthPx / entrySpacing;

  return {
    pre: { start: { from: oldRange.from, to: oldRange.to }, target: { from: oldTo - entrySpan, to: oldTo } },
    main: { start: { from: anchorIndex - entrySpan, to: anchorIndex }, target: restingRange(newBars, widthPx) },
  };
}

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
