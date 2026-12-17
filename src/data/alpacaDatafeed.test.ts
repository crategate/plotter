import { describe, expect, it, vi } from 'vitest';
import { AlpacaDatafeed } from './alpacaDatafeed';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

const bars = [
  { time: 1_704_070_800, open: 11, high: 12, low: 10, close: 11 },
  { time: 1_704_067_200, open: 9, high: 11, low: 8, close: 10 },
];

describe('AlpacaDatafeed', () => {
  it('calls only the same-origin middleware and validates and sorts canonical candles', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse(bars));
    const feed = new AlpacaDatafeed({ fetch: fetcher });

    await expect(feed.getBars('aapl', '1h')).resolves.toEqual([bars[1], bars[0]]);
    const url = new URL(fetcher.mock.calls[0]?.[0] ?? '', 'http://localhost');
    expect(url.origin).toBe('http://localhost');
    expect(url.pathname).toBe('/api/market/bars');
    expect(Object.fromEntries(url.searchParams)).toEqual({ symbol: 'AAPL', timeframe: '1h' });
    const init = fetcher.mock.calls[0]?.[1];
    expect(init?.headers).toBeUndefined();
  });

  it('returns stock and ETF instruments without mock-only fields', async () => {
    const symbols = await new AlpacaDatafeed({ fetch: vi.fn() }).getSymbols();

    expect(symbols.some((symbol) => symbol.symbol === 'AAPL')).toBe(true);
    expect(symbols.some((symbol) => symbol.symbol === 'SPY')).toBe(true);
    expect(symbols.every((symbol) => symbol.assetClass !== 'crypto')).toBe(true);
    expect(symbols[0]).not.toHaveProperty('basePrice');
  });

  it('rejects injection-like symbols before making a request', async () => {
    const fetcher = vi.fn(async () => jsonResponse([]));
    const feed = new AlpacaDatafeed({ fetch: fetcher });

    await expect(feed.getBars('AAPL/../admin', '1h')).rejects.toThrow('Invalid Alpaca symbol');
    await expect(feed.getBars('AAPL?feed=sip', '1h')).rejects.toThrow('Invalid Alpaca symbol');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rejects malformed middleware responses and non-success statuses', async () => {
    const fetcher = vi.fn(async () => jsonResponse({ bars: [] }));
    const feed = new AlpacaDatafeed({ fetch: fetcher });
    await expect(feed.getBars('AAPL', '1h')).rejects.toThrow('non-array');

    fetcher.mockResolvedValueOnce(jsonResponse([{ ...bars[0], close: 'bad' }]));
    await expect(feed.getBars('AAPL', '1h')).rejects.toThrow('invalid OHLC');
    fetcher.mockResolvedValueOnce(jsonResponse({ error: 'upstream down' }, 502));
    await expect(feed.getBars('AAPL', '1h')).rejects.toThrow('HTTP 502');
  });

  it('derives quotes from daily bars and leaves failed symbols out', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (new URL(url, 'http://localhost').searchParams.get('symbol') === 'MSFT') return jsonResponse({}, 502);
      return jsonResponse([
        { time: 1_704_153_600, open: 100, high: 112, low: 99, close: 110 },
        { time: 1_704_067_200, open: 98, high: 102, low: 97, close: 100 },
      ]);
    });
    const feed = new AlpacaDatafeed({ fetch: fetcher });

    const quotes = await feed.getQuotes(['AAPL', 'MSFT']);
    expect(quotes).toHaveLength(1);
    expect(quotes[0]?.symbol).toBe('AAPL');
    expect(quotes[0]?.price).toBe(110);
    expect(quotes[0]?.changePercent).toBeCloseTo(10, 10);
    expect(new URL(fetcher.mock.calls[0]?.[0] ?? '', 'http://localhost').searchParams.get('timeframe')).toBe('1D');
  });
});
