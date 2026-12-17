import type { UTCTimestamp } from 'lightweight-charts';
import type { Candle, Quote } from '../types/market';

export type MarketFetch = (url: string, init?: RequestInit) => Promise<Response>;

export function defaultMarketFetch(): MarketFetch {
  return globalThis.fetch.bind(globalThis);
}

function numberValue(value: unknown): number | null {
  if (typeof value === 'string' && value.trim() === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Parses either Unix seconds or an ISO timestamp into the chart's UTC-seconds representation. */
export function marketTimestamp(value: unknown, provider: string): UTCTimestamp {
  const numeric = numberValue(value);
  const text = typeof value === 'string' ? value.trim() : '';
  // Backpack returns `YYYY-MM-DD HH:mm:ss`, which is UTC but has no timezone suffix.
  const timestampText = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(text)
    ? `${text.replace(' ', 'T')}Z`
    : text;
  const seconds = numeric ?? (timestampText ? Date.parse(timestampText) / 1000 : Number.NaN);
  if (!Number.isSafeInteger(seconds) || seconds < 0) {
    throw new Error(`${provider} returned an invalid candle timestamp`);
  }
  return seconds as UTCTimestamp;
}

/** Validates numeric vendor fields before they can reach a chart series. */
export function marketCandle(
  provider: string,
  time: unknown,
  open: unknown,
  high: unknown,
  low: unknown,
  close: unknown,
): Candle {
  const values = [open, high, low, close].map(numberValue);
  if (values.some((value) => value === null)) {
    throw new Error(`${provider} returned a candle with invalid OHLC values`);
  }
  const [openValue, highValue, lowValue, closeValue] = values as [number, number, number, number];
  return { time: marketTimestamp(time, provider), open: openValue, high: highValue, low: lowValue, close: closeValue };
}

/** Charts require unique, ascending timestamps even when a vendor responds differently. */
export function canonicalCandles(candles: readonly Candle[]): Candle[] {
  const sorted = [...candles].sort((left, right) => Number(left.time) - Number(right.time));
  return sorted.filter((candle, index) => index === 0 || candle.time !== sorted[index - 1]?.time);
}

export function dailyQuote(symbol: string, bars: readonly Candle[]): Quote | null {
  const [previous, last] = bars.slice(-2);
  if (previous === undefined || last === undefined || previous.close === 0) return null;
  return { symbol, price: last.close, changePercent: (last.close / previous.close - 1) * 100 };
}

export async function marketJson(
  fetcher: MarketFetch,
  url: string,
  provider: string,
  init?: RequestInit,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(url, init);
  } catch (error) {
    throw new Error(`${provider} request failed`, { cause: error });
  }
  if (!response.ok) {
    throw new Error(`${provider} request failed with HTTP ${response.status}`);
  }
  try {
    return await response.json();
  } catch (error) {
    throw new Error(`${provider} returned invalid JSON`, { cause: error });
  }
}
