import { describe, expect, it, vi } from 'vitest';
import type { MarketDatafeed } from '../types/market';
import { CompositeDatafeed } from './compositeDatafeed';

function provider(): MarketDatafeed & { getBars: ReturnType<typeof vi.fn> } {
  return {
    getSymbols: vi.fn(async () => []),
    getBars: vi.fn(async () => []),
    getQuotes: vi.fn(async () => []),
  };
}

describe('CompositeDatafeed', () => {
  it('routes stocks to Alpaca and crypto including BP to Backpack', async () => {
    const stocks = provider();
    const crypto = provider();
    const feed = new CompositeDatafeed(stocks, crypto);
    await feed.getBars('AAPL', '1D');
    await feed.getBars('BTCUSD', '1h');
    await feed.getBars('BPUSD', '15m');
    expect(stocks.getBars).toHaveBeenCalledExactlyOnceWith('AAPL', '1D');
    expect(crypto.getBars).toHaveBeenNthCalledWith(1, 'BTCUSD', '1h');
    expect(crypto.getBars).toHaveBeenNthCalledWith(2, 'BPUSD', '15m');
  });

  it('lists the combined canonical catalog and groups quote requests', async () => {
    const stocks = provider();
    const crypto = provider();
    const feed = new CompositeDatafeed(stocks, crypto);
    expect(await feed.getSymbols()).toContainEqual({ symbol: 'BPUSD', name: 'Backpack', assetClass: 'crypto' });
    await feed.getQuotes(['AAPL', 'BTCUSD', 'SPY', 'BPUSD']);
    expect(stocks.getQuotes).toHaveBeenCalledExactlyOnceWith(['AAPL', 'SPY']);
    expect(crypto.getQuotes).toHaveBeenCalledExactlyOnceWith(['BTCUSD', 'BPUSD']);
  });
});
