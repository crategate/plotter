import type { Candle } from '../types/market';
import { nullSeries, type IndicatorSeries } from './types';
import { validatePeriod } from './validation';

export interface Dmi {
  plusDi: IndicatorSeries;
  minusDi: IndicatorSeries;
  adx: IndicatorSeries;
}

export function calculateDmi(bars: readonly Candle[], period = 14): Dmi {
  validatePeriod(period);
  const plusDi = nullSeries(bars.length);
  const minusDi = nullSeries(bars.length);
  const adx = nullSeries(bars.length);
  if (bars.length <= period) return { plusDi, minusDi, adx };

  let smoothedTr = 0;
  let smoothedPlusDm = 0;
  let smoothedMinusDm = 0;
  for (let index = 1; index <= period; index += 1) {
    const movement = directionalMovement(bars, index);
    smoothedTr += movement.tr;
    smoothedPlusDm += movement.plusDm;
    smoothedMinusDm += movement.minusDm;
  }

  const dxValues = nullSeries(bars.length);
  updateDiAndDx(period, smoothedTr, smoothedPlusDm, smoothedMinusDm, plusDi, minusDi, dxValues);

  let dxSeedSum = dxValues[period] ?? 0;
  for (let index = period + 1; index < bars.length; index += 1) {
    const movement = directionalMovement(bars, index);
    smoothedTr = smoothedTr - smoothedTr / period + movement.tr;
    smoothedPlusDm = smoothedPlusDm - smoothedPlusDm / period + movement.plusDm;
    smoothedMinusDm = smoothedMinusDm - smoothedMinusDm / period + movement.minusDm;
    updateDiAndDx(index, smoothedTr, smoothedPlusDm, smoothedMinusDm, plusDi, minusDi, dxValues);

    if (index < 2 * period - 1) {
      dxSeedSum += dxValues[index] ?? 0;
    } else if (index === 2 * period - 1) {
      dxSeedSum += dxValues[index] ?? 0;
      adx[index] = dxSeedSum / period;
    } else {
      adx[index] = ((adx[index - 1] ?? 0) * (period - 1) + (dxValues[index] ?? 0)) / period;
    }
  }

  return { plusDi, minusDi, adx };
}

interface DirectionalMovement {
  tr: number;
  plusDm: number;
  minusDm: number;
}

function directionalMovement(bars: readonly Candle[], index: number): DirectionalMovement {
  const current = bars[index];
  const previous = bars[index - 1];
  const upMove = current.high - previous.high;
  const downMove = previous.low - current.low;
  return {
    tr: Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close),
    ),
    plusDm: upMove > downMove && upMove > 0 ? upMove : 0,
    minusDm: downMove > upMove && downMove > 0 ? downMove : 0,
  };
}

function updateDiAndDx(
  index: number,
  tr: number,
  plusDm: number,
  minusDm: number,
  plusDi: IndicatorSeries,
  minusDi: IndicatorSeries,
  dxValues: IndicatorSeries,
): void {
  const plus = tr === 0 ? 0 : (100 * plusDm) / tr;
  const minus = tr === 0 ? 0 : (100 * minusDm) / tr;
  plusDi[index] = plus;
  minusDi[index] = minus;
  dxValues[index] = plus + minus === 0 ? 0 : (100 * Math.abs(plus - minus)) / (plus + minus);
}
