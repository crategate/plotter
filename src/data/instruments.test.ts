import { describe, expect, it } from 'vitest';
import { ASSET_CLASS_NAMES, DEFAULT_WATCHLIST, INSTRUMENTS, isInstrumentSymbol, searchInstruments } from './instruments';

describe('instruments', () => {
  it('lists stocks and blue-chip crypto under unique symbols and known asset classes', () => {
    const symbols = INSTRUMENTS.map((instrument) => instrument.symbol);
    expect(new Set(symbols).size).toBe(symbols.length);
    for (const instrument of INSTRUMENTS) {
      expect(ASSET_CLASS_NAMES[instrument.assetClass]).toBeDefined();
      expect(instrument.basePrice).toBeGreaterThan(0);
    }
    const classes = new Set(INSTRUMENTS.map((instrument) => instrument.assetClass));
    expect([...classes].sort()).toEqual(['bond', 'crypto', 'etf', 'fx', 'stock']);
    expect(isInstrumentSymbol('BTCUSD')).toBe(true);
    expect(isInstrumentSymbol('AAPL')).toBe(true);
    expect(isInstrumentSymbol('NOPE')).toBe(false);
  });

  it('starts every new workspace with a watchlist of real instruments', () => {
    expect(DEFAULT_WATCHLIST.length).toBeGreaterThan(0);
    expect(new Set(DEFAULT_WATCHLIST).size).toBe(DEFAULT_WATCHLIST.length);
    for (const symbol of DEFAULT_WATCHLIST) expect(isInstrumentSymbol(symbol)).toBe(true);
  });

  it('puts symbol matches before name matches and hides what is already listed', () => {
    const co = searchInstruments('co').map((instrument) => instrument.symbol);
    expect(co.slice(0, 2)).toEqual(['COST', 'COIN']);
    expect(co.slice(2)).toContain('QQQ');
    expect(searchInstruments('apple').map((instrument) => instrument.symbol)).toEqual(['AAPL']);

    expect(searchInstruments('btc', ['BTCUSD'])).toEqual([]);
    expect(searchInstruments('btc').map((instrument) => instrument.symbol)).toEqual(['BTCUSD']);

    expect(searchInstruments('   ').map((instrument) => instrument.symbol)).toContain('SPY');
    expect(searchInstruments('zzzz')).toEqual([]);
    expect(searchInstruments('', [], 3)).toHaveLength(3);
  });
});
