import { describe, expect, it } from 'vitest';
import { formatGauge, gaugeAngleOf, gaugeSpecFor, gaugeTone, gaugeValueAtAngle, tpslTone, tickFor } from './gauge';

describe('centered dials (limit price, TP, SL)', () => {
  const price = gaugeSpecFor('price', 97_000);

  it("anchors 12 o'clock on the venue mark price", () => {    expect(price.start).toBe(97_000);
    expect(price.centered).toBe(true);
    expect(price.sweepDeg).toBe(180);
    expect(price.min).toBe(87_300);
    expect(price.max).toBe(106_700);
  });

  it('maps clockwise to above the mid and counterclockwise below', () => {
    expect(gaugeValueAtAngle(price, 0)).toBe(97_000);
    expect(gaugeValueAtAngle(price, 90)).toBe(101_850); // halfway up, on-tick
    expect(gaugeValueAtAngle(price, -90)).toBe(92_150);
    expect(gaugeValueAtAngle(price, 180)).toBe(price.max);
    expect(gaugeValueAtAngle(price, -180)).toBe(price.min);
    // Over-swing clamps to the ends of the dial.
    expect(gaugeValueAtAngle(price, 540)).toBe(price.max);
  });

  it('quantizes to the price tick and keeps the mid exactly on the anchor', () => {
    expect(price.step).toBe(1);
    // 1/9th of the way up is not on-tick; it snaps to the nearest step from the anchor.
    const value = gaugeValueAtAngle(price, 20);
    expect((value - price.start) % price.step).toBe(0);
    // Even a 0.1° swing snaps a full tick: 53.89 dollars per degree.
    expect(gaugeValueAtAngle(price, 0.1)).toBe(97_005);
  });

  it('tones above the mid bull and below bear', () => {
    expect(gaugeTone(price, 97_000)).toBeUndefined();
    expect(gaugeTone(price, 97_001)).toBe('bull');
    expect(gaugeTone(price, 96_999)).toBe('bear');
  });

  it('is invertible: angle of a dialed value points back at it', () => {
    for (const angle of [-120, -45, 0, 30, 77, 120]) {
      const value = gaugeValueAtAngle(price, angle);
      // Quantization snaps values to ticks, so the round-trip angle lands within a hair.
      expect(gaugeAngleOf(price, value)).toBeCloseTo(angle, 1);
    }
    // The bottom of the dial is both -180° and +180°: same point, either sign.
    const bottom = gaugeAngleOf(price, gaugeValueAtAngle(price, -180));
    expect(Math.abs(bottom)).toBe(180);
  });
});

describe('linear dials (size, leverage)', () => {
  const size = gaugeSpecFor('size');
  const leverage = gaugeSpecFor('leverage');

  it('spans a full clockwise turn from min at the top', () => {
    expect(gaugeValueAtAngle(size, 0)).toBe(25);
    // JS rounds halves up: 12512.5 snaps to 12525.
    expect(gaugeValueAtAngle(size, 180)).toBe(12_525);
    // A full circle is physically the top again, so 360° wraps back to min.
    expect(gaugeValueAtAngle(size, 360)).toBe(25);
    expect(gaugeValueAtAngle(size, 359.9)).toBe(25_000);
    expect(gaugeValueAtAngle(size, -90)).toBe(18_750); // wraps: 270° clockwise
  });

  it('quantizes size to $25 and leverage to whole turns', () => {
    expect(gaugeValueAtAngle(size, 179)).toBe(12_450);
    expect(gaugeValueAtAngle(leverage, 90)).toBe(13);
    expect(gaugeValueAtAngle(leverage, 3)).toBe(1);
    expect(gaugeValueAtAngle(leverage, 359)).toBe(50);
  });

  it('reports marker angles around the full turn', () => {
    expect(gaugeAngleOf(size, 25)).toBe(0);
    expect(gaugeAngleOf(leverage, 25)).toBeCloseTo(176.33, 1);
    expect(gaugeAngleOf(leverage, 50)).toBe(360);
  });
});

describe('TP/SL tone follows profit, not compass direction', () => {
  it('a long take-profit glows bull above entry and bear below', () => {
    expect(tpslTone('tp', 'long', 100, 95)).toBe('bull');
    expect(tpslTone('tp', 'long', 90, 95)).toBe('bear');
  });

  it('a short take-profit glows bull BELOW entry — profit, not compass north', () => {
    expect(tpslTone('tp', 'short', 90, 95)).toBe('bull');
    expect(tpslTone('tp', 'short', 100, 95)).toBe('bear');
  });

  it('a stop loss reads bear wherever it is dialed — it is the loss exit', () => {
    expect(tpslTone('sl', 'long', 90, 95)).toBe('bear');
    expect(tpslTone('sl', 'long', 100, 95)).toBe('bear');
    expect(tpslTone('sl', 'short', 100, 95)).toBe('bear');
    expect(tpslTone('sl', 'short', 90, 95)).toBe('bear');
  });

  it('buy/sell sides read like long/short', () => {
    expect(tpslTone('tp', 'buy', 100, 95)).toBe('bull');
    expect(tpslTone('tp', 'buy', 90, 95)).toBe('bear');
    expect(tpslTone('tp', 'sell', 90, 95)).toBe('bull');
    expect(tpslTone('tp', 'sell', 100, 95)).toBe('bear');
  });
});

describe('specs and formatting', () => {
  it('widens TP/SL dials to ±25% and keeps the offline fallback sane', () => {
    const tp = gaugeSpecFor('tp', 100);
    expect(tp.min).toBe(75);
    expect(tp.max).toBe(125);
    const fallback = gaugeSpecFor('price');
    expect(fallback.start).toBe(100);
    expect(fallback.min).toBe(90);
    expect(fallback.max).toBe(110);
  });

  it('formats each dial in its own voice', () => {
    expect(formatGauge(gaugeSpecFor('price', 97_000), 96_500.5)).toBe('$96500.5');
    expect(formatGauge(gaugeSpecFor('leverage'), 50)).toBe('50x');
    expect(formatGauge(gaugeSpecFor('size'), 2500)).toBe('$2.5k');
    expect(formatGauge(gaugeSpecFor('size'), 425)).toBe('$425');
  });

  it('coarsens the price tick as prices grow', () => {
    expect(tickFor(97_000)).toBe(1);
    expect(tickFor(1_050)).toBe(0.5);
    expect(tickFor(104.5)).toBe(0.05);
    expect(tickFor(3.2)).toBe(0.001);
    expect(tickFor(0.6)).toBe(0.001);
  });
});
