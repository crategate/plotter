import { describe, expect, it } from 'vitest';
import { calculateMacd } from './macd';
import { closes } from './testUtils';

describe('calculateMacd', () => {
  it('aligns slow/fast EMAs and SMA-seeds signal from available MACD values', () => {
    const result = calculateMacd(closes([1, 3, 2, 4, 5]), 2, 3, 2);
    expect(result.macd[0]).toBeNull();
    expect(result.macd[1]).toBeNull();
    expect(result.macd[2]).toBeCloseTo(0, 12);
    expect(result.macd[3]).toBeCloseTo(1 / 3, 12);
    expect(result.macd[4]).toBeCloseTo(4 / 9, 12);

    expect(result.signal.slice(0, 3)).toEqual([null, null, null]);
    expect(result.signal[3]).toBeCloseTo(1 / 6, 12);
    expect(result.signal[4]).toBeCloseTo(19 / 54, 12);
    expect(result.histogram.slice(0, 3)).toEqual([null, null, null]);
    expect(result.histogram[3]).toBeCloseTo(1 / 6, 12);
    expect(result.histogram[4]).toBeCloseTo(5 / 54, 12);
  });

  it('returns empty and warm-up-only series without partial values', () => {
    expect(calculateMacd([], 2, 3, 2)).toEqual({ macd: [], signal: [], histogram: [] });
    expect(calculateMacd(closes([1, 2]), 2, 3, 2)).toEqual({
      macd: [null, null],
      signal: [null, null],
      histogram: [null, null],
    });
  });

  it('uses default periods', () => {
    const bars = closes(Array.from({ length: 40 }, (_, index) => index + 1));
    expect(calculateMacd(bars)).toEqual(calculateMacd(bars, 12, 26, 9));
  });

  it.each([
    [0, 3, 2],
    [2, -3, 2],
    [2, 3, 1.5],
    [2, Number.NaN, 2],
  ])('rejects invalid periods %s, %s, %s', (fast, slow, signal) => {
    expect(() => calculateMacd(closes([1]), fast, slow, signal)).toThrow(RangeError);
  });
});
