import type { AssetClass, SymbolInfo } from '../types/market';
import type { MarketFetch } from './providerUtils';

/** What the app can chart. `basePrice` is only the mock feed's starting price, so none of these numbers are live. */
export interface Instrument extends SymbolInfo {
  basePrice: number;
}

export const ASSET_CLASS_NAMES: Record<AssetClass, string> = {
  stock: 'Stocks',
  etf: 'ETFs',
  crypto: 'Crypto',
  bond: 'Bonds',
  fx: 'FX',
};

const STOCKS: [symbol: string, name: string, basePrice: number][] = [
  ['AAPL', 'Apple Inc.', 232],
  ['MSFT', 'Microsoft Corporation', 424],
  ['NVDA', 'NVIDIA Corporation', 134],
  ['GOOGL', 'Alphabet Inc. Class A', 178],
  ['AMZN', 'Amazon.com Inc.', 218],
  ['META', 'Meta Platforms Inc.', 585],
  ['TSLA', 'Tesla Inc.', 352],
  ['AVGO', 'Broadcom Inc.', 172],
  ['LLY', 'Eli Lilly and Company', 800],
  ['COST', 'Costco Wholesale Corporation', 940],
  ['NFLX', 'Netflix Inc.', 900],
  ['AMD', 'Advanced Micro Devices Inc.', 138],
  ['JPM', 'JPMorgan Chase & Co.', 240],
  ['V', 'Visa Inc.', 310],
  ['XOM', 'Exxon Mobil Corporation', 118],
  ['UNH', 'UnitedHealth Group Incorporated', 520],
  ['WMT', 'Walmart Inc.', 92],
  ['HD', 'The Home Depot Inc.', 400],
  ['BA', 'The Boeing Company', 176],
  ['GS', 'Goldman Sachs Group Inc.', 585],
  ['INTC', 'Intel Corporation', 23],
  ['ORCL', 'Oracle Corporation', 175],
  ['CRM', 'Salesforce Inc.', 330],
  ['PLTR', 'Palantir Technologies Inc.', 66],
  ['COIN', 'Coinbase Global Inc.', 265],
  ['HOOD', 'Robinhood Markets Inc.', 32],
  ['MSTR', 'Strategy Inc.', 340],
];

const ETFS: [symbol: string, name: string, basePrice: number][] = [
  ['SPY', 'SPDR S&P 500 ETF Trust', 598],
  ['QQQ', 'Invesco QQQ Trust', 512],
  ['IWM', 'iShares Russell 2000 ETF', 224],
  ['DIA', 'SPDR Dow Jones Industrial Average ETF Trust', 418],
  ['QQQM', 'Invesco NASDAQ 100 ETF', 200],
  ['SMH', 'VanEck Semiconductor ETF', 250],
  ['XLK', 'Technology Select Sector SPDR Fund', 230],
  ['XLF', 'Financial Select Sector SPDR Fund', 50],
  ['XLE', 'Energy Select Sector SPDR Fund', 90],
  ['EEM', 'iShares MSCI Emerging Markets ETF', 50],
  ['GLD', 'SPDR Gold Shares', 240],
  ['SLV', 'iShares Silver Trust', 30],
  ['TLT', 'iShares 20+ Year Treasury Bond ETF', 90],
  ['IEF', 'iShares 7-10 Year Treasury Bond ETF', 95],
  ['IEI', 'iShares 3-7 Year Treasury Bond ETF', 120],
  ['SHY', 'iShares 1-3 Year Treasury Bond ETF', 82],
  ['HYG', 'iShares iBoxx $ High Yield Corporate Bond ETF', 80],
  ['LQD', 'iShares iBoxx $ Investment Grade Corporate Bond ETF', 110],
];

const CRYPTO: [symbol: string, name: string, basePrice: number][] = [
  ['BTCUSD', 'Bitcoin', 64000],
  ['ETHUSD', 'Ethereum', 3400],
  ['SOLUSD', 'Solana', 145],
  ['BNBUSD', 'BNB', 600],
  ['XRPUSD', 'XRP', 0.52],
  ['ADAUSD', 'Cardano', 0.46],
  ['DOGEUSD', 'Dogecoin', 0.14],
  ['AVAXUSD', 'Avalanche', 36],
  ['LINKUSD', 'Chainlink', 15],
  ['DOTUSD', 'Polkadot', 7],
  ['LTCUSD', 'Litecoin', 76],
  ['TRXUSD', 'TRON', 0.12],
  ['BPUSD', 'Backpack', 0.6],
  ['XMRUSD', 'Monero', 400],
];

const BONDS: [symbol: string, name: string, basePrice: number][] = [
  ['US5Y', 'US 5-Year Treasury Yield', 4],
  ['US10Y', 'US 10-Year Treasury Yield', 4.2],
];

const FX: [symbol: string, name: string, basePrice: number][] = [
  ['USDJPY', 'US Dollar / Japanese Yen', 162],
];

function instruments(assetClass: AssetClass, rows: [string, string, number][]): Instrument[] {
  return rows.map(([symbol, name, basePrice]) => ({ symbol, name, assetClass, basePrice }));
}

export const INSTRUMENTS: readonly Instrument[] = [
  ...instruments('etf', ETFS),
  ...instruments('stock', STOCKS),
  ...instruments('fx', FX),
  ...instruments('crypto', CRYPTO),
  ...instruments('bond', BONDS),
];

/** What a workspace with no saved watchlist starts with: the index ETFs, the largest tech names, then the blue-chip crypto. */
export const DEFAULT_WATCHLIST: readonly string[] = [
  'SPY',
  'QQQ',
  'IWM',
  'DIA',
  'USDJPY',
  'AAPL',
  'NVDA',
  'MSFT',
  'GOOGL',
  'AMZN',
  'META',
  'TSLA',
  'BTCUSD',
  'ETHUSD',
  'SOLUSD',
  'BNBUSD',
  'XRPUSD',
  'ADAUSD',
  'DOGEUSD',
  'AVAXUSD',
  'LINKUSD',
  'BPUSD',
  'US5Y',
  'US10Y',
];

export function isInstrumentSymbol(symbol: string): boolean {
  return INSTRUMENTS.some((instrument) => instrument.symbol === symbol);
}

/** Tickers accepted for custom ETF/stock search and direct ?symbol= URLs. */
export function isValidMarketSymbol(symbol: string): boolean {
  return /^[A-Z][A-Z0-9.-]{0,14}$/.test(symbol);
}

/**
 * Instruments matching a watchlist search. Symbols that start with the query
 * come first, then name matches. `exclude` hides what is already listed.
 */
export function searchInstruments(query: string, exclude: readonly string[] = [], limit = 8): Instrument[] {
  const needle = query.trim().toLowerCase();
  const matches = (instrument: Instrument): 0 | 1 | 2 => {
    if (needle === '' || instrument.symbol.toLowerCase().startsWith(needle)) return 2;
    return instrument.name.toLowerCase().includes(needle) ? 1 : 0;
  };
  return INSTRUMENTS.filter((instrument) => !exclude.includes(instrument.symbol) && matches(instrument) !== 0)
    .sort((a, b) => matches(b) - matches(a))
    .slice(0, limit);
}

/**
 * The same scoring as `searchInstruments`, over any symbol list — used to
 * search the full fetched US catalog, not just the curated instruments.
 */
export function searchSymbolInfos(
  infos: readonly SymbolInfo[],
  query: string,
  exclude: readonly string[] = [],
  limit = 8,
): SymbolInfo[] {
  const needle = query.trim().toLowerCase();
  const matches = (info: SymbolInfo): 0 | 1 | 2 => {
    if (needle === '' || info.symbol.toLowerCase().startsWith(needle)) return 2;
    return info.name.toLowerCase().includes(needle) ? 1 : 0;
  };
  return infos
    .filter((info) => !exclude.includes(info.symbol) && matches(info) !== 0)
    .sort((a, b) => matches(b) - matches(a))
    .slice(0, limit);
}

const CATALOG_ENDPOINT = '/api/market/symbols';

/**
 * The full US stock/ETF catalog from the dev server's Nasdaq Trader mirror.
 * Falls back to the curated instruments when the endpoint is unavailable
 * (static builds, server down). Curated entries always win over catalog rows.
 */
export async function fetchSymbolCatalog(fetcher: MarketFetch = globalThis.fetch.bind(globalThis)): Promise<SymbolInfo[]> {
  const curated = new Map<string, SymbolInfo>(INSTRUMENTS.map((instrument) => [instrument.symbol, instrument]));
  try {
    const response = await fetcher(CATALOG_ENDPOINT);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) throw new Error('Symbol catalog returned a non-array response');
    for (const row of payload) {
      if (typeof row !== 'object' || row === null) continue;
      const entry = row as Record<string, unknown>;
      const symbol = typeof entry.symbol === 'string' ? entry.symbol : '';
      const name = typeof entry.name === 'string' ? entry.name : '';
      const assetClass = entry.assetClass;
      if (!/^[A-Z]{1,5}$/.test(symbol) || name === '' || (assetClass !== 'stock' && assetClass !== 'etf')) continue;
      if (!curated.has(symbol)) curated.set(symbol, { symbol, name, assetClass });
    }
  } catch {
    // Offline/static build: the curated catalog is still available for search.
  }
  return [...curated.values()];
}
