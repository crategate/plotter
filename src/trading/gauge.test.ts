import { describe, expect, it } from 'vitest';
import { CENTERED_SWEEP_DEG, DEAD_ZONE_DEG, LINEAR_START_DEG, dialColor, formatGauge, gaugeAngleOf, gaugeFillOf, gaugeSpecFor, gaugeValueAtAngle, pctOff, tpslTone, tickFor } from './gauge';

describe('geometry constants', () => {
  it('reserves the bottom sixth as the dead wedge', () => {
    expect(DEAD_ZONE_DEG).toBe(60);
    expect(CENTERED_SWEEP_DEG).toBe(150);
    expect(LINEAR_START_DEG).toBe(210);
  });
});

describe('centered price dials (nonlinear)', () => {
  const price = gaugeSpecFor('price', 97_000);

  it('anchors 12 oclock on the venue mark price with a ±10% span', () => {
    expect(price.start).toBe(97_000);
    expect(price.mode).toBe('centered');
    expect(price.nonlinear).toBe(true);
    expect(price.maxPct).toBe(10);
    expect(price.min).toBe(87_300);
    expect(price.max).toBe(106_700);
  });

  it('is granular near the mid and coarse at the ends', () => {
    // ±30° of the ±150° sweep is ~±1% (tick grid may round a dollar).
    expect(Math.abs(gaugeValueAtAngle(price, 30) - 97_000 * 1.01)).toBeLessThan(5);
    expect(Math.abs(gaugeValueAtAngle(price, -30) - 97_000 * 0.99)).toBeLessThan(5);
    // Half deflection covers well under half the span.
    expect(gaugeValueAtAngle(price, 75)).toBeLessThan(97_000 * 1.045);
    // Full deflection caps at ±10%.
    expect(gaugeValueAtAngle(price, 150)).toBe(106_700);
    expect(gaugeValueAtAngle(price, -150)).toBe(87_300);
    // Over-swing clamps.
    expect(gaugeValueAtAngle(price, 400)).toBe(price.max);
    // Mid stays exact.
    expect(gaugeValueAtAngle(price, 0)).toBe(97_000);
  });

  it('inverts: the needle for a dialed price points back near the dial angle', () => {
    for (const angle of [-120, -60, -30, 0, 30, 60, 120, 150]) {
      const value = gaugeValueAtAngle(price, angle);
      expect(gaugeAngleOf(price, value)).toBeCloseTo(angle, 0);
    }
    expect(gaugeAngleOf(price, price.max)).toBeCloseTo(150, 5);
    expect(gaugeAngleOf(price, price.min)).toBeCloseTo(-150, 5);
  });

  it('fills from the anchor toward the needle, signed per side', () => {
    expect(gaugeFillOf(price, 97_000)).toBe(0);
    expect(gaugeFillOf(price, price.max)).toBeCloseTo(150, 5);
    expect(gaugeFillOf(price, price.min)).toBeCloseTo(-150, 5);
  });

  it('reports signed percent off the anchor', () => {
    expect(pctOff(price, 97_000)).toBe(0);
    expect(pctOff(price, 106_700)).toBeCloseTo(10, 1);
    expect(pctOff(price, 87_300)).toBeCloseTo(-10, 1);
  });
});

describe('centered TP/SL dials swing a wider ±25%', () => {
  const tp = gaugeSpecFor('tp', 100);
  expect(tp.maxPct).toBe(25);
  it('spans 75..125 around a $100 anchor', () => {
    expect(tp.min).toBe(75);
    expect(tp.max).toBe(125);
    expect(gaugeValueAtAngle(tp, 150)).toBe(125);
  });
});

describe('linear dials (size, leverage)', () => {
  const size = gaugeSpecFor('size');
  const leverage = gaugeSpecFor('leverage');

  it('runs min at lower-left (210°) clockwise through top to max at lower-right (150°)', () => {
    expect(gaugeValueAtAngle(size, 210)).toBe(25);
    expect(gaugeValueAtAngle(size, 0)).toBe(12_525); // top ≈ middle of the scale (JS rounds halves up)
    expect(gaugeValueAtAngle(size, 150)).toBe(25_000);
    expect(gaugeValueAtAngle(leverage, 210)).toBe(1);
    expect(gaugeValueAtAngle(leverage, 150)).toBe(50);
  });

  it('quantizes size to $25 and leverage to whole turns', () => {
    expect(gaugeValueAtAngle(size, 105)).toBe(21_250);
    expect(gaugeValueAtAngle(leverage, 105)).toBe(43); // 85% of the way up the ladder
    expect(gaugeValueAtAngle(leverage, 315)).toBe(18); // 35% of the way up the ladder
  });

  it('the dead wedge at the bottom clamps to the nearer end', () => {
    expect(gaugeValueAtAngle(size, 180)).toBe(25_000); // 180 is nearer the 150 max end
    expect(gaugeValueAtAngle(size, 205)).toBe(25); // 205 is nearer the 210 min end
    expect(gaugeValueAtAngle(leverage, 176)).toBe(50);
  });

  it('reports needle angles in place', () => {
    expect(gaugeAngleOf(size, 25)).toBe(210);
    expect(gaugeAngleOf(leverage, 50)).toBe(150);
    expect(gaugeAngleOf(leverage, 25)).toBeCloseTo(356.94, 1); // just shy of the top
    expect(gaugeFillOf(size, 25)).toBe(0);
    expect(gaugeFillOf(size, 25_000)).toBeCloseTo(300, 5);
    expect(gaugeFillOf(size, 12_525)).toBeCloseTo(150.15, 1);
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
