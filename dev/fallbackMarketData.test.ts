import { describe, expect, it, vi } from 'vitest';
import { fetchTwelveFxBars, fetchYahooBars, SecondaryMarketData } from './fallbackMarketData';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

const TWELVE_VALUES = {
  status: 'ok',
  values: [
    { datetime: '2024-01-01 01:00:00', open: '150.1', high: '150.3', low: '150.0', close: '150.2' },
    { datetime: '2024-01-01 00:00:00', open: '150.0', high: '150.2', low: '149.9', close: '150.1' },
  ],
};

const YAHOO_CHART = {
  chart: {
    result: [
      {
        timestamp: [1_704_070_800, 1_704_067_200, 1_704_074_400],
        indicators: {
          quote: [{ open: [10, 9, null], high: [11, 10, null], low: [9, 8, null], close: [10, 9, null] }],
        },
      },
    ],
    error: null,
  },
};

describe('secondary FX and fallback market feeds', () => {
  it('normalizes Yahoo timestamps and skips null bars', async () => {
    const fetcher = vi.fn(async (_url: string) => jsonResponse(YAHOO_CHART));
    const bars = await fetchYahooBars('USDJPY', '1h', { fetch: fetcher, barCount: 100 });
    expect(bars).toEqual([
      { time: 1_704_067_200, open: 9, high: 10, low: 8, close: 9 },
      { time: 1_704_070_800, open: 10, high: 11, low: 9, close: 10 },
    ]);
    const url = new URL(fetcher.mock.calls[0]?.[0] ?? '');
    expect(url.pathname).toBe('/v8/finance/chart/USDJPY%3DX');
    expect(url.searchParams.get('interval')).toBe('1h');
  });

  it('normalizes Twelve Data FX candles to ascending UTC bars', async () => {
    const fetcher = vi.fn(async (_url: string) => jsonResponse(TWELVE_VALUES));
    const bars = await fetchTwelveFxBars('USDJPY', '5m', { fetch: fetcher, barCount: 50 });
    expect(bars.map((bar) => bar.close)).toEqual([150.1, 150.2]);
    expect(Number(bars[1]?.time) - Number(bars[0]?.time)).toBe(3600);
    const url = new URL(fetcher.mock.calls[0]?.[0] ?? '');
    expect(url.searchParams.get('symbol')).toBe('USD/JPY');
    expect(url.searchParams.get('interval')).toBe('5min');
    expect(url.searchParams.get('timezone')).toBe('UTC');
    expect(url.searchParams.get('apikey')).toBe('demo');
  });

  it('caches FX responses and serves stale bars during rate-limit cooldowns without hammering upstream', async () => {
    let clock = 1_704_067_200_000;
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('twelvedata.com')) {
        if (fetcher.mock.calls.length > 1) return jsonResponse({ status: 'error', message: 'limit' }, 429);
        return jsonResponse(TWELVE_VALUES);
      }
      return jsonResponse({ error: 'limit' }, 429);
    });
    const loader = new SecondaryMarketData({
      fetch: fetcher,
      now: () => clock,
      paceMs: 0,
      sleep: async () => undefined,
    });

    const first = await loader.getFxBars('USDJPY', '1h');
    expect(first).toHaveLength(2);
    await loader.getFxBars('USDJPY', '1h');
    expect(fetcher).toHaveBeenCalledTimes(1);

    clock += 10 * 60_000;
    const stale = await loader.getFxBars('USDJPY', '1h');
    expect(stale).toEqual(first);
    const callsAtStale = fetcher.mock.calls.length;
    expect(callsAtStale).toBe(3); // one 429 from Twelve Data and one from Yahoo fallback

    await loader.getFxBars('USDJPY', '1h');
    expect(fetcher.mock.calls.length).toBe(callsAtStale);
  });
});
