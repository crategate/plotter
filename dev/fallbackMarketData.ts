import { canonicalCandles, marketCandle, type MarketFetch } from '../src/data/providerUtils';
import type { Candle, Timeframe } from '../src/types/market';

const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const STALE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const COOLDOWN_MS = 90 * 1000;

export const TWELVE_FX_SYMBOLS: Readonly<Record<string, string>> = { USDJPY: 'USD/JPY' };

export function isFxMarketSymbol(symbol: string): boolean {
  return symbol.toUpperCase() in TWELVE_FX_SYMBOLS;
}

const YAHOO_INTERVALS: Record<Timeframe, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1D': '1d',
  '1W': '1wk',
};

const TWELVE_INTERVALS: Record<Timeframe, string> = {
  '1m': '1min',
  '5m': '5min',
  '15m': '15min',
  '1h': '1h',
  '4h': '4h',
  '1D': '1day',
  '1W': '1week',
};

export interface SecondaryMarketOptions {
  fetch?: MarketFetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  paceMs?: number;
  twelveDataApiKey?: string;
}

interface CacheEntry {
  candles: Candle[];
  cachedAt: number;
  expiresAt: number;
}

class RequestPacer {
  private tail: Promise<void> = Promise.resolve();
  private lastStart = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly gapMs: number,
    private readonly now: () => number,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {}

  schedule<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      const wait = Math.max(0, this.gapMs - (this.now() - this.lastStart));
      if (wait > 0) await this.sleep(wait);
      this.lastStart = this.now();
      return task();
    });
    this.tail = run.then(() => undefined, () => undefined);
    return run;
  }
}

class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function requestJson(fetcher: MarketFetch, url: string, provider: string, headers?: Record<string, string>): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(url, { headers });
  } catch {
    throw new UpstreamError(`${provider} request failed`, 0);
  }
  if (!response.ok) throw new UpstreamError(`${provider} HTTP ${response.status}`, response.status);
  return response.json();
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function yahooRange(timeframe: Timeframe, barCount: number): string {
  if (barCount <= 10 && timeframe === '1D') return '5d';
  switch (timeframe) {
    case '1m':
      return '7d';
    case '5m':
      return '15d';
    case '15m':
      return '60d';
    case '1h':
    case '4h':
      return '2y';
    case '1D':
      return '10y';
    case '1W':
      return 'max';
  }
}

export function yahooTickerFor(symbol: string): string {
  return isFxMarketSymbol(symbol) ? `${symbol.toUpperCase()}=X` : symbol;
}

export async function fetchYahooBars(
  symbol: string,
  timeframe: Timeframe,
  options: { fetch?: MarketFetch; barCount?: number; host?: string } = {},
): Promise<Candle[]> {
  const barCount = options.barCount ?? 1000;
  const host = options.host ?? 'query1.finance.yahoo.com';
  const query = new URLSearchParams({
    interval: YAHOO_INTERVALS[timeframe],
    range: yahooRange(timeframe, barCount),
  });
  const url = `https://${host}/v8/finance/chart/${encodeURIComponent(yahooTickerFor(symbol))}?${query}`;
  const payload = await requestJson(options.fetch ?? globalThis.fetch.bind(globalThis), url, 'Yahoo', {
    Accept: 'application/json',
    'User-Agent': BROWSER_UA,
  });
  if (typeof payload !== 'object' || payload === null) throw new Error('Yahoo returned an invalid chart response');
  const chart = (payload as Record<string, unknown>).chart as Record<string, unknown> | undefined;
  const results = chart?.result as unknown[] | null | undefined;
  const first = results?.[0] as Record<string, unknown> | undefined;
  if (first === undefined || !Array.isArray(first.timestamp)) {
    const error = chart?.error as { description?: string; code?: string } | null | undefined;
    throw new Error(`Yahoo returned no chart data${error?.description ? `: ${error.description}` : ''}`);
  }
  const quote = ((first.indicators as { quote?: Record<string, unknown>[] } | undefined)?.quote?.[0]) ?? {};
  const opens = (quote.open as unknown[]) ?? [];
  const highs = (quote.high as unknown[]) ?? [];
  const lows = (quote.low as unknown[]) ?? [];
  const closes = (quote.close as unknown[]) ?? [];
  const candles: Candle[] = [];
  (first.timestamp as unknown[]).forEach((time, index) => {
    const open = finiteNumber(opens[index]);
    const high = finiteNumber(highs[index]);
    const low = finiteNumber(lows[index]);
    const close = finiteNumber(closes[index]);
    if (open === null || high === null || low === null || close === null) return;
    candles.push(marketCandle('Yahoo', time, open, high, low, close));
  });
  const result = canonicalCandles(candles).slice(-barCount);
  if (result.length === 0) throw new Error('Yahoo returned no candles');
  return result;
}

export async function fetchTwelveFxBars(
  symbol: string,
  timeframe: Timeframe,
  options: { fetch?: MarketFetch; barCount?: number; apiKey?: string } = {},
): Promise<Candle[]> {
  const pair = TWELVE_FX_SYMBOLS[symbol.toUpperCase()];
  if (pair === undefined) throw new Error(`Unsupported FX symbol: ${symbol}`);
  const barCount = options.barCount ?? 1000;
  const query = new URLSearchParams({
    symbol: pair,
    interval: TWELVE_INTERVALS[timeframe],
    outputsize: String(Math.min(5000, Math.max(barCount, barCount <= 10 ? 10 : barCount))),
    timezone: 'UTC',
    apikey: options.apiKey ?? 'demo',
  });
  const payload = await requestJson(
    options.fetch ?? globalThis.fetch.bind(globalThis),
    `https://api.twelvedata.com/time_series?${query}`,
    'Twelve Data',
  );
  if (typeof payload !== 'object' || payload === null) throw new Error('Twelve Data returned an invalid response');
  const record = payload as Record<string, unknown>;
  if (record.status === 'error' || !Array.isArray(record.values)) {
    throw new Error(`Twelve Data error${typeof record.message === 'string' ? `: ${record.message}` : ''}`);
  }
  const candles: Candle[] = [];
  for (const raw of record.values as unknown[]) {
    if (typeof raw !== 'object' || raw === null) continue;
    const row = raw as Record<string, unknown>;
    const open = finiteNumber(row.open);
    const high = finiteNumber(row.high);
    const low = finiteNumber(row.low);
    const close = finiteNumber(row.close);
    if (typeof row.datetime !== 'string' || open === null || high === null || low === null || close === null) continue;
    candles.push(marketCandle('Twelve Data', row.datetime, open, high, low, close));
  }
  const result = canonicalCandles(candles).slice(-barCount);
  if (result.length === 0) throw new Error('Twelve Data returned no candles');
  return result;
}

/** Cache-first secondary market loader: deduplicates bursts, paces upstream calls, and serves stale bars on 429s. */
export class SecondaryMarketData {
  private readonly fetcher: MarketFetch;
  private readonly now: () => number;
  private readonly paceMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly apiKey: string | undefined;
  private readonly fxPacer: RequestPacer;
  private readonly yahooPacer: RequestPacer;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<Candle[]>>();
  private fxCooldownUntil = 0;
  private yahooCooldownUntil = 0;

  constructor(options: SecondaryMarketOptions = {}) {
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.now = options.now ?? Date.now;
    this.paceMs = options.paceMs ?? 1200;
    this.sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.apiKey = options.twelveDataApiKey;
    this.fxPacer = new RequestPacer(this.paceMs, this.now, this.sleep);
    this.yahooPacer = new RequestPacer(Math.min(this.paceMs, 500), this.now, this.sleep);
  }

  getFxBars(symbol: string, timeframe: Timeframe, barCount = 1000): Promise<Candle[]> {
    return this.cached(`fx:${symbol}:${timeframe}:${barCount}`, timeframe, barCount, () =>
      this.fetchFx(symbol, timeframe, barCount),
    );
  }

  getYahooBars(symbol: string, timeframe: Timeframe, barCount = 1000): Promise<Candle[]> {
    return this.cached(`yahoo:${symbol.toUpperCase()}:${timeframe}:${barCount}`, timeframe, barCount, () =>
      this.fetchYahoo(symbol, timeframe, barCount),
    );
  }

  private ttlFor(timeframe: Timeframe, barCount: number): number {
    if (barCount <= 10) return 45_000;
    return timeframe === '1D' ? 5 * 60_000 : 2 * 60_000;
  }

  private cached(
    key: string,
    timeframe: Timeframe,
    barCount: number,
    load: () => Promise<Candle[]>,
  ): Promise<Candle[]> {
    const now = this.now();
    const hit = this.cache.get(key);
    if (hit !== undefined && hit.expiresAt > now) return Promise.resolve(hit.candles);
    const pending = this.inflight.get(key);
    if (pending !== undefined) return pending;

    const promise = (async () => {
      try {
        const candles = await load();
        this.cache.set(key, { candles, cachedAt: this.now(), expiresAt: this.now() + this.ttlFor(timeframe, barCount) });
        if (this.cache.size > MAX_CACHE_ENTRIES) {
          const oldest = this.cache.keys().next().value;
          if (oldest !== undefined) this.cache.delete(oldest);
        }
        return candles;
      } catch (error) {
        if (hit !== undefined && this.now() - hit.cachedAt < STALE_MAX_AGE_MS) return hit.candles;
        throw error;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, promise);
    return promise;
  }

  private async fetchFx(symbol: string, timeframe: Timeframe, barCount: number): Promise<Candle[]> {
    let twelveError: unknown;
    if (this.now() >= this.fxCooldownUntil) {
      try {
        return await this.fxPacer.schedule(() =>
          fetchTwelveFxBars(symbol, timeframe, { fetch: this.fetcher, barCount, apiKey: this.apiKey }),
        );
      } catch (error) {
        twelveError = error;
        if (error instanceof UpstreamError && error.status === 429) this.fxCooldownUntil = this.now() + COOLDOWN_MS;
      }
    } else {
      twelveError = new Error('Twelve Data cooling down after rate limit');
    }
    try {
      return await this.getYahooBars(symbol, timeframe, barCount);
    } catch (yahooError) {
      throw new Error(
        `FX data unavailable (Twelve Data: ${twelveError instanceof Error ? twelveError.message : 'failed'}; Yahoo: ${yahooError instanceof Error ? yahooError.message : 'failed'})`,
      );
    }
  }

  private fetchYahoo(symbol: string, timeframe: Timeframe, barCount: number): Promise<Candle[]> {
    if (this.now() < this.yahooCooldownUntil) {
      return Promise.reject(new Error('Yahoo cooling down after rate limit'));
    }
    return this.yahooPacer.schedule(async () => {
      try {
        return await fetchYahooBars(symbol, timeframe, { fetch: this.fetcher, barCount });
      } catch (error) {
        if (error instanceof UpstreamError && error.status === 429) this.yahooCooldownUntil = this.now() + COOLDOWN_MS;
        throw error;
      }
    });
  }
}
