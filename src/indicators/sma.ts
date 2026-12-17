import type { Candle } from '../types/market';
import { nullSeries, type IndicatorSeries } from './types';
import { validatePeriod } from './validation';

export function calculateSma(bars: readonly Candle[], period: number): IndicatorSeries {
  validatePeriod(period);
  const result = nullSeries(bars.length);
  let sum = 0;

  for (let index = 0; index < bars.length; index += 1) {
    sum += bars[index].close;
    if (index >= period) sum -= bars[index - period].close;
    if (index >= period - 1) result[index] = sum / period;
  }

  return result;
}
