import { describe, expect, it } from 'vitest';
import { calculateBollingerBands } from './bollingerBands';
import { closes } from './testUtils';

describe('calculateBollingerBands', () => {
  it('uses population standard deviation around the SMA', () => {
    const result = calculateBollingerBands(closes([1, 2, 3, 4]), 3, 2);
    const offset = 2 * Math.sqrt(2 / 3);
    expect(result.middle).toEqual([null, null, 2, 3]);
    expect(result.upper[2]).toBeCloseTo(2 + offset, 12);
    expect(result.lower[2]).toBeCloseTo(2 - offset, 12);
    expect(result.upper[3]).toBeCloseTo(3 + offset, 12);
    expect(result.lower[3]).toBeCloseTo(3 - offset, 12);
  });

  it('supports zero-width bands and defaults', () => {
    const zero = calculateBollingerBands(closes([3, 3, 3]), 3, 0);
    expect(zero).toEqual({ middle: [null, null, 3], upper: [null, null, 3], lower: [null, null, 3] });

    const bars = closes(Array.from({ length: 20 }, () => 7));
    const defaults = calculateBollingerBands(bars);
    expect(defaults.middle[19]).toBe(7);
    expect(defaults.upper[19]).toBeCloseTo(7, 12);
    expect(defaults.lower[19]).toBeCloseTo(7, 12);
  });

  it.each([0, -1, 2.5, Number.NaN])('rejects invalid period %s', (period) => {
    expect(() => calculateBollingerBands(closes([1]), period)).toThrow(RangeError);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects non-finite deviations %s',
    (deviations) => {
      expect(() => calculateBollingerBands(closes([1]), 1, deviations)).toThrow(RangeError);
    },
  );
});
