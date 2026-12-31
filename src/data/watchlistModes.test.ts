import { describe, expect, it } from 'vitest';
import { nextWatchlistSymbol, symbolsInWatchlistMode, visibleWatchlistInMode } from './watchlistModes';
import { DEFAULT_WATCHLIST } from './instruments';

describe('watchlist modes', () => {
  it('partitions the default watchlist into crypto, stocks, and macro (ETFs + bonds)', () => {
    const crypto = symbolsInWatchlistMode(DEFAULT_WATCHLIST, 'crypto');
    expect(crypto[0]).toBe('BTCUSD');
    expect(crypto).toContain('ETHUSD');
    expect(crypto).not.toContain('NVDA');
    expect(crypto).not.toContain('SPY');

    const stocks = symbolsInWatchlistMode(DEFAULT_WATCHLIST, 'stocks');
    expect(stocks).toContain('NVDA');
    expect(stocks).not.toContain('BTCUSD');
    expect(stocks).not.toContain('SPY');

    const macro = symbolsInWatchlistMode(DEFAULT_WATCHLIST, 'macro');
    expect(macro).toContain('SPY');
    expect(macro).toContain('US10Y');
    expect(macro).toContain('USDJPY');
    expect(macro).not.toContain('AAPL');
  });

  it('advances to the next symbol and wraps around within the active mode', () => {
    expect(nextWatchlistSymbol(DEFAULT_WATCHLIST, 'crypto', 'ETHUSD')).toBe('SOLUSD');
    expect(nextWatchlistSymbol(DEFAULT_WATCHLIST, 'crypto', 'BPUSD')).toBe('BTCUSD');
    // From BTCUSD: first tab is ETHUSD, and from that new tab the next is SOLUSD.
    const first = nextWatchlistSymbol(DEFAULT_WATCHLIST, 'crypto', 'BTCUSD');
    expect(first).toBe('ETHUSD');
    expect(nextWatchlistSymbol(DEFAULT_WATCHLIST, 'crypto', first!)).toBe('SOLUSD');
  });

  it('falls back to the first symbol when current is outside the mode, and handles empty modes', () => {
    expect(nextWatchlistSymbol(DEFAULT_WATCHLIST, 'crypto', 'NVDA')).toBe('BTCUSD');
    expect(nextWatchlistSymbol(['AAPL'], 'crypto', 'AAPL')).toBeNull();
  });

  it('shows the custom list verbatim in the custom mode, regardless of asset class', () => {
    const custom = ['NVDA', 'BTCUSD', 'TLT', 'ZZTOP'];
    expect(visibleWatchlistInMode(DEFAULT_WATCHLIST, custom, 'custom')).toEqual(custom);
    expect(visibleWatchlistInMode(DEFAULT_WATCHLIST, custom, 'crypto')).not.toContain('ZZTOP');
    // No shared-list symbol leaks in unless the user added it themselves.
    expect(visibleWatchlistInMode([], [], 'custom')).toEqual([]);
  });
});
