import { describe, expect, it } from 'vitest';
import { TIMEFRAME_SECONDS } from '../types/market';
import { generateMockBars } from './mockDatafeed';

describe('generateMockBars', () => {
  it('produces evenly spaced bars with sane OHLC values', () => {
    const bars = generateMockBars('BTCUSD', '1h');
    expect(bars).toHaveLength(600);
    for (let i = 1; i < bars.length; i++) {
      expect(Number(bars[i].time) - Number(bars[i - 1].time)).toBe(TIMEFRAME_SECONDS['1h']);
    }
    for (const bar of bars) {
      expect(bar.high).toBeGreaterThanOrEqual(Math.max(bar.open, bar.close));
      expect(bar.low).toBeLessThanOrEqual(Math.min(bar.open, bar.close));
    }
  });

  it('is deterministic per symbol and timeframe', () => {
    expect(generateMockBars('ETHUSD', '15m', 50)).toEqual(generateMockBars('ETHUSD', '15m', 50));
    expect(generateMockBars('ETHUSD', '15m', 50)).not.toEqual(generateMockBars('SOLUSD', '15m', 50));
  });
});
