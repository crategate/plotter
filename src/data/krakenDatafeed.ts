import { INSTRUMENTS } from './instruments';
import {
  canonicalCandles,
  marketCandle,
  marketJson,
  type MarketFetch,
} from './providerUtils';
import { isTimeframe, type Candle, type MarketDatafeed, type Quote, type SymbolInfo, type Timeframe } from '../types/market';

const DEFAULT_API_BASE = '/api/kraken/0/public';

/**
 * Spot markets Kraken carries that Backpack does not. UI symbols map to
 * Kraken pair names; Kraken's response keys (XXMRZUSD) never leak out.
 */
export const KRAKEN_SYMBOLS: Readonly<Record<string, { pair: string; name: string }>> = {
  XMRUSD: { pair: 'XMRUSD', name: 'Monero' },
};

/** Kraken OHLC intervals are minutes; the keys are the chart's timeframes. */
export const KRAKEN_INTERVALS: Readonly<Record<Timeframe, string>> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
  '1D': '1440',
  '1W': '10080',
};

/** Kraken answers OHLC with an object keyed by its internal pair name plus a `last` bookmark. */
function firstSeries(result: Record<string, unknown>, provider: string): unknown[] {
  const key = Object.keys(result).find((candidate) => candidate !== 'last');
  const series = key === undefined ? undefined : result[key];
  if (!Array.isArray(series)) throw new Error(`${provider} returned a malformed OHLC response`);
  return series;
}

export interface KrakenDatafeedOptions {
  fetch?: MarketFetch;
  apiBaseUrl?: string;
  barCount?: number;
}

/** Kraken's public REST API, for spot crypto the Backpack feed does not carry (Monero). */
export class KrakenDatafeed implements MarketDatafeed {
  private readonly fetch: MarketFetch;
  private readonly apiBaseUrl: string;
  private readonly barCount: number;

  constructor(options: KrakenDatafeedOptions = {}) {
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.apiBaseUrl = options.apiBaseUrl ?? DEFAULT_API_BASE;
    this.barCount = options.barCount ?? 500;
  }

  getSymbols = async (): Promise<SymbolInfo[]> =>
    Object.entries(KRAKEN_SYMBOLS).map(([symbol, { name }]) => ({
      symbol,
      name,
      assetClass: INSTRUMENTS.find((instrument) => instrument.symbol === symbol)?.assetClass ?? 'crypto',
    }));

  getBars = async (symbol: string, timeframe: Timeframe): Promise<Candle[]> => {
    const market = KRAKEN_SYMBOLS[symbol.trim().toUpperCase()]?.pair;
    if (market === undefined) throw new Error(`Invalid Kraken symbol: ${symbol}`);
    if (!isTimeframe(timeframe)) throw new Error(`Unsupported Kraken timeframe: ${String(timeframe)}`);

    const query = new URLSearchParams({ pair: market, interval: KRAKEN_INTERVALS[timeframe] });
    const payload = await marketJson(this.fetch, `${this.apiBaseUrl}/OHLC?${query}`, 'Kraken');
    if (typeof payload !== 'object' || payload === null || !('result' in payload)) {
      throw new Error('Kraken returned a malformed OHLC response');
    }
    const series = firstSeries(payload.result as Record<string, unknown>, 'Kraken');
    const candles = series.map((row) => {
      if (!Array.isArray(row) || row.length < 5) throw new Error('Kraken returned an invalid OHLC row');
      return marketCandle('Kraken', row[0], row[1], row[2], row[3], row[4]);
    });
    return canonicalCandles(candles).slice(-this.barCount);
  };

  getQuotes = async (symbols: readonly string[]): Promise<Quote[]> => {
    const results = await Promise.allSettled(symbols.map((symbol) => this.loadQuote(symbol)));
    return results.flatMap((result, index) => {
      const symbol = symbols[index];
      const quote = result.status === 'fulfilled' ? result.value : null;
      return quote !== null && symbol !== undefined ? [{ ...quote, symbol }] : [];
    });
  };

  private async loadQuote(symbol: string): Promise<Omit<Quote, 'symbol'>> {
    const market = KRAKEN_SYMBOLS[symbol.trim().toUpperCase()]?.pair;
    if (market === undefined) throw new Error(`Invalid Kraken symbol: ${symbol}`);
    const query = new URLSearchParams({ pair: market });
    const payload = await marketJson(this.fetch, `${this.apiBaseUrl}/Ticker?${query}`, 'Kraken');
    if (typeof payload !== 'object' || payload === null || !('result' in payload)) {
      throw new Error('Kraken returned a malformed ticker response');
    }
    const result = payload.result as Record<string, unknown>;
    const ticker = result[Object.keys(result)[0] ?? ''];
    if (typeof ticker !== 'object' || ticker === null) throw new Error('Kraken returned an empty ticker');
    const { c: close, o: open } = ticker as { c?: unknown; o?: unknown };
    const price = Number(Array.isArray(close) ? close[0] : Number.NaN);
    const openPrice = Number(Array.isArray(open) ? open[0] : open);
    if (!Number.isFinite(price) || !Number.isFinite(openPrice) || openPrice === 0) {
      throw new Error('Kraken returned an invalid ticker');
    }
    return { price, changePercent: (price / openPrice - 1) * 100 };
  }
}
