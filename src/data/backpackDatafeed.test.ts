import { describe, expect, it, vi } from 'vitest';
import { TIMEFRAME_SECONDS } from '../types/market';
import { BackpackDatafeed } from './backpackDatafeed';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

function kline(start: string, close: string): Record<string, string> {
  return { start, open: close, high: close, low: close, close, volume: '123.45' };
}

describe('BackpackDatafeed', () => {
  it('requests verified BP_USDC klines with second timestamps and canonicalizes the response', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse([kline('2024-01-01 00:04:00', '4'), kline('2024-01-01 00:00:00', '1')]),
    );
    const now = 1_704_067_200_000;
    const feed = new BackpackDatafeed({ fetch: fetcher, now: () => now, barCount: 100 });

    const bars = await feed.getBars('BP_USDC', '4h');

    const url = new URL(fetcher.mock.calls[0]?.[0] ?? '', 'http://localhost');
    expect(url.origin + url.pathname).toBe('http://localhost/api/backpack/api/v1/klines');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      symbol: 'BP_USDC',
      interval: '4h',
      startTime: String(now / 1000 - TIMEFRAME_SECONDS['4h'] * 100),
      endTime: String(now / 1000),
    });
    expect(bars.map((bar) => bar.close)).toEqual([1, 4]);
    expect(bars[0]).toEqual({ time: 1_704_067_200, open: 1, high: 1, low: 1, close: 1 });
    expect(bars[0]).not.toHaveProperty('volume');
  });

  it('maps static UI crypto symbols to Backpack USDC markets and lowercase native names', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse([]));
    const feed = new BackpackDatafeed({ fetch: fetcher });

    await feed.getBars('BTCUSD', '1D');
    await feed.getBars('bp_usdc', '1D');

    expect(new URL(fetcher.mock.calls[0]?.[0] ?? '', 'http://localhost').searchParams.get('symbol')).toBe('BTC_USDC');
    expect(new URL(fetcher.mock.calls[0]?.[0] ?? '', 'http://localhost').searchParams.get('interval')).toBe('1d');
    expect(new URL(fetcher.mock.calls[1]?.[0] ?? '', 'http://localhost').searchParams.get('symbol')).toBe('BP_USDC');
  });

  it('exposes only static crypto instruments without mock-only fields', async () => {
    const symbols = await new BackpackDatafeed({ fetch: vi.fn() }).getSymbols();

    expect(symbols.length).toBeGreaterThan(0);
    expect(symbols.every((symbol) => symbol.assetClass === 'crypto')).toBe(true);
    expect(symbols[0]).not.toHaveProperty('basePrice');
  });

  it('rejects invalid symbols, HTTP failures, and malformed kline payloads', async () => {
    const fetcher = vi.fn(async () => jsonResponse({ nope: true }));
    const feed = new BackpackDatafeed({ fetch: fetcher });

    await expect(feed.getBars('BP/USDC', '1h')).rejects.toThrow('Invalid Backpack symbol');
    expect(fetcher).not.toHaveBeenCalled();
    await expect(feed.getBars('BP_USDC', '1h')).rejects.toThrow('non-array');

    fetcher.mockResolvedValueOnce(jsonResponse({}, 429));
    await expect(feed.getBars('BP_USDC', '1h')).rejects.toThrow('HTTP 429');
    fetcher.mockResolvedValueOnce(jsonResponse([{ ...kline('2024-01-01T00:00:00Z', '1'), close: 'not-a-number' }]));
    await expect(feed.getBars('BP_USDC', '1h')).rejects.toThrow('invalid OHLC');
  });

  it('derives quotes from daily bars and omits symbols whose request or data fails', async () => {
    const fetcher = vi.fn(async (url: string) => {
      const symbol = new URL(url, 'http://localhost').searchParams.get('symbol');
      if (symbol === 'ETH_USDC') return jsonResponse({}, 503);
      return jsonResponse([kline('2024-01-02T00:00:00Z', '110'), kline('2024-01-01T00:00:00Z', '100')]);
    });
    const feed = new BackpackDatafeed({ fetch: fetcher });

    const quotes = await feed.getQuotes(['BP_USDC', 'ETHUSD']);
    expect(quotes).toHaveLength(1);
    expect(quotes[0]?.symbol).toBe('BP_USDC');
    expect(quotes[0]?.price).toBe(110);
    expect(quotes[0]?.changePercent).toBeCloseTo(10, 10);
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (const call of fetcher.mock.calls) {
      expect(new URL(call[0], 'http://localhost').searchParams.get('interval')).toBe('1d');
    }
  });
});
