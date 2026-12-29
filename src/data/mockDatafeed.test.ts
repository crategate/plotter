import { describe, expect, it } from 'vitest';
import { TIMEFRAME_SECONDS } from '../types/market';
import { generateMockBars, MockDatafeed } from './mockDatafeed';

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

  it('quotes every requested symbol with a change taken from its daily bars', async () => {
    const feed = new MockDatafeed();
    const quotes = await feed.getQuotes(['BTCUSD', 'AAPL']);

    expect(quotes.map((quote) => quote.symbol)).toEqual(['BTCUSD', 'AAPL']);
    for (const { symbol, price, changePercent } of quotes) {
      const [previous, last] = generateMockBars(symbol, '1D').slice(-2);
      expect(price).toBe(last?.close);
      expect(changePercent).toBeCloseTo(((last?.close ?? 0) / (previous?.close ?? 1) - 1) * 100, 10);
      expect(Math.abs(changePercent)).toBeLessThan(1);
    }
  });

  it('describes symbols without leaking mock-only fields', async () => {
    const symbols = await new MockDatafeed().getSymbols();

    expect(symbols.length).toBeGreaterThan(20);
    expect(new Set(symbols.map((symbol) => symbol.assetClass))).toEqual(new Set(['stock', 'etf', 'crypto', 'bond', 'fx']));
    expect(symbols[0]).not.toHaveProperty('basePrice');
  });
});
