import { describe, expect, it } from 'vitest';
import { easeInOutCubic, glidePriceRange, glideRange, planTimeframeSwap, restingBarCount, restingRange, timeframeZoomOutFactor } from './viewportGlide';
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

describe('timeframeZoomOutFactor', () => {
  const cases = [
    { name: 'same timeframe has the smallest 1.1-octave baseline', oldSeconds: 300, newSeconds: 300, expected: 1 },
    { name: '1m to 15m starts moderately zoomed out', oldSeconds: 60, newSeconds: 900, expected: 1 + 0.1 * Math.log2(15) },
    { name: '5m to 1h differs from 1m to 15m', oldSeconds: 300, newSeconds: 3600, expected: 1 + 0.1 * Math.log2(12) },
    { name: '1m to 1D is capped so candles never shrink to a line', oldSeconds: 60, newSeconds: 86_400, expected: 1.65 },
  ];
  for (const c of cases) {
    it(c.name, () => expect(timeframeZoomOutFactor(c.oldSeconds, c.newSeconds)).toBeCloseTo(c.expected, 10));
  }

  it('gives a bigger start span for 1m->1D than for 1m->15m', () => {
    expect(timeframeZoomOutFactor(60, 86_400)).toBeGreaterThan(timeframeZoomOutFactor(60, 900));
  });
});

describe('planTimeframeSwap', () => {
  it('starts as a wider, midpoint-centered version of the resting window and lands on target', () => {
    const old = bars(500, 3600);
    const fresh = bars(200, 86_400);
    const plan = planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: 350, to: 500 }, oldSeconds: 3600, newBars: fresh, newSeconds: 86_400 });
    expect(plan).not.toBeNull();
    const target = restingRange(fresh, 800);
    const zoomOut = timeframeZoomOutFactor(3600, 86_400);
    const mid = (target.from + target.to) / 2;
    expect((plan!.start.from + plan!.start.to) / 2).toBeCloseTo(mid, 10);
    expect(plan!.start.to - plan!.start.from).toBeCloseTo((target.to - target.from) * zoomOut, 10);
    expect(plan!.target).toEqual(target);
  });

  it('returns null without usable old bars or a valid old range', () => {
    const fresh = bars(100, 60);
    const old = bars(10, 3600);
    expect(planTimeframeSwap({ widthPx: 800, oldBars: [], oldRange: { from: 0, to: 10 }, oldSeconds: 3600, newBars: fresh, newSeconds: 60 })).toBeNull();
    expect(planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: NaN, to: 10 }, oldSeconds: 3600, newBars: fresh, newSeconds: 60 })).toBeNull();
    expect(planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: 5, to: 5 }, oldSeconds: 3600, newBars: fresh, newSeconds: 60 })).toBeNull();
    expect(planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: 0, to: 10 }, oldSeconds: 3600, newBars: [], newSeconds: 60 })).toBeNull();
  });
});

describe('glidePriceRange', () => {
  const plan = { start: { from: 10, to: 30 }, target: { from: 100, to: 200 } };

  it('starts at the start price range and lands exactly on the target', () => {
    expect(glidePriceRange(plan, 0)).toEqual({ from: 10, to: 30 });
    expect(glidePriceRange(plan, 1)).toEqual({ from: 100, to: 200 });
  });

  it('interpolates bounds linearly and independently of index glide', () => {
    expect(glidePriceRange(plan, 0.5)).toEqual({ from: 55, to: 115 });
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
