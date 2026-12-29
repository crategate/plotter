import { describe, expect, it } from 'vitest';
import { easeInOutCubic, expandPriceRange, glidePriceRange, glideRange, planTimeframeSwap, priceZoomOutFactor, restingBarCount, restingRange } from './viewportGlide';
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

describe('priceZoomOutFactor and expandPriceRange', () => {
  const cases = [
    { name: 'same timeframe has baseline 1', oldSeconds: 300, newSeconds: 300, expected: 1 },
    { name: '1m to 15m starts gently zoomed out on Y', oldSeconds: 60, newSeconds: 900, expected: 1 + 0.06 * Math.log2(15) },
    { name: '1m to 1D is capped so candles never flatten', oldSeconds: 60, newSeconds: 86_400, expected: 1.45 },
  ];
  for (const c of cases) {
    it(c.name, () => expect(priceZoomOutFactor(c.oldSeconds, c.newSeconds)).toBeCloseTo(c.expected, 10));
  }

  it('makes 1m->1D start further out on Y than 1m->15m, always >= 1', () => {
    expect(priceZoomOutFactor(60, 86_400)).toBeGreaterThan(priceZoomOutFactor(60, 900));
    for (const r of [1, 1.2, 12, 1440]) expect(priceZoomOutFactor(60, 60 * r)).toBeGreaterThanOrEqual(1);
  });

  it('expands a price range around its midpoint symmetrically', () => {
    expect(expandPriceRange({ from: 100, to: 200 }, 1.5)).toEqual({ from: 75, to: 225 });
  });
});

describe('planTimeframeSwap', () => {
  it('preserves the old view span in bars, anchored on the old right-edge close (no X zoom cut)', () => {
    const old = bars(500, 3600);
    const fresh = bars(200, 86_400);
    const plan = planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: 350, to: 500 }, oldSeconds: 3600, newBars: fresh });
    expect(plan).not.toBeNull();
    expect(plan!.start.to).toBe(21);
    expect(plan!.start.from).toBe(20 - 149);
    expect(plan!.target).toEqual(restingRange(fresh, 800));
  });

  it('anchors on the close so coarse -> fine does not jump backwards on X', () => {
    const old = bars(500, 14_400);
    const fresh = bars(30_000, 300);
    const plan = planTimeframeSwap({ widthPx: 800, oldBars: old, oldRange: { from: 350, to: 500 }, oldSeconds: 14_400, newBars: fresh });
    expect(plan).not.toBeNull();
    expect(plan!.start.to).toBe(23_999 + 1);
    expect(plan!.start.from).toBe(23_999 - 149);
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
