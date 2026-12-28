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
 * there is no zoom cut in either direction; the candles and indicator lines
 * just become the other timeframe's shape, then the viewport glides.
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
  // Preserve the old view's span in bars (pixel layout) and its right-edge
  // whitespace; anchor the right edge on the same time as before. `from` may
  // go negative near the array start — logical space extends there.
  const barsSpan = oldTo - oldFrom;
  const rightGap = oldRange.to - oldTo;
  const start: LogicalRange = { from: anchorIndex - barsSpan, to: anchorIndex + rightGap };
  return { start, target: restingRange(newBars, widthPx) };
}

/** House easing, shared with IndicatorManager's pane tweens. */
export function easeInOutCubic(progress: number): number {
  return progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
}

/**
 * Min/max of `values(item)` over items whose timestamp falls inside the
 * library's strict bar window for `range` (floor left, ceil right, clamped to
 * bars). Items are matched by time because `series.data()` omits whitespace.
 * Returns raw extremes without scaleMargins — `getVisibleRange()` omits them
 * too (margins apply in coordinate conversion). Null if nothing is in view.
 */
export function priceRangeInWindow<T extends { time: unknown }>(
  items: readonly T[],
  bars: readonly Candle[],
  range: LogicalRange,
  values: (item: T) => readonly (number | null | undefined)[],
): LogicalRange | null {
  if (bars.length === 0) return null;
  const from = Math.max(0, Math.floor(range.from));
  const to = Math.min(bars.length - 1, Math.ceil(range.to));
  if (from > to) return null;
  const timeFrom = Number(bars[from].time);
  const timeTo = Number(bars[to].time);
  let min = Infinity;
  let max = -Infinity;
  for (const item of items) {
    const t = Number(item.time);
    if (t < timeFrom || t > timeTo) continue;
    for (const v of values(item)) {
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  return min <= max ? { from: min, to: max } : null;
}

/** Union of per-series autoscale ranges on one price scale (mirrors autoscale merging). */
export function mergePriceRanges(ranges: readonly (LogicalRange | null)[]): LogicalRange | null {
  let from = Infinity;
  let to = -Infinity;
  for (const r of ranges) {
    if (r === null) continue;
    if (r.from < from) from = r.from;
    if (r.to > to) to = r.to;
  }
  if (!(from <= to)) return null;
  if (from === to) {
    const pad = Math.max(Math.abs(from) * 1e-8, 1e-8);
    return { from: from - pad, to: to + pad };
  }
  return { from, to };
}

/** Linear blend of two logical ranges at eased progress. */
export function glideRange(plan: { start: LogicalRange; target: LogicalRange }, eased: number): LogicalRange {
  return {
    from: plan.start.from + (plan.target.from - plan.start.from) * eased,
    to: plan.start.to + (plan.target.to - plan.start.to) * eased,
  };
}
