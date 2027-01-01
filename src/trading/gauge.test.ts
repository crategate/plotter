import { describe, expect, it } from 'vitest';
import { DEAD_ZONE_DEG, SWEEP_DEG, SWEEP_START_DEG, dialColor, formatGauge, gaugeAngleOf, gaugeFillOf, gaugeSpecFor, gaugeValueAtAngle, pctOff, tickFor, tpslTone } from './gauge';

describe('geometry constants', () => {
  it('reserves the bottom sixth as the dead wedge', () => {
    expect(DEAD_ZONE_DEG).toBe(60);
    expect(SWEEP_START_DEG).toBe(210); // min sits at bottom-left
    expect(SWEEP_DEG).toBe(300);
  });
});

describe('continuous sweep (min at lower-left → max at lower-right through the top)', () => {
  const price = gaugeSpecFor('price', 97_000);

  it('anchors 12 oclock on the venue mark price with a ±10% span', () => {
    expect(price.start).toBe(97_000);
    expect(price.nonlinear).toBe(true);
    expect(price.maxPct).toBe(10);
    expect(price.min).toBe(87_300);
    expect(price.max).toBe(106_700);
  });

  it('bottom-left is the minimum, the top is the anchor, bottom-right is the maximum', () => {
    expect(gaugeValueAtAngle(price, 210)).toBe(price.min);
    expect(gaugeValueAtAngle(price, 0)).toBe(price.start);
    expect(gaugeValueAtAngle(price, 150)).toBe(price.max);
    // Upper angles continue the sweep past the top: 330° ≡ -30°.
    expect(gaugeValueAtAngle(price, 330)).toBeLessThan(price.start);
  });

  it('never zips: crossing the top passes smoothly through the anchor', () => {
    const before = gaugeValueAtAngle(price, 350);
    const after = gaugeValueAtAngle(price, 10);
    // 350° and 10° straddle the anchor symmetrically (±~5° of dial ≈ tiny %).
    expect(Math.abs(before - price.start)).toBeLessThan(500);
    expect(Math.abs(after - price.start)).toBeLessThan(500);
    expect(before).toBeLessThan(price.start);
    expect(after).toBeGreaterThan(price.start);
  });

  it('is granular near the anchor and coarse at the ends', () => {
    // ±15° around the top ≈ ±1% (Kev: 11 to 1 oclock is the 1% zone).
    expect(Math.abs(gaugeValueAtAngle(price, 15) - price.start)).toBeLessThan(97_000 * 0.013);
    expect(Math.abs(gaugeValueAtAngle(price, 345) - price.start)).toBeLessThan(97_000 * 0.013);
    // Half deflection covers well under half the span.
    expect(gaugeValueAtAngle(price, 0 + 75)).toBeLessThan(price.start * 1.05);
    // Ends cap at ±10%.
    expect(gaugeValueAtAngle(price, 150)).toBe(price.max);
    expect(gaugeValueAtAngle(price, 210)).toBe(price.min);
  });

  it('inverts: the needle for a dialed price points back at the dial angle', () => {
    for (const angle of [210, 240, 270, 300, 330, 0, 30, 60, 90, 120, 150]) {
      const value = gaugeValueAtAngle(price, angle);
      expect(gaugeAngleOf(price, value)).toBeCloseTo(((angle % 360) + 360) % 360, 0);
    }
    expect(gaugeAngleOf(price, price.max)).toBeCloseTo(150, 5);
    expect(gaugeAngleOf(price, price.min)).toBeCloseTo(210, 5);
  });

  it('fills clockwise from the sweep start: min → 0°, max → 300°', () => {
    expect(gaugeFillOf(price, price.min)).toBe(0);
    expect(gaugeFillOf(price, price.start)).toBeCloseTo(150, 5);
    expect(gaugeFillOf(price, price.max)).toBeCloseTo(300, 5);
  });

  it('reports signed percent off the anchor', () => {
    expect(pctOff(price, 97_000)).toBe(0);
    expect(pctOff(price, 106_700)).toBeCloseTo(10, 1);
    expect(pctOff(price, 87_300)).toBeCloseTo(-10, 1);
  });
});

describe('TP/SL dials swing a wider ±25%', () => {
  const tp = gaugeSpecFor('tp', 100);
  it('spans 75..125 around a $100 anchor', () => {
    expect(tp.maxPct).toBe(25);
    expect(tp.min).toBe(75);
    expect(tp.max).toBe(125);
    expect(gaugeValueAtAngle(tp, 150)).toBe(125);
  });
});

describe('size and leverage: same sweep, linear scale', () => {
  const size = gaugeSpecFor('size');
  const leverage = gaugeSpecFor('leverage');

  it('runs min at 210° through top to max at 150°', () => {
    expect(gaugeValueAtAngle(size, 210)).toBe(25);
    expect(gaugeValueAtAngle(size, 0)).toBe(12_525); // top ≈ middle (JS rounds halves up)
    expect(gaugeValueAtAngle(size, 150)).toBe(25_000);
    expect(gaugeValueAtAngle(leverage, 210)).toBe(1);
    expect(gaugeValueAtAngle(leverage, 150)).toBe(50);
  });

  it('quantizes size to $25 and leverage to whole turns', () => {
    expect(gaugeValueAtAngle(size, 105)).toBe(21_250);
    expect(gaugeValueAtAngle(leverage, 105)).toBe(43); // 85% of the ladder
    expect(gaugeValueAtAngle(leverage, 315)).toBe(18); // 35% of the ladder
  });

  it('the dead wedge clamps to the nearer end', () => {
    expect(gaugeValueAtAngle(size, 160)).toBe(25_000); // nearer the max end
    expect(gaugeValueAtAngle(size, 205)).toBe(25); // nearer the min end
    expect(gaugeValueAtAngle(leverage, 180)).toBe(50);
  });

  it('reports needle angles and fill in place', () => {
    expect(gaugeAngleOf(size, 25)).toBe(210);
    expect(gaugeAngleOf(leverage, 50)).toBe(150);
    expect(gaugeAngleOf(leverage, 25)).toBeCloseTo(356.94, 1); // just shy of the top
    expect(gaugeFillOf(size, 25)).toBe(0);
    expect(gaugeFillOf(size, 25_000)).toBeCloseTo(300, 5);
  });

  it('caps the size dial at the account balance when known', () => {
    const capped = gaugeSpecFor('size', undefined, 8_000);
    expect(capped.max).toBe(8_000);
    expect(gaugeSpecFor('size', undefined, 40).max).toBe(50); // below one dial step: fallback
    expect(gaugeSpecFor('size').max).toBe(25_000);
  });
});

describe('tone ladder: white → blue → green/red', () => {
  it('white right at the market price', () => {
    expect(dialColor(0)).toBe('var(--ink)');
    expect(dialColor(0.005)).toBe('var(--ink)');
  });

  it('fades ink to blue over the first 1%', () => {
    expect(dialColor(0.5)).toContain('var(--signal-blue)');
    expect(dialColor(0.999)).toBe('color-mix(in oklab, var(--signal-blue) 100%, var(--ink))');
  });

  it('fades blue to green above 1% and to red below -1%, solid past 5%', () => {
    expect(dialColor(3)).toContain('var(--bull)');
    expect(dialColor(3)).toContain('var(--signal-blue)');
    expect(dialColor(-3)).toContain('var(--bear)');
    expect(dialColor(5)).toBe('var(--bull)');
    expect(dialColor(-5)).toBe('var(--bear)');
    expect(dialColor(9)).toBe('var(--bull)');
  });
});

describe('TP/SL tone follows profit, not compass direction', () => {
  it('a long take-profit glows bull above entry and bear below', () => {
    expect(tpslTone('tp', 'long', 100, 95)).toBe('bull');
    expect(tpslTone('tp', 'long', 90, 95)).toBe('bear');
  });

  it('a short take-profit glows bull BELOW entry', () => {
    expect(tpslTone('tp', 'short', 90, 95)).toBe('bull');
    expect(tpslTone('tp', 'short', 100, 95)).toBe('bear');
  });

  it('a stop loss reads bear wherever it is dialed', () => {
    expect(tpslTone('sl', 'long', 90, 95)).toBe('bear');
    expect(tpslTone('sl', 'long', 100, 95)).toBe('bear');
    expect(tpslTone('sl', 'short', 100, 95)).toBe('bear');
    expect(tpslTone('sl', 'short', 90, 95)).toBe('bear');
  });

  it('buy/sell sides read like long/short', () => {
    expect(tpslTone('tp', 'buy', 100, 95)).toBe('bull');
    expect(tpslTone('tp', 'sell', 90, 95)).toBe('bull');
  });
});

describe('specs and formatting', () => {
  it('keeps a sane offline fallback anchor', () => {
    const fallback = gaugeSpecFor('price');
    expect(fallback.start).toBe(100);
    expect(fallback.min).toBe(90);
    expect(fallback.max).toBe(110);
  });

  it('formats each dial in its own voice', () => {
    expect(formatGauge(gaugeSpecFor('price', 97_000), 96_500.5)).toBe('$96,500.5');
    expect(formatGauge(gaugeSpecFor('price', 97_000), 104_000)).toBe('$104,000');
    expect(formatGauge(gaugeSpecFor('leverage'), 50)).toBe('50x');
    expect(formatGauge(gaugeSpecFor('size'), 2500)).toBe('$2.5k');
    expect(formatGauge(gaugeSpecFor('size'), 425)).toBe('$425');
    expect(formatGauge(gaugeSpecFor('price', 104.5), 104.5)).toBe('$104.50');
  });

  it('coarsens the price tick as prices grow', () => {
    expect(tickFor(97_000)).toBe(1);
    expect(tickFor(1_050)).toBe(0.5);
    expect(tickFor(104.5)).toBe(0.05);
    expect(tickFor(3.2)).toBe(0.001);
    expect(tickFor(0.6)).toBe(0.001);
  });
});
