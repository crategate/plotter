import { describe, expect, it } from 'vitest';
import { easeInOutCubic, glideRange, planTimeframeGlide, restingBarCount, restingRange } from './viewportGlide';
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

describe('planTimeframeGlide', () => {
  it('anchors the start range on the old viewport times, mapped onto the new grid', () => {
    const old = bars(400, 3600);
    const fresh = bars(24_000, 60); // covers the same span as the hourly bars, minute-resolved
    // Old viewport: last 150 hourly bars (times 250..399 in the new minute grid).
    const plan = planTimeframeGlide({ widthPx: 800, oldBars: old, oldRange: { from: 250, to: 400 }, newBars: fresh });
    expect(plan).not.toBeNull();
    expect(plan!.start.to).toBe(23_940); // anchor: bar at/after the old right-edge time
    expect(plan!.start.from).toBe(15_000); // same time window on the finer grid
    expect(plan!.target).toEqual(restingRange(fresh, 800));
  });

  it('anchors on the last bar when the old right edge extends past the new data', () => {
    const plan = planTimeframeGlide({
      widthPx: 800,
      oldBars: bars(100, 3600),
      oldRange: { from: 0, to: 105 },
      newBars: bars(100, 3600),
    });
    expect(plan!.start.to).toBe(99);
  });

  it('clamps the start span to a drawable width', () => {
    // One daily bar spans 1440 minute bars; the same time window is far too wide to draw.
    const plan = planTimeframeGlide({
      widthPx: 800,
      oldBars: bars(50, 86_400),
      oldRange: { from: 10, to: 50 },
      newBars: bars(5000, 60),
    });
    expect(plan).not.toBeNull();
    expect(plan!.start.to - plan!.start.from).toBeLessThanOrEqual(800); // ~2px bars on an 800px pane
  });

  it('grows the span up to the minimum when the new grid is coarser', () => {
    const plan = planTimeframeGlide({
      widthPx: 800,
      oldBars: bars(50, 60),
      oldRange: { from: 45, to: 50 },
      newBars: bars(200, 86_400),
    });
    expect(plan).not.toBeNull();
    expect(plan!.start.to - plan!.start.from).toBeGreaterThanOrEqual(12); // bars never thinner than ~pane/12
  });

  it('returns null without usable old bars or a valid old range', () => {
    const fresh = bars(100, 60);
    expect(planTimeframeGlide({ widthPx: 800, oldBars: [], oldRange: { from: 0, to: 10 }, newBars: fresh })).toBeNull();
    expect(planTimeframeGlide({ widthPx: 800, oldBars: bars(10, 60), oldRange: { from: NaN, to: 10 }, newBars: fresh })).toBeNull();
    expect(planTimeframeGlide({ widthPx: 800, oldBars: bars(10, 60), oldRange: { from: 0, to: 10 }, newBars: [] })).toBeNull();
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
