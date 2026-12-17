import type { Candle } from '../types/market';
import { calculateEma, calculateNullableEma } from './ema';
import { nullSeries, type IndicatorSeries } from './types';
import { validatePeriod } from './validation';

export interface Macd {
  macd: IndicatorSeries;
  signal: IndicatorSeries;
  histogram: IndicatorSeries;
}

export function calculateMacd(
  bars: readonly Candle[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): Macd {
  validatePeriod(fastPeriod, 'fastPeriod');
  validatePeriod(slowPeriod, 'slowPeriod');
  validatePeriod(signalPeriod, 'signalPeriod');

  const fast = calculateEma(bars, fastPeriod);
  const slow = calculateEma(bars, slowPeriod);
  const macd = nullSeries(bars.length);
  for (let index = 0; index < bars.length; index += 1) {
    const fastValue = fast[index];
    const slowValue = slow[index];
    if (fastValue !== null && slowValue !== null) macd[index] = fastValue - slowValue;
  }

  const signal = calculateNullableEma(macd, signalPeriod);
  const histogram = nullSeries(bars.length);
  for (let index = 0; index < bars.length; index += 1) {
    const macdValue = macd[index];
    const signalValue = signal[index];
    if (macdValue !== null && signalValue !== null) histogram[index] = macdValue - signalValue;
  }

  return { macd, signal, histogram };
}
