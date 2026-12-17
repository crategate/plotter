import { describe, expect, it } from 'vitest';
import { calculateEma } from './ema';
import { calculateSma } from './sma';
import { closes } from './testUtils';

describe('calculateSma', () => {
  it('uses rolling close windows and preserves input alignment', () => {
    expect(calculateSma(closes([1, 2, 3, 4, 5]), 3)).toEqual([null, null, 2, 3, 4]);
    expect(calculateSma([], 3)).toEqual([]);
    expect(calculateSma(closes([1, 2]), 3)).toEqual([null, null]);
  });

  it('supports a period of one', () => {
    expect(calculateSma(closes([2, 4, 8]), 1)).toEqual([2, 4, 8]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects invalid period %s', (period) => {
    expect(() => calculateSma(closes([1]), period)).toThrow(RangeError);
  });
});

describe('calculateEma', () => {
  it('seeds with an SMA and applies the standard recursive multiplier', () => {
    const result = calculateEma(closes([2, 4, 6, 8, 10]), 3);
    expect(result.slice(0, 2)).toEqual([null, null]);
    expect(result[2]).toBe(4);
    expect(result[3]).toBe(6);
    expect(result[4]).toBe(8);
  });

  it('does not seed with a partial window', () => {
    expect(calculateEma(closes([2, 4]), 3)).toEqual([null, null]);
    expect(calculateEma(closes([2, 4]), 1)).toEqual([2, 4]);
  });

  it.each([0, -2, 2.2, Number.NaN])('rejects invalid period %s', (period) => {
    expect(() => calculateEma(closes([1]), period)).toThrow(RangeError);
  });
});
