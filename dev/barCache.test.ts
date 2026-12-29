import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer, type Connect, type Plugin, type ViteDevServer } from 'vite';
import { describe, expect, it } from 'vitest';
import { barCacheKey, CACHE_STATUS_HEADER, isCacheableBarUrl, plotterBarCachePlugin } from './barCache';

function upstreamPlugin(counter: { calls: number; price: number }, delayMs = 20): Plugin {
  const handler: Connect.NextHandleFunction = (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) {
      next();
      return;
    }
    counter.calls += 1;
    const price = counter.price;
    setTimeout(() => {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify([{ close: price }]));
    }, delayMs);
  };
  return {
    name: 'test-bar-upstream',
    configureServer(server) {
      // Register inside a post hook so Vite's transform middleware doesn't shadow it;
      // upstream only handles /api paths anyway, so pre-hook is also fine.
      server.middlewares.use(handler);
    },
  };
}

async function withCacheServer(
  opts: { freshMs: number; now?: () => number; fetchFresh?: (u: string) => Promise<string | null> },
  run: (baseUrl: string, counter: { calls: number; price: number }) => Promise<void>,
): Promise<void> {
  const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'plotter-bar-cache-'));
  const counter = { calls: 0, price: 10 };
  let server: ViteDevServer | undefined;
  try {
    server = await createServer({
      configFile: false,
      root: process.cwd(),
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null, hmr: false },
      plugins: [
        plotterBarCachePlugin({ cacheDir, ...opts }),
        upstreamPlugin(counter),
      ],
    });
    await server.listen();
    const addr = server.httpServer?.address();
    if (addr === null || typeof addr === 'string' || addr === undefined) throw new Error('No server address');
    await run(`http://127.0.0.1:${addr.port}`, counter);
  } finally {
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
}

describe('barCacheKey and isCacheableBarUrl', () => {
  it('ignores changing Backpack startTime/endTime in cache keys but keeps symbol and interval', () => {
    const a = new URL('http://localhost/api/backpack/api/v1/klines?symbol=BTC_USDC&interval=1h&startTime=100&endTime=200');
    const b = new URL('http://localhost/api/backpack/api/v1/klines?endTime=300&interval=1h&symbol=BTC_USDC&startTime=250');
    expect(barCacheKey(a)).toBe(barCacheKey(b));
    expect(barCacheKey(a)).toBe('/api/backpack/api/v1/klines?interval=1h&symbol=BTC_USDC');
  });

  it('keeps count distinct and only matches bar endpoints', () => {
    expect(barCacheKey(new URL('http://x/api/market/bars?symbol=NVDA&timeframe=1h&count=2')))
      .not.toBe(barCacheKey(new URL('http://x/api/market/bars?symbol=NVDA&timeframe=1h')));
    expect(isCacheableBarUrl('/api/market/bars')).toBe(true);
    expect(isCacheableBarUrl('/api/backpack/api/v1/klines')).toBe(true);
    expect(isCacheableBarUrl('/api/workspaces/default')).toBe(false);
  });
});

describe('plotterBarCachePlugin', () => {
  it('serves fresh hits from cache without hitting upstream', async () => {
    await withCacheServer({ freshMs: 60_000 }, async (base, counter) => {
      const url = `${base}/api/market/bars?symbol=NVDA&timeframe=1h`;
      const r1 = await fetch(url);
      expect(await r1.json()).toEqual([{ close: 10 }]);
      counter.price = 99;
      const r2 = await fetch(url);
      expect(r2.headers.get(CACHE_STATUS_HEADER)).toBe('HIT');
      expect(await r2.json()).toEqual([{ close: 10 }]);
      expect(counter.calls).toBe(1);
    });
  });

  it('serves stale hits instantly, deduplicates background revalidation over loopback, then serves refreshed data', async () => {
    let clock = 1_000;
    await withCacheServer({ freshMs: 50, now: () => clock }, async (base, counter) => {
      const url = `${base}/api/backpack/api/v1/klines?symbol=BTC_USDC&interval=1h&startTime=100&endTime=200`;
      expect(await (await fetch(url)).json()).toEqual([{ close: 10 }]);
      clock = 1_100; // now stale
      counter.price = 42;

      const [r1, r2] = await Promise.all([fetch(url), fetch(url)]);
      expect(r1.headers.get(CACHE_STATUS_HEADER)).toBe('STALE');
      expect(await r1.json()).toEqual([{ close: 10 }]);
      expect(await r2.json()).toEqual([{ close: 10 }]);

      // Allow loopback background refresh (upstream latency ~20ms) to land.
      await new Promise((resolve) => setTimeout(resolve, 400));
      const r3 = await fetch(url);
      expect(r3.headers.get(CACHE_STATUS_HEADER)).toBe('HIT');
      expect(await r3.json()).toEqual([{ close: 42 }]);
      // 1 initial miss + 1 deduplicated revalidation = 2 upstream calls total.
      expect(counter.calls).toBe(2);
    });
  });
});
