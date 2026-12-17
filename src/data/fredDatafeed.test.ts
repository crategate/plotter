import { describe, expect, it, vi } from 'vitest';
import { FredDatafeed } from './fredDatafeed';

const CSV = 'observation_date,DGS5\n2024-01-01,4.0\n2024-01-02,.\n2024-01-03,\n2024-01-04,4.1\n2024-01-05,4.05\n';

describe('FredDatafeed', () => {
  it('loads daily Treasury yields, skips missing observations, and forms change candles', async () => {
    const fetcher = vi.fn(async (_url: string) => new Response(CSV));
    const feed = new FredDatafeed({ fetch: fetcher, barCount: 2, now: () => Date.parse('2024-01-10T00:00:00Z') });
    const bars = await feed.getBars('US5Y', '1D');
    expect(bars.map((bar) => [bar.open, bar.high, bar.low, bar.close])).toEqual([
      [4, 4.1, 4, 4.1],
      [4.1, 4.1, 4.05, 4.05],
    ]);
    const url = new URL(fetcher.mock.calls[0]?.[0] ?? '', 'http://localhost');
    expect(url.pathname).toBe('/api/fred/graph/fredgraph.csv');
    expect(url.searchParams.get('id')).toBe('DGS5');
    expect(url.searchParams.get('cosd')).toBe('2020-01-11');
  });

  it('maps US10Y to DGS10 and exposes the bond catalog', async () => {
    const fetcher = vi.fn(async (_url: string) => new Response(CSV));
    const feed = new FredDatafeed({ fetch: fetcher });
    await feed.getBars('US10Y', '1h');
    expect(new URL(fetcher.mock.calls[0]?.[0] ?? '', 'http://localhost').searchParams.get('id')).toBe('DGS10');
    expect(await feed.getSymbols()).toEqual([
      { symbol: 'US5Y', name: 'US 5-Year Treasury Yield', assetClass: 'bond' },
      { symbol: 'US10Y', name: 'US 10-Year Treasury Yield', assetClass: 'bond' },
    ]);
  });

  it('rejects unknown symbols and upstream failures', async () => {
    const feed = new FredDatafeed({ fetch: vi.fn(async () => new Response('', { status: 503 })) });
    await expect(feed.getBars('US2Y', '1D')).rejects.toThrow('Unsupported FRED bond symbol');
    await expect(feed.getBars('US5Y', '1D')).rejects.toThrow('HTTP 503');
  });
});
