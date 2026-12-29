import { describe, expect, it } from 'vitest';
import { axisLabelOpacity, easeInOutCubic, expandPriceRange, flattenScaleAt, glidePriceRange, glideRange, PEAK_COMPRESS_OPACITY, PEAK_FLATTEN_SCALE, planTimeframeSwap, restingBarCount, restingRange, swapCanvasOpacity, swapZoomStep, Y_COMPRESS_FACTOR } from './viewportGlide';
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
    expect(range).toEqual({ from: 200, to: 305 });
  });

  it('clamps at zero when the bar count is smaller than the resting count', () => {
    const range = restingRange(bars(30, 3600), 800);
    expect(range).toEqual({ from: 0, to: 35 });
  });
});

describe('expandPriceRange and Y_COMPRESS_FACTOR', () => {
  it('uses a strong compression factor that flattens candles to ~11% pane height', () => {
    expect(Y_COMPRESS_FACTOR).toBeGreaterThanOrEqual(8);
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

describe('swapZoomStep', () => {
  const cases = [
    { elapsed: 0, phase: 'out', eased: 0 },
    { elapsed: 70, phase: 'out', eased: 0.5 },
    { elapsed: 140, phase: 'in', eased: 0 },
    { elapsed: 240, phase: 'in', eased: 0.5 },
  ];
  for (const c of cases) {
    it(`t=${c.elapsed}ms is phase ${c.phase} at eased ${c.eased}`, () => {
      const step = swapZoomStep(c.elapsed, 140, 200);
      expect(step?.phase).toBe(c.phase);
      expect(step?.eased).toBeCloseTo(c.eased, 10);
    });
  }

  it('ends at out+in total duration', () => {
    expect(swapZoomStep(339.9, 140, 200)).not.toBeNull();
    expect(swapZoomStep(340, 140, 200)).toBeNull();
  });
});

describe('swapCanvasOpacity', () => {
  it('dims smoothly from 1 to peak on squash and back to 1 on expand with no snap at the swap', () => {
    expect(swapCanvasOpacity({ phase: 'out', eased: 0 })).toBe(1);
    expect(swapCanvasOpacity({ phase: 'out', eased: 1 })).toBeCloseTo(PEAK_COMPRESS_OPACITY, 10);
    expect(swapCanvasOpacity({ phase: 'in', eased: 0 })).toBeCloseTo(PEAK_COMPRESS_OPACITY, 10);
    expect(swapCanvasOpacity({ phase: 'in', eased: 1 })).toBe(1);
    const samples = Array.from({ length: 11 }, (_, i) => i / 10);
    for (let i = 1; i < samples.length; i++) {
      expect(swapCanvasOpacity({ phase: 'out', eased: samples[i] })).toBeLessThan(swapCanvasOpacity({ phase: 'out', eased: samples[i - 1] }));
      expect(swapCanvasOpacity({ phase: 'in', eased: samples[i] })).toBeGreaterThan(swapCanvasOpacity({ phase: 'in', eased: samples[i - 1] }));
    }
  });

  it('fades deeper and faster than a linear fade (front-loaded drop, dramatic peak dim)', () => {
    expect(PEAK_COMPRESS_OPACITY).toBeLessThanOrEqual(0.12);
    expect(swapCanvasOpacity({ phase: 'out', eased: 0.4 })).toBeLessThan(1 - (1 - PEAK_COMPRESS_OPACITY) * 0.4);
  });
});

describe('flattenScaleAt and axisLabelOpacity', () => {
  it('squashes scaleY from 1 to a thin band and back continuously at the swap', () => {
    expect(flattenScaleAt({ phase: 'out', eased: 0 })).toBe(1);
    expect(flattenScaleAt({ phase: 'out', eased: 1 })).toBeCloseTo(PEAK_FLATTEN_SCALE, 10);
    expect(flattenScaleAt({ phase: 'in', eased: 0 })).toBeCloseTo(PEAK_FLATTEN_SCALE, 10);
    expect(flattenScaleAt({ phase: 'in', eased: 1 })).toBe(1);
    expect(PEAK_FLATTEN_SCALE).toBeLessThan(0.06);
  });

  it('never moves axis labels — only fades them to 0 early and back to 1 late', () => {
    expect(axisLabelOpacity({ phase: 'out', eased: 0 })).toBe(1);
    expect(axisLabelOpacity({ phase: 'out', eased: 0.6 })).toBe(0);
    expect(axisLabelOpacity({ phase: 'out', eased: 1 })).toBe(0);
    expect(axisLabelOpacity({ phase: 'in', eased: 0 })).toBe(0);
    expect(axisLabelOpacity({ phase: 'in', eased: 0.1 })).toBe(0);
    expect(axisLabelOpacity({ phase: 'in', eased: 0.6 })).toBeCloseTo(0.5, 10);
    expect(axisLabelOpacity({ phase: 'in', eased: 1 })).toBe(1);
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

describe('parameterized flatten curves (dev panel live tuning)', () => {
  it('honours custom peak scale, peak opacity, fade power and axis fade bounds', () => {
    expect(flattenScaleAt({ phase: 'in', eased: 0 }, 0.2)).toBeCloseTo(0.2, 10);
    expect(flattenScaleAt({ phase: 'in', eased: 1 }, 0.2)).toBe(1);
    expect(swapCanvasOpacity({ phase: 'out', eased: 1 }, 0.5, 0.6)).toBeCloseTo(0.5, 10);
    expect(swapCanvasOpacity({ phase: 'in', eased: 0 }, 0.5, 0.6)).toBeCloseTo(0.5, 10);
    expect(axisLabelOpacity({ phase: 'out', eased: 0.4 }, 0.4, 0.2)).toBe(0);
    expect(axisLabelOpacity({ phase: 'in', eased: 0.1 }, 0.4, 0.1)).toBe(0);
    expect(axisLabelOpacity({ phase: 'in', eased: 1 }, 0.4, 0.1)).toBe(1);
  });
});
