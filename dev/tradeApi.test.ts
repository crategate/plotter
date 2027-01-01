import { describe, expect, it } from 'vitest';
import { fetchMarkPrice, isTradeOrderRequest, submitAlpacaOrder, type TradeOrderRequest } from './tradeApi';

/** Fake fetch serving queued JSON payloads and recording every call. */
function fakeFetch(responses: Array<{ status: number; body: unknown }>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = (async (input: string | URL | globalThis.Request, init?: RequestInit) => {
    const next = responses.shift();
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url, init });
    if (next === undefined) throw new Error('No queued response');
    return new Response(JSON.stringify(next.body), { status: next.status });
  }) as typeof fetch;
  return { fetcher, calls };
}

const ENV = { APCA_API_KEY_ID: 'key', APCA_API_SECRET_KEY: 'secret' } as NodeJS.ProcessEnv;

describe('fetchMarkPrice', () => {
  it('reads the hyperliquid allMids mid for the chart symbol', async () => {
    const { fetcher, calls } = fakeFetch([{ status: 200, body: { BTC: '97000.5', ETH: '3400' } }]);
    const price = await fetchMarkPrice('hyperliquid', 'BTCUSD', { fetch: fetcher });
    expect(price).toBe(97_000.5);
    expect(calls[0]?.url).toBe('https://api.hyperliquid.xyz/info');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ type: 'allMids' });
  });

  it('reads the alpaca last trade with server-side credentials', async () => {
    const { fetcher, calls } = fakeFetch([{ status: 200, body: { trade: { p: '104.5' } } }]);
    const price = await fetchMarkPrice('alpaca', 'NVDA', { fetch: fetcher, env: ENV });
    expect(price).toBe(104.5);
    expect(calls[0]?.url).toContain('data.alpaca.markets/v2/stocks/NVDA/trades/latest');
  });

  it('rejects unknown platforms and garbage symbols', async () => {
    await expect(fetchMarkPrice('fidelity' as 'alpaca', 'NVDA', { fetch: fakeFetch([]).fetcher, env: ENV })).rejects.toThrow();
    await expect(fetchMarkPrice('hyperliquid', '../../etc', { fetch: fakeFetch([]).fetcher })).rejects.toThrow('Invalid trade symbol');
  });
});

describe('submitAlpacaOrder', () => {
  const quote = { status: 200, body: { trade: { p: '104.5' } } };

  it('places a paper-trading market order sized from the notional', async () => {
    const { fetcher, calls } = fakeFetch([quote, { status: 200, body: { id: 'order-1' } }]);
    const result = await submitAlpacaOrder({ symbol: 'NVDA', side: 'buy', type: 'market', notional: 1045 }, { fetch: fetcher, env: ENV });
    expect(result).toEqual({ id: 'order-1' });
    const orderCall = calls[1];
    expect(orderCall?.url).toBe('https://paper-api.alpaca.markets/v2/orders');
    expect(JSON.parse(String(orderCall?.init?.body))).toMatchObject({ symbol: 'NVDA', qty: '10', side: 'buy', type: 'market', time_in_force: 'day' });
  });

  it('builds a bracket order when TP/SL prices ride along', async () => {
    const { fetcher, calls } = fakeFetch([quote, { status: 200, body: { id: 'order-2' } }]);
    const request: TradeOrderRequest = {
      symbol: 'NVDA',
      side: 'buy',
      type: 'limit',
      notional: 1045,
      limitPrice: 100,
      takeProfit: 120,
      stopLoss: 95,
    };
    await submitAlpacaOrder(request, { fetch: fetcher, env: ENV });
    const body = JSON.parse(String(calls[1]?.init?.body));
    expect(body).toMatchObject({
      qty: '10.45', // notional / limit price, 4dp
      type: 'limit',
      limit_price: '100',
      order_class: 'bracket',
      take_profit: { limit_price: '120' },
      stop_loss: { stop_price: '95' },
    });
  });

  it('validates the payload shape before touching the network', () => {
    expect(isTradeOrderRequest({ symbol: 'NVDA', side: 'buy', type: 'market', notional: 100 })).toBe(true);
    expect(isTradeOrderRequest({ symbol: 'NVDA', side: 'long', type: 'market', notional: 100 })).toBe(false);
    expect(isTradeOrderRequest({ symbol: 'NVDA', side: 'buy', type: 'market', notional: -5 })).toBe(false);
    expect(isTradeOrderRequest(null)).toBe(false);
  });
});
