import { INSTRUMENTS } from './instruments';
import {
  canonicalCandles,
  dailyQuote,
  defaultMarketFetch,
  marketCandle,
  marketJson,
  type MarketFetch,
} from './providerUtils';
import { isTimeframe, type Candle, type MarketDatafeed, type Quote, type SymbolInfo, type Timeframe } from '../types/market';

const MARKET_SYMBOL = /^[A-Z][A-Z0-9.-]{0,14}$/;
const ALPACA_INSTRUMENTS = INSTRUMENTS.filter((instrument) => instrument.assetClass === 'stock' || instrument.assetClass === 'etf');

export interface AlpacaDatafeedOptions {
  fetch?: MarketFetch;
  /** Same-origin Vite middleware endpoint. Never put Alpaca credentials in this browser module. */
  endpoint?: string;
}

/** Browser-side adapter for the market route in dev/marketDataApi.ts (Alpaca, cached Yahoo fallback, and FX). */
export class AlpacaDatafeed implements MarketDatafeed {
  private readonly fetch: MarketFetch;
  private readonly endpoint: string;

  constructor(options: AlpacaDatafeedOptions = {}) {
    this.fetch = options.fetch ?? defaultMarketFetch();
    this.endpoint = options.endpoint ?? '/api/market/bars';
  }

  getSymbols = async (): Promise<SymbolInfo[]> =>
    ALPACA_INSTRUMENTS.map(({ symbol, name, assetClass }) => ({ symbol, name, assetClass }));

  getBars = async (symbol: string, timeframe: Timeframe): Promise<Candle[]> => this.loadBars(symbol, timeframe);

  getQuotes = async (symbols: readonly string[]): Promise<Quote[]> => {
    const results = await Promise.allSettled(symbols.map((symbol) => this.loadBars(symbol, '1D', 2)));
    return results.flatMap((result, index) => {
      const symbol = symbols[index];
      if (result.status === 'rejected' || symbol === undefined) return [];
      const quote = dailyQuote(symbol, result.value);
      return quote === null ? [] : [quote];
    });
  };

  private async loadBars(symbol: string, timeframe: Timeframe, count?: number): Promise<Candle[]> {
    const normalized = symbol.trim().toUpperCase();
    if (!MARKET_SYMBOL.test(normalized)) throw new Error(`Invalid Alpaca symbol: ${symbol}`);
    if (!isTimeframe(timeframe)) throw new Error(`Unsupported Alpaca timeframe: ${String(timeframe)}`);
    const query = new URLSearchParams({ symbol: normalized, timeframe });
    if (count !== undefined) query.set('count', String(count));
    const payload = await marketJson(this.fetch, `${this.endpoint}?${query}`, 'Alpaca');
    if (!Array.isArray(payload)) throw new Error('Alpaca middleware returned a non-array bar response');

    const candles = payload.map((row) => {
      if (typeof row !== 'object' || row === null) throw new Error('Alpaca middleware returned an invalid bar row');
      const bar = row as Record<string, unknown>;
      return marketCandle('Alpaca', bar.time, bar.open, bar.high, bar.low, bar.close);
    });
    return canonicalCandles(candles);
  }
}
