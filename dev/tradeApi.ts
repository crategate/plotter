import type { Plugin, ViteDevServer } from 'vite';
import { alpacaCredentials, type AlpacaCredentials } from './marketDataApi';
import { defaultMarketFetch, marketJson, type MarketFetch } from '../src/data/providerUtils';

/**
 * Trade execution proxy for the radial menu. Runs in dev + preview only:
 * Alpaca API keys never enter the browser bundle, and orders land on PAPER
 * trading unless `ALPACA_TRADING_MODE=live` is set explicitly. Crypto venues
 * sign in-browser and never route through here; this proxy only serves mark
 * prices so the limit-price dial can anchor on the venue's own mid.
 */

const MARK_ROUTE = '/api/trade/mark';
const BALANCE_ROUTE = '/api/trade/balance';
const ORDER_ROUTE = '/api/trade/order';
const TRADING_BASE_PAPER = 'https://paper-api.alpaca.markets';
const TRADING_BASE_LIVE = 'https://api.alpaca.markets';
const HL_INFO = 'https://api.hyperliquid.xyz/info';
const PHOENIX_API = 'https://perp-api.phoenix.trade';
const JUP_PRICE = 'https://api.jup.ag/price/v3';
const STOCK_SYMBOL = /^[A-Z][A-Z0-9.-]{0,14}$/;

const COIN_SYMBOL = /^[A-Z]{2,10}$/;
const JUP_MINTS: Record<string, string> = {
  SOL: 'So11111111111111111111111111111111111111112',
  ETH: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
  BTC: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh',
};

export type TradePlatform = 'alpaca' | 'hyperliquid' | 'phoenix' | 'jupiter';

export function isTradePlatform(value: string): value is TradePlatform {
  return value === 'alpaca' || value === 'hyperliquid' || value === 'phoenix' || value === 'jupiter';
}

export interface TradeApiOptions {
  fetch?: MarketFetch;
  env?: NodeJS.ProcessEnv;
  /** Alpaca trading base override for tests (paper vs live). */
  tradingApiBaseUrl?: string;
}

function coinOf(symbol: string): string {
  return symbol.replace(/USD(T)?$/i, '').toUpperCase();
}

function numberFrom(value: unknown): number {
  const parsed = typeof value === 'string' ? Number.parseFloat(value) : typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : Number.NaN;
}

async function alpacaMarkPrice(symbol: string, credentials: AlpacaCredentials, fetcher: MarketFetch, apiBaseUrl: string): Promise<number> {
  const url = `${apiBaseUrl.replace(/\/+$/, '')}/v2/stocks/${encodeURIComponent(symbol)}/trades/latest?feed=iex`;
  const payload = (await marketJson(fetcher, url, 'Alpaca', {
    headers: {
      Accept: 'application/json',
      'APCA-API-KEY-ID': credentials.keyId,
      'APCA-API-SECRET-KEY': credentials.secretKey,
    },
  })) as { trade?: { p?: unknown } };
  const price = numberFrom(payload.trade?.p);
  if (Number.isNaN(price)) throw new Error('Alpaca returned no last trade');
  return price;
}

async function hyperliquidMarkPrice(symbol: string, fetcher: MarketFetch): Promise<number> {
  const payload = (await marketJson(fetcher, HL_INFO, 'Hyperliquid', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'allMids' }),
  })) as Record<string, unknown>;
  const price = numberFrom(payload[coinOf(symbol)]);
  if (Number.isNaN(price)) throw new Error('Hyperliquid returned no mid');
  return price;
}

async function phoenixMarkPrice(symbol: string, fetcher: MarketFetch): Promise<number> {
  const coin = coinOf(symbol);
  const payload = (await marketJson(fetcher, `${PHOENIX_API}/v1/market/${coin}/mark-price`, 'Phoenix')) as Record<string, unknown>;
  const price = numberFrom(payload.markPrice ?? payload.price ?? payload.mark_price);
  if (Number.isNaN(price)) throw new Error('Phoenix returned no mark price');
  return price;
}

async function jupiterMarkPrice(symbol: string, fetcher: MarketFetch): Promise<number> {
  const mint = JUP_MINTS[coinOf(symbol)];
  if (mint === undefined) throw new Error(`No Jupiter mint for ${symbol}`);
  const payload = (await marketJson(fetcher, `${JUP_PRICE}?mints=${mint}`, 'Jupiter')) as Record<string, Record<string, unknown>>;
  const price = numberFrom(payload[mint]?.usdPrice ?? payload[mint]?.price ?? payload[mint]?.usd);
  if (Number.isNaN(price)) throw new Error('Jupiter returned no price');
  return price;
}

/** Venue mark price for the limit-price dial anchor. */
export async function fetchMarkPrice(platform: TradePlatform, symbol: string, options: TradeApiOptions = {}): Promise<number> {
  const normalized = symbol.trim().toUpperCase();
  if (!COIN_SYMBOL.test(coinOf(normalized))) throw new Error('Invalid trade symbol');
  const fetcher = options.fetch ?? defaultMarketFetch();
  switch (platform) {
    case 'alpaca': {
      const credentials = alpacaCredentials(options.env);
      if (credentials === null) throw new Error('Alpaca API credentials are not configured');
      return alpacaMarkPrice(normalized, credentials, fetcher, 'https://data.alpaca.markets');
    }
    case 'hyperliquid':
      return hyperliquidMarkPrice(normalized, fetcher);
    case 'phoenix':
      return phoenixMarkPrice(normalized, fetcher);
    case 'jupiter':
      return jupiterMarkPrice(normalized, fetcher);
  }
  throw new Error(`Unknown trade platform: ${platform}`);
}

export interface TradeOrderRequest {
  symbol: string;
  side: 'buy' | 'sell';
  type: 'market' | 'limit';
  notional: number;
  limitPrice?: number;
  takeProfit?: number;
  stopLoss?: number;
}

export function isTradeOrderRequest(value: unknown): value is TradeOrderRequest {
  if (typeof value !== 'object' || value === null) return false;
  const order = value as Record<string, unknown>;
  const side = order.side;
  const type = order.type;
  const notional = order.notional;
  return (
    typeof order.symbol === 'string' &&
    (side === 'buy' || side === 'sell') &&
    (type === 'market' || type === 'limit') &&
    typeof notional === 'number' &&
    Number.isFinite(notional) &&
    notional > 0
  );
}

/** Places a paper-market order. Bracket class when TP/SL prices ride along. */
export async function submitAlpacaOrder(request: TradeOrderRequest, options: TradeApiOptions = {}): Promise<{ id: string }> {
  const symbol = request.symbol.trim().toUpperCase();
  if (!STOCK_SYMBOL.test(symbol)) throw new Error('Invalid stock symbol');
  const credentials = alpacaCredentials(options.env);
  if (credentials === null) throw new Error('Alpaca API credentials are not configured');

  const fetcher = options.fetch ?? defaultMarketFetch();
  const mark = await alpacaMarkPrice(symbol, credentials, fetcher, 'https://data.alpaca.markets');
  const reference = request.type === 'limit' && request.limitPrice !== undefined && request.limitPrice > 0 ? request.limitPrice : mark;
  const qty = Math.round((request.notional / reference) * 10_000) / 10_000;
  if (qty <= 0) throw new Error('Notional too small for a share');

  const body: Record<string, unknown> = {
    symbol,
    qty: String(qty),
    side: request.side,
    type: request.type,
    time_in_force: 'day',
  };
  if (request.type === 'limit') body.limit_price = String(request.limitPrice);
  if (request.takeProfit !== undefined || request.stopLoss !== undefined) {
    body.order_class = 'bracket';
    if (request.takeProfit !== undefined) body.take_profit = { limit_price: String(request.takeProfit) };
    if (request.stopLoss !== undefined) body.stop_loss = { stop_price: String(request.stopLoss) };
  }

  const live = options.env?.ALPACA_TRADING_MODE === 'live';
  const base = options.tradingApiBaseUrl ?? (live ? TRADING_BASE_LIVE : TRADING_BASE_PAPER);
  const payload = (await marketJson(fetcher, `${base.replace(/\/+$/, '')}/v2/orders`, 'Alpaca trading', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'APCA-API-KEY-ID': credentials.keyId,
      'APCA-API-SECRET-KEY': credentials.secretKey,
    },
    body: JSON.stringify(body),
  })) as { id?: unknown };
  if (typeof payload.id !== 'string') throw new Error('Alpaca returned no order id');
  return { id: payload.id };
}

/** Account value on the venue, for the size dial cap. Alpaca equity; Hyperliquid cross-margin value. */
export async function fetchAccountBalance(
  platform: TradePlatform,
  wallet: string | null,
  options: TradeApiOptions = {},
): Promise<number> {
  const fetcher = options.fetch ?? defaultMarketFetch();
  switch (platform) {
    case 'alpaca': {
      const credentials = alpacaCredentials(options.env);
      if (credentials === null) throw new Error('Alpaca API credentials are not configured');
      const live = options.env?.ALPACA_TRADING_MODE === 'live';
      const base = options.tradingApiBaseUrl ?? (live ? TRADING_BASE_LIVE : TRADING_BASE_PAPER);
      const payload = (await marketJson(fetcher, `${base.replace(/\/+$/, '')}/v2/account`, 'Alpaca account', {
        headers: {
          Accept: 'application/json',
          'APCA-API-KEY-ID': credentials.keyId,
          'APCA-API-SECRET-KEY': credentials.secretKey,
        },
      })) as { equity?: unknown };
      const equity = numberFrom(payload.equity);
      if (Number.isNaN(equity)) throw new Error('Alpaca returned no account equity');
      return equity;
    }
    case 'hyperliquid': {
      if (wallet === null || !wallet.startsWith('0x')) throw new Error('Hyperliquid balance needs a connected EVM wallet');
      const payload = (await marketJson(fetcher, HL_INFO, 'Hyperliquid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'clearinghouseState', user: wallet }),
      })) as { marginSummary?: { accountValue?: unknown } };
      const value = numberFrom(payload.marginSummary?.accountValue);
      if (Number.isNaN(value)) throw new Error('Hyperliquid returned no account value');
      return value;
    }
    case 'jupiter':
    case 'phoenix':
      throw new Error(`${platform} balance is not available yet`);
  }
}

function reply(response: import('node:http').ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json');
  response.setHeader('Cache-Control', 'no-store');
  response.end(JSON.stringify(body));
}

function readBody(request: import('node:http').IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    request.on('data', (chunk: Buffer) => {
      data += chunk.toString();
      if (data.length > 16_000) reject(new Error('Order payload too large'));
    });
    request.on('end', () => resolve(data));
    request.on('error', reject);
  });
}

/** Adds /api/trade/mark + /api/trade/order to Vite dev and preview. Credentials never enter the browser bundle. */
export function plotterTradeApiPlugin(options: TradeApiOptions = {}): Plugin {
  const configure = (server: Pick<ViteDevServer, 'middlewares'>): void => {
    server.middlewares.use(async (request, response, next) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const origin = request.headers.origin;
      if (origin !== undefined && origin !== `http://${request.headers.host}`) {
        reply(response, 403, { error: 'Cross-origin trade requests are not allowed' });
        return;
      }
      if (url.pathname === MARK_ROUTE) {
        if (request.method !== 'GET') {
          reply(response, 405, { error: 'Only GET is supported' });
          return;
        }
        const platform = url.searchParams.get('platform') ?? '';
        const symbol = url.searchParams.get('symbol') ?? '';
        if (!isTradePlatform(platform)) {
          reply(response, 400, { error: 'A valid platform is required' });
          return;
        }
        try {
          reply(response, 200, { price: await fetchMarkPrice(platform, symbol, options) });
        } catch (error) {
          reply(response, 502, { error: error instanceof Error ? error.message : 'Mark price request failed' });
        }
        return;
      }
      if (url.pathname === BALANCE_ROUTE) {
        if (request.method !== 'GET') {
          reply(response, 405, { error: 'Only GET is supported' });
          return;
        }
        const platform = url.searchParams.get('platform') ?? '';
        const wallet = url.searchParams.get('wallet');
        if (!isTradePlatform(platform)) {
          reply(response, 400, { error: 'A valid platform is required' });
          return;
        }
        try {
          reply(response, 200, { balance: await fetchAccountBalance(platform, wallet, options) });
        } catch (error) {
          reply(response, 502, { error: error instanceof Error ? error.message : 'Balance request failed' });
        }
        return;
      }
      if (url.pathname === ORDER_ROUTE) {
        if (request.method !== 'POST') {
          reply(response, 405, { error: 'Only POST is supported' });
          return;
        }
        try {
          const parsed: unknown = JSON.parse(await readBody(request));
          if (!isTradeOrderRequest(parsed)) {
            reply(response, 400, { error: 'A valid order payload is required' });
            return;
          }
          reply(response, 200, await submitAlpacaOrder(parsed, options));
        } catch (error) {
          reply(response, 502, { error: error instanceof Error ? error.message : 'Order request failed' });
        }
        return;
      }
      next();
    });
  };
  return {
    name: 'plotter-trade-api',
    configureServer: configure,
    configurePreviewServer: configure,
  };
}
