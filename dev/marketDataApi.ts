import type { Plugin, ViteDevServer } from 'vite';
import {
  canonicalCandles,
  defaultMarketFetch,
  marketCandle,
  marketJson,
  type MarketFetch,
} from '../src/data/providerUtils';
import { isTimeframe, TIMEFRAME_SECONDS, type Candle, type Timeframe } from '../src/types/market';
import { isFxMarketSymbol, SecondaryMarketData } from './fallbackMarketData';
import { getSymbolCatalog } from './symbolCatalog';

const ROUTE = '/api/market/bars';
const SYMBOLS_ROUTE = '/api/market/symbols';
const DEFAULT_API_BASE = 'https://data.alpaca.markets';
const DEFAULT_BAR_COUNT = 1000;
const MAX_PAGE_SIZE = 10_000;
const STOCK_SYMBOL = /^[A-Z][A-Z0-9.-]{0,14}$/;

export const ALPACA_TIMEFRAMES: Readonly<Record<Timeframe, string>> = {
  '1m': '1Min',
  '5m': '5Min',
  '15m': '15Min',
  '1h': '1Hour',
  '4h': '4Hour',
  '1D': '1Day',
  '1W': '1Week',
};

export interface AlpacaCredentials {
  keyId: string;
  secretKey: string;
}

export interface MarketDataApiOptions {
  fetch?: MarketFetch;
  env?: NodeJS.ProcessEnv;
  apiBaseUrl?: string;
  barCount?: number;
  maxPages?: number;
  /** Milliseconds since the Unix epoch; injectable for deterministic requests in tests. */
  now?: () => number;
  /** Minimum spacing between secondary upstream calls; set to 0 in tests. */
  paceMs?: number;
  /** Where the Nasdaq Trader catalog cache lives; injectable in tests. */
  catalogCacheFile?: string;
}

export function alpacaCredentials(env: NodeJS.ProcessEnv = process.env): AlpacaCredentials | null {
  const keyId = env.APCA_API_KEY_ID ?? env.ALPACA_API_KEY_ID;
  const secretKey = env.APCA_API_SECRET_KEY ?? env.ALPACA_API_SECRET_KEY;
  return keyId && secretKey ? { keyId, secretKey } : null;
}

function positiveInteger(value: number, fallback: number): number {
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

/** Fetches and validates stock bars on the server, following Alpaca page tokens until the requested count is reached. */
export async function fetchAlpacaBars(
  symbol: string,
  timeframe: Timeframe,
  options: MarketDataApiOptions = {},
): Promise<Candle[]> {
  const normalized = symbol.trim().toUpperCase();
  if (!STOCK_SYMBOL.test(normalized)) throw new Error('Invalid stock symbol');
  if (!isTimeframe(timeframe)) throw new Error('Unsupported timeframe');
  const credentials = alpacaCredentials(options.env);
  if (credentials === null) throw new Error('Alpaca API credentials are not configured');

  const fetcher = options.fetch ?? defaultMarketFetch();
  const apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_API_BASE).replace(/\/+$/, '');
  const barCount = positiveInteger(options.barCount ?? DEFAULT_BAR_COUNT, DEFAULT_BAR_COUNT);
  const maxPages = positiveInteger(options.maxPages ?? 10, 10);
  // Alpaca otherwise starts at the beginning of today. Ten times the bar duration
  // covers weekends and closures while desc pagination keeps the most recent bars.
  const start = new Date((options.now ?? Date.now)() - TIMEFRAME_SECONDS[timeframe] * barCount * 10 * 1000).toISOString();
  const candles: Candle[] = [];
  let pageToken: string | null = null;

  for (let page = 0; page < maxPages && candles.length < barCount; page += 1) {
    const query = new URLSearchParams({
      timeframe: ALPACA_TIMEFRAMES[timeframe],
      start,
      feed: 'iex',
      adjustment: 'split',
      limit: String(Math.min(MAX_PAGE_SIZE, barCount - candles.length)),
      sort: 'desc',
    });
    if (pageToken !== null) query.set('page_token', pageToken);
    const url = `${apiBaseUrl}/v2/stocks/${encodeURIComponent(normalized)}/bars?${query}`;
    const payload = await marketJson(fetcher, url, 'Alpaca', {
      headers: {
        Accept: 'application/json',
        'APCA-API-KEY-ID': credentials.keyId,
        'APCA-API-SECRET-KEY': credentials.secretKey,
      },
    });
    if (typeof payload !== 'object' || payload === null) throw new Error('Alpaca returned an invalid bars response');
    const response = payload as Record<string, unknown>;
    if (response.bars !== null && !Array.isArray(response.bars)) {
      throw new Error('Alpaca returned invalid bars');
    }
    const rows = response.bars ?? [];
    for (const row of rows) {
      if (typeof row !== 'object' || row === null) throw new Error('Alpaca returned an invalid bar row');
      const bar = row as Record<string, unknown>;
      candles.push(marketCandle('Alpaca', bar.t, bar.o, bar.h, bar.l, bar.c));
    }
    if (response.next_page_token !== null && response.next_page_token !== undefined && typeof response.next_page_token !== 'string') {
      throw new Error('Alpaca returned an invalid page token');
    }
    const next = response.next_page_token || null;
    if (next === null) break;
    if (next === pageToken) throw new Error('Alpaca repeated a pagination token');
    pageToken = next;
  }

  return canonicalCandles(candles).slice(-barCount);
}

function reply(response: import('node:http').ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json');
  response.setHeader('Cache-Control', 'no-store');
  response.end(JSON.stringify(body));
}

/** Adds GET /api/market/bars to Vite dev and preview. Credentials never enter the browser bundle. */
export function plotterMarketDataPlugin(options: MarketDataApiOptions = {}): Plugin {
  const secondary = new SecondaryMarketData({
    fetch: options.fetch,
    now: options.now,
    paceMs: options.paceMs,
    twelveDataApiKey: options.env?.TWELVE_DATA_API_KEY,
  });
  const configure = (server: Pick<ViteDevServer, 'middlewares'>): void => {
    server.middlewares.use(async (request, response, next) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname === SYMBOLS_ROUTE) {
        try {
          reply(response, 200, await getSymbolCatalog({ fetch: options.fetch, now: options.now, cacheFile: options.catalogCacheFile }));
        } catch (error) {
          reply(response, 502, { error: error instanceof Error ? error.message : 'Symbol catalog unavailable' });
        }
        return;
      }
      if (url.pathname !== ROUTE) {
        next();
        return;
      }
      const origin = request.headers.origin;
      if (origin !== undefined && origin !== `http://${request.headers.host}`) {
        reply(response, 403, { error: 'Cross-origin market data requests are not allowed' });
        return;
      }
      if (request.method !== 'GET') {
        reply(response, 405, { error: 'Only GET is supported' });
        return;
      }

      const symbol = url.searchParams.get('symbol')?.trim().toUpperCase() ?? '';
      const timeframe = url.searchParams.get('timeframe') ?? '';
      if (!STOCK_SYMBOL.test(symbol) || !isTimeframe(timeframe)) {
        reply(response, 400, { error: 'A valid symbol and timeframe are required' });
        return;
      }
      try {
        const requestedCount = Number(url.searchParams.get('count') ?? DEFAULT_BAR_COUNT);
        const barCount = Number.isSafeInteger(requestedCount) && requestedCount >= 2 && requestedCount <= MAX_PAGE_SIZE
          ? requestedCount
          : DEFAULT_BAR_COUNT;
        if (isFxMarketSymbol(symbol)) {
          reply(response, 200, await secondary.getFxBars(symbol, timeframe, barCount));
          return;
        }
        if (alpacaCredentials(options.env) !== null) {
          try {
            reply(response, 200, await fetchAlpacaBars(symbol, timeframe, { ...options, barCount }));
            return;
          } catch {
            // Fall through to cached Yahoo bars when Alpaca rejects a symbol or hits a limit.
          }
        }
        reply(response, 200, await secondary.getYahooBars(symbol, timeframe, barCount));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Market data request failed';
        reply(response, 502, { error: message });
      }
    });
  };
  return {
    name: 'plotter-market-data',
    configureServer: configure,
    configurePreviewServer: configure,
  };
}
