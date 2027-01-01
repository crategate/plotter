import { INSTRUMENTS } from './instruments';
import {
  canonicalCandles,
  dailyQuote,
  defaultMarketFetch,
  marketCandle,
  marketJson,
  type MarketFetch,
} from './providerUtils';
import { isTimeframe, TIMEFRAME_SECONDS, type Candle, type MarketDatafeed, type Quote, type SymbolInfo, type Timeframe } from '../types/market';

const DEFAULT_API_BASE = '/api/backpack/api/v1';
const DEFAULT_BAR_COUNT = 500;
const MARKET_SYMBOL = /^[A-Z0-9_]{1,32}$/;
const CRYPTO = INSTRUMENTS.filter((instrument) => instrument.assetClass === 'crypto');

export const BACKPACK_INTERVALS: Readonly<Record<Timeframe, string>> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1D': '1d',
  '1W': '1w',
};

export interface BackpackDatafeedOptions {
  fetch?: MarketFetch;
  apiBaseUrl?: string;
  barCount?: number;
  /** Milliseconds since the Unix epoch; injectable for deterministic requests in tests. */
  now?: () => number;
}

/** Backpack's public REST API. UI symbols such as BTCUSD map to BTC_USDC; native names such as BP_USDC pass through. */
export class BackpackDatafeed implements MarketDatafeed {
  private readonly fetch: MarketFetch;
  private readonly apiBaseUrl: string;
  private readonly barCount: number;
  private readonly now: () => number;

  constructor(options: BackpackDatafeedOptions = {}) {
    this.fetch = options.fetch ?? defaultMarketFetch();
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_API_BASE).replace(/\/+$/, '');
    this.barCount = options.barCount ?? DEFAULT_BAR_COUNT;
    this.now = options.now ?? Date.now;
    if (!Number.isSafeInteger(this.barCount) || this.barCount < 2) {
      throw new Error('Backpack barCount must be an integer of at least 2');
    }
  }

  getSymbols = async (): Promise<SymbolInfo[]> =>
    CRYPTO.map(({ symbol, name, assetClass }) => ({ symbol, name, assetClass }));

  getBars = async (symbol: string, timeframe: Timeframe): Promise<Candle[]> =>
    this.loadBars(symbol, timeframe, this.barCount);

  getQuotes = async (symbols: readonly string[]): Promise<Quote[]> => {
    const results = await Promise.allSettled(symbols.map((symbol) => this.loadBars(symbol, '1D', 2)));
    return results.flatMap((result, index) => {
      const symbol = symbols[index];
      if (result.status === 'rejected' || symbol === undefined) return [];
      const quote = dailyQuote(symbol, result.value);
      return quote === null ? [] : [quote];
    });
  };

  private async loadBars(symbol: string, timeframe: Timeframe, count: number): Promise<Candle[]> {
    const uiSymbol = symbol.trim().toUpperCase();
    const staticCrypto = CRYPTO.some((instrument) => instrument.symbol === uiSymbol);
    const market = staticCrypto && uiSymbol.endsWith('USD') ? `${uiSymbol.slice(0, -3)}_USDC` : uiSymbol;
    if (!MARKET_SYMBOL.test(market)) throw new Error(`Invalid Backpack symbol: ${symbol}`);
    if (!isTimeframe(timeframe)) throw new Error(`Unsupported Backpack timeframe: ${String(timeframe)}`);

    const endTime = Math.floor(this.now() / 1000);
    const startTime = endTime - TIMEFRAME_SECONDS[timeframe] * count;
    const query = new URLSearchParams({
      symbol: market,
      interval: BACKPACK_INTERVALS[timeframe],
      startTime: String(startTime),
      endTime: String(endTime),
    });
    const payload = await marketJson(this.fetch, `${this.apiBaseUrl}/klines?${query}`, 'Backpack');
    if (!Array.isArray(payload)) throw new Error('Backpack returned a non-array kline response');

    const candles = payload.map((row) => {
      if (typeof row !== 'object' || row === null) throw new Error('Backpack returned an invalid kline row');
      const kline = row as Record<string, unknown>;
      return marketCandle('Backpack', kline.start, kline.open, kline.high, kline.low, kline.close);
    });
    return canonicalCandles(candles);
  }
}
