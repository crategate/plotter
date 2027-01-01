import { describe, expect, it } from 'vitest';
import { DEAD_ZONE_DEG, SWEEP_DEG, SWEEP_START_DEG, degFromPct, dialColor, dialLadderColor, dialMaskGradient, dialPaintGradient, dialToneFor, formatGauge, gaugeAngleOf, gaugeSpecFor, gaugeSpanOf, gaugeValueAtAngle, pctOff, tickFor, tpslTone } from './gauge';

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

  it('reveals from the anchor: min → nothing, anchor → nothing, max → the whole above-side', () => {
    expect(gaugeSpanOf(price, price.min)).toEqual({ ccw: 150, cw: 0 });
    expect(gaugeSpanOf(price, price.start)).toEqual({ ccw: 0, cw: 0 });
    expect(gaugeSpanOf(price, price.max)).toEqual({ ccw: 0, cw: 150 });
  });

  it('reveals ccw below the anchor and cw above it', () => {
    const below = gaugeSpanOf(price, price.start * 0.95);
    expect(below.cw).toBe(0);
    expect(below.ccw).toBeGreaterThan(0);
    expect(below.ccw).toBeLessThan(150);
    const above = gaugeSpanOf(price, price.start * 1.05);
    expect(above.ccw).toBe(0);
    expect(above.cw).toBeGreaterThan(0);
    expect(above.cw).toBeLessThan(150);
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

  it('reports needle angles and span in place', () => {
    expect(gaugeAngleOf(size, 25)).toBe(210);
    expect(gaugeAngleOf(leverage, 50)).toBe(150);
    expect(gaugeAngleOf(leverage, 25)).toBeCloseTo(356.94, 1); // just shy of the top
    expect(gaugeSpanOf(size, 25)).toEqual({ ccw: 0, cw: 0 });
    expect(gaugeSpanOf(size, 25_000).cw).toBeCloseTo(300, 5);
    expect(gaugeSpanOf(size, 12_512).cw).toBeCloseTo(150, 0);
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

  it('blue hands off to the side color by ~2.5% (Kev: saturated by 2-3%)', () => {
    expect(dialColor(1.5)).toContain('var(--bull)');
    expect(dialColor(1.5)).toContain('var(--signal-blue)');
    expect(dialColor(-1.5)).toContain('var(--bear)');
    expect(dialColor(2.5)).toBe('var(--bull)');
    expect(dialColor(-2.5)).toBe('var(--bear)');
    expect(dialColor(9)).toBe('var(--bull)');
  });

  it('reuses the ladder with an explicit side voice for TP/SL', () => {
    expect(dialLadderColor(0, 'var(--bear)')).toBe('var(--ink)');
    expect(dialLadderColor(3, 'var(--bear)')).toBe('var(--bear)');
    expect(dialLadderColor(1.5, 'var(--bear)')).toContain('var(--signal-blue)');
  });

  it('maps ladder thresholds to arc degrees past the anchor', () => {
    const price = gaugeSpecFor('price', 97_000);
    expect(degFromPct(price, 0)).toBe(0);
    expect(degFromPct(price, 1)).toBeCloseTo(30, 0); // 1% ≈ 30° of dial
    expect(degFromPct(price, 2.5)).toBeCloseTo(57, 0);
    expect(degFromPct(price, 99)).toBe(150); // clamps at the sweep ends
    const tp = gaugeSpecFor('tp', 100);
    expect(degFromPct(tp, 1)).toBeCloseTo(16, 0); // wider span → tighter degrees
  });
});

describe('dial paint + mask: the ladder lives at the top, the mask reveals it', () => {
  const price = gaugeSpecFor('price', 97_000);
  const tone = dialToneFor('price', 'long');

  it('paint is a fixed two-sided ladder anchored at 150° (12 o\'clock)', () => {
    const paint = dialPaintGradient(price, tone);
    expect(paint).toContain('var(--ink) 150deg');
    expect(paint).toContain('transparent 300deg');
    // Below-side color leads into the anchor, above-side follows it.
    expect(paint.indexOf('var(--bear)')).toBeLessThan(paint.indexOf('var(--ink)'));
    expect(paint.indexOf('var(--bull)')).toBeGreaterThan(paint.indexOf('var(--ink)'));
  });

  it('paint puts blue one ladder-step out and solid side by the far step', () => {
    const paint = dialPaintGradient(price, tone);
    const blue = degFromPct(price, 1).toFixed(2);
    expect(paint).toContain(`var(--signal-blue) ${(150 - Number(blue)).toFixed(2)}deg`);
    expect(paint).toContain(`var(--signal-blue) ${(150 + Number(blue)).toFixed(2)}deg`);
    expect(paint).toContain(`${tone.above} ${(150 + degFromPct(price, 2.5)).toFixed(2)}deg`);
  });

  it('linear dials paint one flat ring color across the sweep', () => {
    const paint = dialPaintGradient(gaugeSpecFor('size'), tone);
    expect(paint).toContain('var(--ring-color, var(--accent)) 0deg 300deg');
    expect(paint).not.toContain('var(--signal-blue)');
  });

  it('mask stop positions run through the registered numbers so the reveal glides', () => {
    const mask = dialMaskGradient(price);
    expect(mask).toContain('var(--_fill-ccw)');
    expect(mask).toContain('var(--_fill-cw)');
    expect(dialMaskGradient(gaugeSpecFor('size'))).not.toContain('--_fill-ccw');
  });

  it('tone voices: price reads market direction, TP reads profit, SL burns both ways', () => {
    expect(dialToneFor('price', 'long')).toEqual({ above: 'var(--bull)', below: 'var(--bear)' });
    expect(dialToneFor('tp', 'long').above).toBe('var(--bull)');
    expect(dialToneFor('tp', 'long').below).toBe('var(--bear)');
    expect(dialToneFor('tp', 'short').above).toBe('var(--bear)');
    expect(dialToneFor('tp', 'short').below).toBe('var(--bull)');
    expect(dialToneFor('sl', 'short')).toEqual({ above: 'var(--bear)', below: 'var(--bear)' });
    expect(dialToneFor('sl', 'long')).toEqual({ above: 'var(--bear)', below: 'var(--bear)' });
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
