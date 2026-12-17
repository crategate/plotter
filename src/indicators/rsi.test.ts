import { describe, expect, it } from 'vitest';
import { calculateRsi } from './rsi';
import { closes } from './testUtils';

describe('calculateRsi', () => {
  it('uses Wilder-seeded average gains and losses', () => {
    const result = calculateRsi(closes([1, 2, 3, 2, 4, 3, 5]), 3);
    expect(result.slice(0, 3)).toEqual([null, null, null]);
    expect(result[3]).toBeCloseTo(200 / 3, 12);
    expect(result[4]).toBeCloseTo(250 / 3, 12);
    expect(result[5]).toBeCloseTo(100 * 20 / 33, 12);
    expect(result[6]).toBeCloseTo(100 * 94 / 120, 12);
  });

  it('returns 100 when average loss is zero, including a flat series', () => {
    expect(calculateRsi(closes([1, 2, 3]), 2)).toEqual([null, null, 100]);
    expect(calculateRsi(closes([5, 5, 5, 5]), 2)).toEqual([null, null, 100, 100]);
  });

  it('approaches zero for an uninterrupted decline', () => {
    expect(calculateRsi(closes([5, 4, 3, 2]), 2)).toEqual([null, null, 0, 0]);
  });

  it('defaults to period 14 and returns aligned warm-up values', () => {
    const bars = closes(Array.from({ length: 15 }, (_, index) => index + 1));
    const result = calculateRsi(bars);
    expect(result).toHaveLength(bars.length);
    expect(result.slice(0, 14)).toEqual(Array(14).fill(null));
    expect(result[14]).toBe(100);
  });

  it.each([0, -1, 1.1, Number.NaN])('rejects invalid period %s', (period) => {
    expect(() => calculateRsi(closes([1, 2]), period)).toThrow(RangeError);
  });
});
