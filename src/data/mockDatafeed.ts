import type { UTCTimestamp } from 'lightweight-charts';
import { TIMEFRAME_SECONDS, type Candle, type MarketDatafeed, type Timeframe } from '../types/market';

const SYMBOLS = ['BTCUSD', 'ETHUSD', 'SOLUSD'] as const;
const BAR_COUNT = 600;
const BASE_PRICE: Record<string, number> = { BTCUSD: 64000, ETHUSD: 3400, SOLUSD: 145 };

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
  let price = BASE_PRICE[symbol] ?? 100;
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
  getSymbols = async (): Promise<string[]> => [...SYMBOLS];

  getBars = async (symbol: string, timeframe: Timeframe): Promise<Candle[]> => generateMockBars(symbol, timeframe);
}
