import { describe, expect, it, vi } from 'vitest';
import { KrakenDatafeed, KRAKEN_SYMBOLS } from './krakenDatafeed';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

function ohlcRow(time: number, close: string): unknown[] {
  return [time, close, close, close, close, '0', '0', 1];
}

describe('KrakenDatafeed', () => {
  it('requests OHLC on the Kraken pair, parses vendor-keyed results, and trims to barCount', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({
        error: [],
        result: {
          XXMRZUSD: [
            ohlcRow(1_704_067_200, '2'),
            ohlcRow(1_704_067_260, '1'),
            ohlcRow(1_704_067_320, '3'),
          ],
          last: 1_704_067_320,
        },
      }),
    );
    const feed = new KrakenDatafeed({ fetch: fetcher, barCount: 2 });

    const bars = await feed.getBars('XMRUSD', '1h');

    const url = new URL(fetcher.mock.calls[0]?.[0] ?? '', 'http://localhost');
    expect(url.origin + url.pathname).toBe('http://localhost/api/kraken/0/public/OHLC');
    expect(Object.fromEntries(url.searchParams)).toEqual({ pair: 'XMRUSD', interval: '60' });
    expect(bars.map((bar) => bar.close)).toEqual([1, 3]);
    expect(bars[0]).toEqual({ time: 1_704_067_260, open: 1, high: 1, low: 1, close: 1 });
  });

  it('maps every KRAKEN_SYMBOLS timeframe onto a Kraken minute interval', async () => {
    const fetcher = vi.fn(async (_url: string) =>
      jsonResponse({ error: [], result: { XXMRZUSD: [ohlcRow(1, '1')], last: 1 } }),
    );
    const feed = new KrakenDatafeed({ fetch: fetcher });

    await feed.getBars('XMRUSD', '1m');
    await feed.getBars('XMRUSD', '5m');
    await feed.getBars('XMRUSD', '15m');
    await feed.getBars('XMRUSD', '4h');
    await feed.getBars('XMRUSD', '1D');

    expect(fetcher.mock.calls.map((call) => new URL(call[0], 'http://localhost').searchParams.get('interval'))).toEqual([
      '1', '5', '15', '240', '1440',
    ]);
  });

  it('derives quotes from the ticker close vs. open and omits failures', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('NOPE')) return jsonResponse({ error: ['EQuery:Unknown asset pair'] });
      return jsonResponse({ error: [], result: { XXMRZUSD: { c: ['400.00', '1'], o: '380.00' } } });
    });
    const feed = new KrakenDatafeed({ fetch: fetcher });

    const quotes = await feed.getQuotes(['XMRUSD', 'NOPE']);
    expect(quotes).toHaveLength(1);
    expect(quotes[0]?.symbol).toBe('XMRUSD');
    expect(quotes[0]?.price).toBe(400);
    expect(quotes[0]?.changePercent).toBeCloseTo((400 / 380 - 1) * 100, 6);
  });

  it('exposes the Kraken spot instruments and rejects unknown symbols before fetching', async () => {
    const fetcher = vi.fn(async () => jsonResponse({ error: [], result: {} }));
    const feed = new KrakenDatafeed({ fetch: fetcher });

    const symbols = await feed.getSymbols();
    expect(symbols.map((symbol) => symbol.symbol)).toEqual(Object.keys(KRAKEN_SYMBOLS));
    expect(symbols.every((symbol) => symbol.assetClass === 'crypto')).toBe(true);

    await expect(feed.getBars('BTCUSD', '1h')).rejects.toThrow('Invalid Kraken symbol');
    expect(fetcher).not.toHaveBeenCalled();
    await expect(feed.getBars('XMRUSD', '1h')).rejects.toThrow('malformed OHLC');
  });
});
