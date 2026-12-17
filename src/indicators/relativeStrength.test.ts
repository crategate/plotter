import { describe, expect, it } from 'vitest';
import { calculateRelativeStrength } from './relativeStrength';
import { candle, closes } from './testUtils';

describe('calculateRelativeStrength', () => {
  it('matches exact timestamps rather than array positions', () => {
    const bars = [candle(10, 12, 8, 10), candle(20, 16, 12, 15), candle(30, 10, 8, 9)];
    const benchmark = [candle(30, 3, 2, 3), candle(10, 5, 4, 5), candle(20, 8, 6, 7.5)];
    expect(calculateRelativeStrength(bars, benchmark)).toEqual([2, 2, 3]);
  });

  it('returns null for missing timestamps and zero benchmark closes', () => {
    const bars = [candle(1, 2, 1, 2), candle(2, 3, 2, 3), candle(3, 4, 3, 4)];
    const benchmark = [candle(1, 1, 1, 1), candle(2, 1, 0, 0)];
    expect(calculateRelativeStrength(bars, benchmark)).toEqual([2, null, null]);
    expect(calculateRelativeStrength(bars, [])).toEqual([null, null, null]);
  });

  it('returns an empty result for empty input', () => {
    expect(calculateRelativeStrength([], closes([1, 2]))).toEqual([]);
  });
});
