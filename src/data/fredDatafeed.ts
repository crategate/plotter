import type { UTCTimestamp } from 'lightweight-charts';
import { INSTRUMENTS } from './instruments';
import { dailyQuote, defaultMarketFetch, type MarketFetch } from './providerUtils';
import type { Candle, MarketDatafeed, Quote, SymbolInfo, Timeframe } from '../types/market';

const BONDS = INSTRUMENTS.filter((instrument) => instrument.assetClass === 'bond');
const SERIES: Readonly<Record<string, string>> = { US5Y: 'DGS5', US10Y: 'DGS10' };

export interface FredDatafeedOptions {
  fetch?: MarketFetch;
  endpoint?: string;
  barCount?: number;
  now?: () => number;
}

/** Daily US Treasury constant-maturity yields from FRED. Intraday requests intentionally receive the same daily series. */
export class FredDatafeed implements MarketDatafeed {
  private readonly fetch: MarketFetch;
  private readonly endpoint: string;
  private readonly barCount: number;
  private readonly now: () => number;

  constructor(options: FredDatafeedOptions = {}) {
    this.fetch = options.fetch ?? defaultMarketFetch();
    this.endpoint = options.endpoint ?? '/api/fred/graph/fredgraph.csv';
    this.barCount = options.barCount ?? 500;
    this.now = options.now ?? Date.now;
  }

  getSymbols = async (): Promise<SymbolInfo[]> =>
    BONDS.map(({ symbol, name, assetClass }) => ({ symbol, name, assetClass }));

  getBars = async (symbol: string, _timeframe: Timeframe): Promise<Candle[]> => this.loadBars(symbol, this.barCount);

  getQuotes = async (symbols: readonly string[]): Promise<Quote[]> => {
    const results = await Promise.allSettled(symbols.map((symbol) => this.loadBars(symbol, 2)));
    return results.flatMap((result, index) => {
      const symbol = symbols[index];
      if (result.status === 'rejected' || symbol === undefined) return [];
      const quote = dailyQuote(symbol, result.value);
      return quote === null ? [] : [quote];
    });
  };

  private async loadBars(symbol: string, count: number): Promise<Candle[]> {
    const series = SERIES[symbol];
    if (series === undefined) throw new Error(`Unsupported FRED bond symbol: ${symbol}`);
    // Enough calendar history for the requested number of business-day observations.
    const start = new Date(this.now() - Math.max(count * 3, 365 * 4) * 86400 * 1000).toISOString().slice(0, 10);
    const query = new URLSearchParams({ id: series, cosd: start });
    let response: Response;
    try {
      response = await this.fetch(`${this.endpoint}?${query}`);
    } catch (error) {
      throw new Error('FRED request failed', { cause: error });
    }
    if (!response.ok) throw new Error(`FRED request failed with HTTP ${response.status}`);
    const csv = await response.text();
    const rows = csv.split(/\r?\n/).slice(1);
    const yields: { time: UTCTimestamp; value: number }[] = [];
    for (const row of rows) {
      const [date, raw] = row.split(',');
      const value = Number(raw);
      if (!date || raw === undefined || raw.trim() === '' || raw === '.' || !Number.isFinite(value)) continue;
      const time = Date.parse(`${date}T00:00:00Z`) / 1000;
      if (!Number.isSafeInteger(time) || time < 0) throw new Error('FRED returned an invalid observation date');
      yields.push({ time: time as UTCTimestamp, value });
    }
    return yields.slice(-(count + 1)).map((point, index, all) => {
      const open = all[index - 1]?.value ?? point.value;
      return {
        time: point.time,
        open,
        close: point.value,
        high: Math.max(open, point.value),
        low: Math.min(open, point.value),
      };
    }).slice(-count);
  }
}
