import type { AssetClass } from '../types/market';
import { INSTRUMENTS } from './instruments';

/** UI filter over the watchlist. Macro groups ETFs, FX, and bonds; custom is the user's own mixed list. */
export type WatchlistMode = 'crypto' | 'stocks' | 'macro' | 'custom';

export const WATCHLIST_MODE_LABELS: Record<WatchlistMode, string> = {
  crypto: 'Crypto',
  stocks: 'Stocks',
  macro: 'Macro',
  custom: 'My List',
};

export const WATCHLIST_MODES: readonly WatchlistMode[] = ['crypto', 'stocks', 'macro', 'custom'];

export function isWatchlistMode(value: unknown): value is WatchlistMode {
  return value === 'crypto' || value === 'stocks' || value === 'macro' || value === 'custom';
}

export function assetClassInMode(assetClass: AssetClass, mode: WatchlistMode): boolean {
  switch (mode) {
    case 'crypto':
      return assetClass === 'crypto';
    case 'stocks':
      return assetClass === 'stock';
    case 'macro':
      return assetClass === 'etf' || assetClass === 'bond' || assetClass === 'fx';
    case 'custom':
      return false;
  }
}

export function symbolsInWatchlistMode(
  watchlist: readonly string[],
  mode: WatchlistMode,
  assetClassOf: (symbol: string) => AssetClass | undefined = (symbol) =>
    INSTRUMENTS.find((instrument) => instrument.symbol === symbol)?.assetClass,
): string[] {
  return watchlist.filter((symbol) => {
    const assetClass = assetClassOf(symbol);
    return assetClass !== undefined && assetClassInMode(assetClass, mode);
  });
}

/** What a mode tab shows: the filtered shared list, or the custom list verbatim (any asset class). */
export function visibleWatchlistInMode(
  watchlist: readonly string[],
  customWatchlist: readonly string[],
  mode: WatchlistMode,
): string[] {
  return mode === 'custom' ? [...customWatchlist] : symbolsInWatchlistMode(watchlist, mode);
}

/** Next symbol in the mode's filtered watchlist, wrapping at the end. Falls back to the first entry if current is outside the mode. */
export function nextWatchlistSymbol(
  watchlist: readonly string[],
  mode: WatchlistMode,
  currentSymbol: string,
  assetClassOf?: (symbol: string) => AssetClass | undefined,
): string | null {
  const list = symbolsInWatchlistMode(watchlist, mode, assetClassOf);
  if (list.length === 0) return null;
  const index = list.indexOf(currentSymbol);
  return index === -1 ? list[0] : list[(index + 1) % list.length];
}
