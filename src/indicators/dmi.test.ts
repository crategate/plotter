import { describe, expect, it } from 'vitest';
import { calculateDmi } from './dmi';
import { candle } from './testUtils';

const risingBars = [
  candle(0, 10, 9, 10),
  candle(1, 12, 10, 12),
  candle(2, 13, 11, 13),
  candle(3, 14, 12, 14),
  candle(4, 15, 13, 15),
];

describe('calculateDmi', () => {
  it('calculates directional movement, DI, DX, and Wilder ADX warm-up', () => {
    const result = calculateDmi(risingBars, 2);
    expect(result.plusDi).toEqual([null, null, 75, 62.5, 56.25]);
    expect(result.minusDi).toEqual([null, null, 0, 0, 0]);
    expect(result.adx).toEqual([null, null, null, 100, 100]);
  });

  it('smooths mixed directional movement with Wilder recursion', () => {
    const bars = [
      candle(0, 10, 8, 9),
      candle(1, 12, 9, 11), // TR 3, +DM 2, -DM 0
      candle(2, 11, 7, 8), // TR 4, +DM 0, -DM 2
      candle(3, 13, 8, 12), // TR 5, +DM 2, -DM 0
    ];
    const result = calculateDmi(bars, 2);
    // Seeds: TR=7, +DM=2, -DM=2. Next: TR=8.5, +DM=3, -DM=1.
    expect(result.plusDi[2]).toBeCloseTo(100 * 2 / 7, 12);
    expect(result.minusDi[2]).toBeCloseTo(100 * 2 / 7, 12);
    expect(result.plusDi[3]).toBeCloseTo(100 * 3 / 8.5, 12);
    expect(result.minusDi[3]).toBeCloseTo(100 * 1 / 8.5, 12);
    const dx2 = 0;
    const dx3 = 100 * (3 - 1) / 4;
    expect(result.adx[3]).toBeCloseTo((dx2 + dx3) / 2, 12);
  });

  it('handles zero true range and zero directional movement', () => {
    const bars = [candle(0, 5, 5, 5), candle(1, 5, 5, 5), candle(2, 5, 5, 5), candle(3, 5, 5, 5)];
    expect(calculateDmi(bars, 2)).toEqual({
      plusDi: [null, null, 0, 0],
      minusDi: [null, null, 0, 0],
      adx: [null, null, null, 0],
    });
  });

  it('defaults to period 14 and preserves short-input alignment', () => {
    const bars = Array.from({ length: 15 }, (_, index) => candle(index, index + 2, index, index + 1));
    const result = calculateDmi(bars);
    expect(result.plusDi).toHaveLength(15);
    expect(result.plusDi.slice(0, 14)).toEqual(Array(14).fill(null));
    expect(result.adx).toEqual(Array(15).fill(null));
    expect(calculateDmi([], 2)).toEqual({ plusDi: [], minusDi: [], adx: [] });
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects invalid period %s', (period) => {
    expect(() => calculateDmi(risingBars, period)).toThrow(RangeError);
  });
});
