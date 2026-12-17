import type { UTCTimestamp } from 'lightweight-charts';
import type { Candle } from '../types/market';

export function closes(values: readonly number[]): Candle[] {
  return values.map((close, index) => ({
    time: index as UTCTimestamp,
    open: close,
    high: close,
    low: close,
    close,
  }));
}

export function candle(
  time: number,
  high: number,
  low: number,
  close: number,
  open = close,
): Candle {
  return { time: time as UTCTimestamp, open, high, low, close };
}
