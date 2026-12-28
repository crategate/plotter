import { describe, expect, it } from 'vitest';
import { chartTitle, isTimeframe, TIMEFRAME_LABELS, TIMEFRAME_SECONDS, type Timeframe } from './market';

describe('chartTitle', () => {
  it('is the bare ticker, one space, and the compact chart label — nothing else', () => {
    expect(chartTitle('GME', '1m')).toBe('GME 1M');
    expect(chartTitle('NVDA', '5m')).toBe('NVDA 5M');
    expect(chartTitle('AAPL', '15m')).toBe('AAPL 15M');
    expect(chartTitle('SPY', '1h')).toBe('SPY 1H');
    expect(chartTitle('BTCUSD', '4h')).toBe('BTCUSD 4H');
    expect(chartTitle('US5Y', '1D')).toBe('US5Y D');
  });

  it('labels every timeframe, keeping numbers only for minutes and hours', () => {
    for (const timeframe of Object.keys(TIMEFRAME_SECONDS) as Timeframe[]) {
      const label = TIMEFRAME_LABELS[timeframe];
      expect(label).toMatch(/^(?:[0-9]+[MH]|D)$/);
      expect(chartTitle('GME', timeframe)).toBe(`GME ${label}`);
    }
  });
});

describe('isTimeframe', () => {
  it('accepts exactly the known timeframes', () => {
    for (const timeframe of Object.keys(TIMEFRAME_SECONDS)) {
      expect(isTimeframe(timeframe)).toBe(true);
    }
    expect(isTimeframe('2h')).toBe(false);
    expect(isTimeframe(42)).toBe(false);
    expect(isTimeframe(null)).toBe(false);
  });
});
