import type { Candle } from '../types/market';
import { nullSeries, type IndicatorSeries } from './types';
import { validateDeviations, validatePeriod } from './validation';

export interface BollingerBands {
  middle: IndicatorSeries;
  upper: IndicatorSeries;
  lower: IndicatorSeries;
}

export function calculateBollingerBands(
  bars: readonly Candle[],
  period = 20,
  deviations = 2,
): BollingerBands {
  validatePeriod(period);
  validateDeviations(deviations);
  const middle = nullSeries(bars.length);
  const upper = nullSeries(bars.length);
  const lower = nullSeries(bars.length);
  let sum = 0;
  let sumSquares = 0;

  for (let index = 0; index < bars.length; index += 1) {
    const close = bars[index].close;
    sum += close;
    sumSquares += close * close;

    if (index >= period) {
      const removed = bars[index - period].close;
      sum -= removed;
      sumSquares -= removed * removed;
    }

    if (index >= period - 1) {
      const mean = sum / period;
      const variance = Math.max(0, sumSquares / period - mean * mean);
      const offset = deviations * Math.sqrt(variance);
      middle[index] = mean;
      upper[index] = mean + offset;
      lower[index] = mean - offset;
    }
  }

  return { middle, upper, lower };
}
