import type { Candle, MarketDatafeed, Quote, SymbolInfo, Timeframe } from '../types/market';
import { AlpacaDatafeed } from './alpacaDatafeed';
import { BackpackDatafeed } from './backpackDatafeed';
import { INSTRUMENTS } from './instruments';

/** Routes each canonical symbol to its provider without leaking vendor IDs into chart code. */
export class CompositeDatafeed implements MarketDatafeed {
  constructor(
    private readonly stocks: MarketDatafeed = new AlpacaDatafeed(),
    private readonly crypto: MarketDatafeed = new BackpackDatafeed(),
  ) {}

  getSymbols = async (): Promise<SymbolInfo[]> =>
    INSTRUMENTS.map(({ symbol, name, assetClass }) => ({ symbol, name, assetClass }));

  getBars = (symbol: string, timeframe: Timeframe): Promise<Candle[]> =>
    this.provider(symbol).getBars(symbol, timeframe);

  getQuotes = async (symbols: readonly string[]): Promise<Quote[]> => {
    const groups: [MarketDatafeed, string[]][] = [[this.stocks, []], [this.crypto, []]];
    for (const symbol of symbols) groups[this.isCrypto(symbol) ? 1 : 0][1].push(symbol);
    const results = await Promise.all(groups.map(([provider, listed]) => provider.getQuotes(listed)));
    return results.flat();
  };

  private provider(symbol: string): MarketDatafeed {
    return this.isCrypto(symbol) ? this.crypto : this.stocks;
  }

  private isCrypto(symbol: string): boolean {
    return INSTRUMENTS.find((instrument) => instrument.symbol === symbol)?.assetClass === 'crypto';
  }
}
