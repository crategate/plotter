import { describe, expect, it } from 'vitest';
import { easeInOutCubic, glideRange, planTimeframeFlip, restingBarCount, restingRange } from './viewportGlide';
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

describe('planTimeframeFlip', () => {
  const spacing = (widthPx: number, range: { from: number; to: number }) => widthPx / (range.to - range.from);

  it('makes the seam invisible: entry spacing matches on both grids', () => {
    // Hourly -> daily: the pre phase ends where the main phase begins, bar for bar.
    const plan = planTimeframeFlip({
      widthPx: 800,
      oldBars: bars(500, 3600),
      oldRange: { from: 350, to: 500 },
      oldSeconds: 3600,
      newBars: bars(200, 86_400),
      newSeconds: 86_400,
    });
    expect(plan).not.toBeNull();
    // Bars-per-pixel at the end of the pre phase equals the main phase's start.
    expect(spacing(800, plan!.pre.target)).toBeCloseTo(spacing(800, plan!.main.start));
    // Anchor: the main phase starts at the new-grid bar at/after the old right-edge time.
    // Old right edge = base + 499*3600s -> first daily bar at/after it is index 21.
    expect(plan!.main.start.to).toBe(21);
    expect(plan!.main.target).toEqual(restingRange(bars(200, 86_400), 800));
  });

  it('clamps entry spacing so coarse -> fine stays drawable', () => {
    const plan = planTimeframeFlip({
      widthPx: 800,
      oldBars: bars(50, 86_400),
      oldRange: { from: 10, to: 50 },
      oldSeconds: 86_400,
      newBars: bars(5000, 60),
      newSeconds: 60,
    });
    expect(plan).not.toBeNull();
    // Daily bars at 8px/1440 -> sub-pixel; clamped to 2px => span 400 on both grids.
    expect(plan!.pre.target.to - plan!.pre.target.from).toBeCloseTo(400);
    expect(plan!.main.start.to - plan!.main.start.from).toBeCloseTo(400);
  });

  it('clamps entry spacing so fine -> coarse never shows one whole-pane candle', () => {
    const plan = planTimeframeFlip({
      widthPx: 800,
      oldBars: bars(50, 60),
      oldRange: { from: 45, to: 50 },
      oldSeconds: 60,
      newBars: bars(200, 86_400),
      newSeconds: 86_400,
    });
    expect(plan).not.toBeNull();
    expect(plan!.main.start.to - plan!.main.start.from).toBeGreaterThanOrEqual(6); // pane/6 cap
  });

  it('returns null without usable old bars, ranges, or steps', () => {
    const fresh = bars(100, 60);
    const old = bars(10, 3600);
    const range = { from: 0, to: 10 };
    expect(planTimeframeFlip({ widthPx: 800, oldBars: [], oldRange: range, oldSeconds: 3600, newBars: fresh, newSeconds: 60 })).toBeNull();
    expect(planTimeframeFlip({ widthPx: 800, oldBars: old, oldRange: { from: NaN, to: 10 }, oldSeconds: 3600, newBars: fresh, newSeconds: 60 })).toBeNull();
    expect(planTimeframeFlip({ widthPx: 800, oldBars: old, oldRange: { from: 5, to: 5 }, oldSeconds: 3600, newBars: fresh, newSeconds: 60 })).toBeNull();
    expect(planTimeframeFlip({ widthPx: 800, oldBars: old, oldRange: range, oldSeconds: 0, newBars: fresh, newSeconds: 60 })).toBeNull();
    expect(planTimeframeFlip({ widthPx: 800, oldBars: old, oldRange: range, oldSeconds: 3600, newBars: [], newSeconds: 60 })).toBeNull();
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
