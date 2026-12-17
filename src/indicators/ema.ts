import type { Candle } from '../types/market';
import { nullSeries, type IndicatorSeries } from './types';
import { validatePeriod } from './validation';

/** @internal Smooths a contiguous, null-prefixed series using an SMA seed. */
export function calculateNullableEma(values: readonly (number | null)[], period: number): IndicatorSeries {
  validatePeriod(period);
  const result = nullSeries(values.length);
  let seedSum = 0;
  let seedCount = 0;
  let previous: number | null = null;
  const multiplier = 2 / (period + 1);

  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === null) continue;

    if (previous === null) {
      seedSum += value;
      seedCount += 1;
      if (seedCount === period) {
        previous = seedSum / period;
        result[index] = previous;
      }
    } else {
      previous = value * multiplier + previous * (1 - multiplier);
      result[index] = previous;
    }
  }

  return result;
}

export function calculateEma(bars: readonly Candle[], period: number): IndicatorSeries {
  return calculateNullableEma(bars.map((bar) => bar.close), period);
}
