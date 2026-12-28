import { describe, expect, it } from 'vitest';
import { easeInOutCubic, glideRange, mergePriceRanges, planTimeframeSwap, priceRangeInWindow, restingBarCount, restingRange, type LogicalRange } from './viewportGlide';
import type { Candle } from '../types/market';

function bars(count: number, stepSeconds: number, startTime = 1_700_000_000): Candle[] {
  return Array.from({ length: count }, (_, index) => {
    const time = (startTime + index * stepSeconds) as Candle['time'];
    return { time, open: 10, high: 11, low: 9, close: 10.5 };
  });
}

describe('restingBarCount', () => {
  it('fills the pane at the resting bar spacing', () => {
    expect(restingBarCount(800)).toBe(100);
  });

  it('clamps to the bar-count limits on extreme widths', () => {
    expect(restingBarCount(4000)).toBe(220);
    expect(restingBarCount(120)).toBe(40);
    expect(restingBarCount(0)).toBe(40);
  });
});

describe('restingRange', () => {
  it('shows the newest bars with right-edge whitespace for projections', () => {
    const range = restingRange(bars(300, 3600), 800);
    expect(range).toEqual({ from: 200, to: 312 });
  });

  it('clamps at zero when the bar count is smaller than the resting count', () => {
    const range = restingRange(bars(30, 3600), 800);
    expect(range).toEqual({ from: 0, to: 42 });
  });
});

describe('planTimeframeSwap', () => {
  it('preserves the old view span in bars, anchored on the old right-edge close', () => {
    // Hourly -> daily: swap frame shows the same number of bars at the same
    // spacing, anchored on the old right-edge close (no zoom cut).
    const old = bars(500, 3600);
    const fresh = bars(200, 86_400);
    const plan = planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: 350, to: 500 }, oldSeconds: 3600, newBars: fresh });
    expect(plan).not.toBeNull();
    // Old right-edge close = base + 500*3600s, inside daily bar 20
    // (base+20*86400 <= close < base+21*86400); the old view's 1 bar of right
    // whitespace (to = 500) is preserved (+1).
    expect(plan!.start.to).toBe(21);
    // Same 149-bar span as the old view (350..499): `from` = 20 - 149.
    expect(plan!.start.from).toBe(20 - 149);
    expect(plan!.target).toEqual(restingRange(fresh, 800));
  });

  it('anchors on the close so coarse -> fine does not jump backwards', () => {
    // 4h -> 5m: anchoring on the old bar's open would put the right edge ~48
    // five-minute bars in the past; anchoring on the close lands on the last bar.
    const old = bars(500, 14_400);
    const fresh = bars(30_000, 300);
    const plan = planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: 350, to: 500 }, oldSeconds: 14_400, newBars: fresh });
    expect(plan).not.toBeNull();
    // Old close = base + 500*14400 = base + 24000*300 -> last 5m bar < close is index 23999.
    expect(plan!.start.to).toBe(23_999 + 1); // + the preserved right whitespace
    expect(plan!.start.from).toBe(23_999 - 149);
  });

  it('preserves the old right-edge whitespace', () => {
    const plan = planTimeframeSwap({
      widthPx: 800,
      oldBars: bars(100, 3600),
      oldRange: { from: -12, to: 100 }, // 12 bars of projection whitespace on the left
      oldSeconds: 3600,
      newBars: bars(100, 3600),
    });
    expect(plan).not.toBeNull();
    // Layout preserved 1:1: same 112-unit span (-12..100) around the anchor.
    expect(plan!.start).toEqual({ from: -12, to: 100 });
  });

  it('returns null without usable old bars or a valid old range', () => {
    const fresh = bars(100, 60);
    const old = bars(10, 3600);
    expect(planTimeframeSwap({ widthPx: 800, oldBars: [], oldRange: { from: 0, to: 10 }, oldSeconds: 3600, newBars: fresh })).toBeNull();
    expect(planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: NaN, to: 10 }, oldSeconds: 3600, newBars: fresh })).toBeNull();
    expect(planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: 5, to: 5 }, oldSeconds: 3600, newBars: fresh })).toBeNull();
    expect(planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: 0, to: 10 }, oldSeconds: 3600, newBars: [] })).toBeNull();
  });
});

describe('priceRangeInWindow and mergePriceRanges', () => {
  const bars: Candle[] = [
    { time: 10 as Candle['time'], open: 10, high: 12, low: 8, close: 10 },
    { time: 20 as Candle['time'], open: 10, high: 15, low: 7, close: 10 },
    { time: 30 as Candle['time'], open: 10, high: 14, low: 9, close: 10 },
    { time: 40 as Candle['time'], open: 10, high: 20, low: 5, close: 10 },
    { time: 50 as Candle['time'], open: 10, high: 13, low: 6, close: 10 },
  ];
  const lowHigh = (b: Candle) => [b.low, b.high];
  // Series with leading whitespace omitted from data() (like SMA): times 30..50 only.
  const lineData = [
    { time: 30, value: 100 },
    { time: 40, value: 90 },
    { time: 50, value: 80 },
  ];

  type Row = { time: number | Candle['time']; low?: number; high?: number; value?: number };
  const candleValues = (i: Row): number[] => [i.low ?? NaN, i.high ?? NaN];
  const lineValues = (i: Row): (number | undefined)[] => [i.value];
  const cases: Array<{ name: string; items: Row[]; bars: Candle[]; range: LogicalRange; values: (i: Row) => (number | undefined)[]; expected: LogicalRange | null }> = [
    { name: 'candle min low / max high on integer window', items: bars, bars, range: { from: 1, to: 2 }, values: candleValues, expected: { from: 7, to: 15 } },
    { name: 'floors left and ceils right like the library strict range', items: bars, bars, range: { from: 1.2, to: 2.1 }, values: candleValues, expected: { from: 5, to: 20 } },
    { name: 'clamps out-of-bounds indices to the bar array', items: bars, bars, range: { from: -10, to: 99 }, values: candleValues, expected: { from: 5, to: 20 } },
    { name: 'matches whitespace-trimmed line data by timestamp', items: lineData, bars, range: { from: 1, to: 3 }, values: lineValues, expected: { from: 90, to: 100 } },
    { name: 'returns null when no bar overlaps the window', items: bars, bars, range: { from: 50, to: 60 }, values: candleValues, expected: null },
    { name: 'returns null for empty bars', items: [], bars: [], range: { from: 0, to: 10 }, values: candleValues, expected: null },
  ];

  for (const c of cases) {
    it(c.name, () => {
      expect(priceRangeInWindow(c.items, c.bars, c.range, c.values)).toEqual(c.expected);
    });
  }

  const mergeCases: Array<{ name: string; input: (LogicalRange | null)[]; expected: LogicalRange | null }> = [
    { name: 'merges candle and overlay extremes', input: [{ from: 40800, to: 61433 }, { from: 48000, to: 69348 }], expected: { from: 40800, to: 69348 } },
    { name: 'skips null series ranges', input: [null, { from: 5, to: 9 }], expected: { from: 5, to: 9 } },
    { name: 'returns null when all series ranges are null', input: [null, null], expected: null },
  ];
  for (const c of mergeCases) {
    it(c.name, () => {
      expect(mergePriceRanges(c.input)).toEqual(c.expected);
    });
  }

  it('expands a degenerate single-point merged range slightly', () => {
    const merged = mergePriceRanges([{ from: 50, to: 50 }])!;
    expect(merged.from).toBeLessThan(50);
    expect(merged.to).toBeGreaterThan(50);
  });

  it('glides linearly between old and target price ranges via glideRange', () => {
    const start = priceRangeInWindow(bars, bars, { from: 0, to: 1 }, lowHigh)!;
    const target = priceRangeInWindow(bars, bars, { from: 3, to: 4 }, lowHigh)!;
    expect(glideRange({ start, target }, 0.5)).toEqual({ from: (start.from + target.from) / 2, to: (start.to + target.to) / 2 });
  });
});

describe('glideRange and easeInOutCubic', () => {
  const plan = { start: { from: 0, to: 100 }, target: { from: 50, to: 300 } };

  it('starts at the start range and lands exactly on the target', () => {
    expect(glideRange(plan, easeInOutCubic(0))).toEqual({ from: 0, to: 100 });
    expect(glideRange(plan, easeInOutCubic(1))).toEqual({ from: 50, to: 300 });
  });

  it('passes through the midpoint of both ranges', () => {
    expect(glideRange(plan, easeInOutCubic(0.5))).toEqual({ from: 25, to: 200 });
  });

  it('eases in and out around 0.5', () => {
    expect(easeInOutCubic(0.25)).toBeCloseTo(0.0625);
    expect(easeInOutCubic(0.75)).toBeCloseTo(0.9375);
  });
});
