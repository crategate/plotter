import { describe, expect, it } from 'vitest';
import { easeInOutCubic, glidePriceRange, glideRange, planTimeframeSwap, restingBarCount, restingRange } from './viewportGlide';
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
