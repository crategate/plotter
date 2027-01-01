import type { UTCTimestamp } from 'lightweight-charts';

export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1D' | '1W';

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1D': 86400,
  '1W': 604800,
};

/**
 * Compact chart labels for the window title (Firefox tab strips show only the
 * title): minutes and hours keep their number (1M, 15M, 4H); the day and week
 * charts are just D / W. Add month timeframes here as `M` when they exist.
 */
/** Toolbar and hotkey slot order: number keys 1-7 select these timeframes. */
export const TIMEFRAME_SLOTS = Object.keys(TIMEFRAME_SECONDS) as Timeframe[];

export const TIMEFRAME_LABELS: Record<Timeframe, string> = {
  '1m': '1M',
  '5m': '5M',
  '15m': '15M',
  '1h': '1H',
  '4h': '4H',
  '1D': 'D',
  '1W': 'W',
};

/** Window/tab title: bare ticker, one space, the active chart's compact label. */
export function chartTitle(symbol: string, timeframe: Timeframe): string {
  return `${symbol} ${TIMEFRAME_LABELS[timeframe]}`;
}

/**
 * Per-tab app state lives in the URL (?symbol=GME&tf=1m), so every Firefox
 * tab holds an independent chart: flipping tabs flips symbol/timeframe, and
 * a reload or session restore boots straight back onto the same chart.
 */
export function chartUrlQuery(symbol: string, timeframe: Timeframe): string {
  return `?symbol=${encodeURIComponent(symbol)}&tf=${timeframe}`;
}

/** The chart state encoded in a URL's query, or null for a non-chart URL. */
export function chartStateFromQuery(
  query: Readonly<URLSearchParams>,
): { symbol: string; timeframe: Timeframe } | null {
  const symbol = query.get('symbol');
  const timeframe = query.get('tf');
  if (symbol === null || timeframe === null || !isTimeframe(timeframe)) return null;
  return { symbol: symbol.toUpperCase(), timeframe };
}

export interface Candle {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type AssetClass = 'stock' | 'etf' | 'crypto' | 'bond' | 'fx';

/** Something the user can chart or keep on a watchlist. */
export interface SymbolInfo {
  symbol: string;
  name: string;
  assetClass: AssetClass;
}

/** Last traded price and its move since the previous daily close, in percent. */
export interface Quote {
  symbol: string;
  price: number;
  changePercent: number;
}

/**
 * All market data access goes through this interface so the adapter can be
 * swapped (mock -> exchange websocket -> paid vendor -> Tauri IPC) without
 * touching chart or UI code.
 */
export interface MarketDatafeed {
  getSymbols(): Promise<SymbolInfo[]>;
  getBars(symbol: string, timeframe: Timeframe): Promise<Candle[]>;
  /** Daily change for watchlist rows. Symbols without data are left out. */
  getQuotes(symbols: readonly string[]): Promise<Quote[]>;
}

export function isTimeframe(value: unknown): value is Timeframe {
  return typeof value === 'string' && value in TIMEFRAME_SECONDS;
}

/** Bar interval in seconds, derived from the last two bars. Returns 0 when it cannot be derived. */
export function barIntervalSeconds(bars: readonly Candle[]): number {
  const last = bars.at(-1);
  const prev = bars.at(-2);
  return last && prev ? Number(last.time) - Number(prev.time) : 0;
}
