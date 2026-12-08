import type { UTCTimestamp } from 'lightweight-charts';

export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1D';

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1D': 86400,
};

export interface Candle {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
}

/**
 * All market data access goes through this interface so the adapter can be
 * swapped (mock -> exchange websocket -> paid vendor -> Tauri IPC) without
 * touching chart or UI code.
 */
export interface MarketDatafeed {
  getSymbols(): Promise<string[]>;
  getBars(symbol: string, timeframe: Timeframe): Promise<Candle[]>;
}

/** Bar interval in seconds, derived from the last two bars. Returns 0 when it cannot be derived. */
export function barIntervalSeconds(bars: readonly Candle[]): number {
  const last = bars.at(-1);
  const prev = bars.at(-2);
  return last && prev ? Number(last.time) - Number(prev.time) : 0;
}
