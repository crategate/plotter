import { createServer, type ViteDevServer } from 'vite';
import { describe, expect, it, vi } from 'vitest';
import {
  ALPACA_TIMEFRAMES,
  alpacaCredentials,
  fetchAlpacaBars,
  plotterMarketDataPlugin,
  type MarketDataApiOptions,
} from './marketDataApi';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

function bar(t: string, close: number): Record<string, string | number> {
  return { t, o: close, h: close + 1, l: close - 1, c: close, v: 1234 };
}

async function withServer(
  options: MarketDataApiOptions,
  run: (url: string) => Promise<void>,
): Promise<void> {
  let server: ViteDevServer | undefined;
  try {
    server = await createServer({
      configFile: false,
      root: process.cwd(),
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
      plugins: [plotterMarketDataPlugin(options)],
    });
    await server.listen();
    await run(server.resolvedUrls?.local?.[0] ?? '');
  } finally {
    await server?.close();
  }
}

const credentials = { APCA_API_KEY_ID: 'key', APCA_API_SECRET_KEY: 'secret' };

describe('Alpaca server market API', () => {
  it('supports every app timeframe and both credential naming conventions', () => {
    expect(ALPACA_TIMEFRAMES).toEqual({
      '1m': '1Min',
      '5m': '5Min',
      '15m': '15Min',
      '1h': '1Hour',
      '4h': '4Hour',
      '1D': '1Day',
    });
    expect(alpacaCredentials(credentials)).toEqual({ keyId: 'key', secretKey: 'secret' });
    expect(alpacaCredentials({ ALPACA_API_KEY_ID: 'alt-key', ALPACA_API_SECRET_KEY: 'alt-secret' })).toEqual({
      keyId: 'alt-key',
      secretKey: 'alt-secret',
    });
    expect(alpacaCredentials({})).toBeNull();
  });

  it('sends credentials upstream, paginates, sorts, deduplicates, and returns canonical candles', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => {
      if (fetcher.mock.calls.length === 1) {
        return jsonResponse({
          bars: [bar('2024-01-02T00:00:00Z', 20), bar('2024-01-01T00:00:00Z', 10)],
          next_page_token: 'second page',
        });
      }
      return jsonResponse({
        bars: [bar('2024-01-02T00:00:00Z', 20), bar('2024-01-03T00:00:00Z', 30)],
        next_page_token: null,
      });
    });

    const result = await fetchAlpacaBars('AAPL', '1h', {
      fetch: fetcher,
      env: credentials,
      barCount: 4,
      now: () => Date.parse('2024-01-04T00:00:00Z'),
    });

    expect(result.map((candle) => candle.close)).toEqual([10, 20, 30]);
    expect(result[0]).toEqual({ time: 1_704_067_200, open: 10, high: 11, low: 9, close: 10 });
    expect(result[0]).not.toHaveProperty('volume');
    expect(fetcher).toHaveBeenCalledTimes(2);
    const first = new URL(fetcher.mock.calls[0]?.[0] ?? '');
    const second = new URL(fetcher.mock.calls[1]?.[0] ?? '');
    expect(first.pathname).toBe('/v2/stocks/AAPL/bars');
    expect(Object.fromEntries(first.searchParams)).toEqual({
      timeframe: '1Hour',
      start: '2024-01-02T08:00:00.000Z',
      feed: 'iex',
      adjustment: 'split',
      limit: '4',
      sort: 'desc',
    });
    expect(second.searchParams.get('page_token')).toBe('second page');
    expect(second.searchParams.get('limit')).toBe('2');
    expect(fetcher.mock.calls[0]?.[1]?.headers).toMatchObject({
      'APCA-API-KEY-ID': 'key',
      'APCA-API-SECRET-KEY': 'secret',
    });
  });

  it('validates symbols, credentials, upstream statuses, and unknown response shapes', async () => {
    const fetcher = vi.fn(async () => jsonResponse({ bars: [], next_page_token: null }));
    await expect(fetchAlpacaBars('AAPL/x', '1h', { fetch: fetcher, env: credentials })).rejects.toThrow(
      'Invalid stock symbol',
    );
    await expect(fetchAlpacaBars('AAPL', '1h', { fetch: fetcher, env: {} })).rejects.toThrow('not configured');
    expect(fetcher).not.toHaveBeenCalled();

    await expect(fetchAlpacaBars('AAPL', '1h', { fetch: fetcher, env: credentials })).resolves.toEqual([]);
    fetcher.mockResolvedValueOnce(jsonResponse({ bars: [{ ...bar('2024-01-01T00:00:00Z', 1), c: 'bad' }] }));
    await expect(fetchAlpacaBars('AAPL', '1h', { fetch: fetcher, env: credentials })).rejects.toThrow('invalid OHLC');
    fetcher.mockResolvedValueOnce(jsonResponse({ message: 'no' }, 401));
    await expect(fetchAlpacaBars('AAPL', '1h', { fetch: fetcher, env: credentials })).rejects.toThrow('HTTP 401');
  });

  it('serves the browser route and rejects bad parameters and cross-origin callers', async () => {
    const fetcher = vi.fn(async () =>
      jsonResponse({ bars: [bar('2024-01-01T00:00:00Z', 10)], next_page_token: null }),
    );
    await withServer({ fetch: fetcher, env: credentials }, async (base) => {
      const response = await fetch(`${base}api/market/bars?symbol=AAPL&timeframe=1h`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual([
        { time: 1_704_067_200, open: 10, high: 11, low: 9, close: 10 },
      ]);

      const before = fetcher.mock.calls.length;
      expect((await fetch(`${base}api/market/bars?symbol=AAPL%2Fsecret&timeframe=1h`)).status).toBe(400);
      expect((await fetch(`${base}api/market/bars?symbol=AAPL&timeframe=2h`)).status).toBe(400);
      expect(fetcher).toHaveBeenCalledTimes(before);

      const crossOrigin = await fetch(`${base}api/market/bars?symbol=AAPL&timeframe=1h`, {
        headers: { Origin: 'https://evil.example' },
      });
      expect(crossOrigin.status).toBe(403);
    });
  });
});
