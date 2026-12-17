import type { UTCTimestamp } from 'lightweight-charts';
import { INSTRUMENTS } from './instruments';
import {
  TIMEFRAME_SECONDS,
  type Candle,
  type MarketDatafeed,
  type Quote,
  type SymbolInfo,
  type Timeframe,
} from '../types/market';

const BAR_COUNT = 600;
const BASE_PRICE = new Map(INSTRUMENTS.map((instrument) => [instrument.symbol, instrument.basePrice]));

/** Deterministic seeded PRNG so screenshots and tests are reproducible. */
function mulberry32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (const ch of value) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Seeded random walk ending on the current bar. Each symbol/timeframe pair always yields the same shape. */
export function generateMockBars(symbol: string, timeframe: Timeframe, count = BAR_COUNT): Candle[] {
  const step = TIMEFRAME_SECONDS[timeframe];
  const end = Math.floor(Date.now() / 1000 / step) * step;
  const random = mulberry32(hashString(`${symbol}:${timeframe}`));
  const bars: Candle[] = [];
  let price = BASE_PRICE.get(symbol) ?? 100;
  for (let i = count - 1; i >= 0; i--) {
    const open = price;
    const close = open * (1 + (random() - 0.5) * 0.012);
    const high = Math.max(open, close) * (1 + random() * 0.003);
    const low = Math.min(open, close) * (1 - random() * 0.003);
    bars.push({ time: (end - i * step) as UTCTimestamp, open, high, low, close });
    price = close;
  }
  return bars;
}

/** Phase 1 datafeed. Replace the binding in src/data/index.ts to go live. */
export class MockDatafeed implements MarketDatafeed {
  getSymbols = async (): Promise<SymbolInfo[]> =>
    INSTRUMENTS.map(({ symbol, name, assetClass }) => ({ symbol, name, assetClass }));

  getBars = async (symbol: string, timeframe: Timeframe): Promise<Candle[]> => generateMockBars(symbol, timeframe);

  /** Read off the last two daily bars, so a row agrees with the daily chart. */
  getQuotes = async (symbols: readonly string[]): Promise<Quote[]> =>
    symbols.flatMap((symbol) => {
      const [previous, last] = generateMockBars(symbol, '1D').slice(-2);
      if (previous === undefined || last === undefined || previous.close === 0) return [];
      return [{ symbol, price: last.close, changePercent: (last.close / previous.close - 1) * 100 }];
    });
}
