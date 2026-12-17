import type { Candle } from '../types/market';
import { nullSeries, type IndicatorSeries } from './types';

export function calculateRelativeStrength(
  bars: readonly Candle[],
  benchmarkBars: readonly Candle[],
): IndicatorSeries {
  const benchmarkByTime = new Map<number, number>();
  for (const bar of benchmarkBars) benchmarkByTime.set(Number(bar.time), bar.close);

  const result = nullSeries(bars.length);
  for (let index = 0; index < bars.length; index += 1) {
    const benchmarkClose = benchmarkByTime.get(Number(bars[index].time));
    if (benchmarkClose !== undefined && benchmarkClose !== 0) {
      result[index] = bars[index].close / benchmarkClose;
    }
  }
  return result;
}
