import type { Candle, MarketDatafeed, Quote, SymbolInfo, Timeframe } from '../types/market';
import { AlpacaDatafeed } from './alpacaDatafeed';
import { BackpackDatafeed } from './backpackDatafeed';
import { FredDatafeed } from './fredDatafeed';
import { INSTRUMENTS } from './instruments';

/** Routes each canonical symbol to its provider without leaking vendor IDs into chart code. */
export class CompositeDatafeed implements MarketDatafeed {
  constructor(
    private readonly stocks: MarketDatafeed = new AlpacaDatafeed(),
    private readonly crypto: MarketDatafeed = new BackpackDatafeed(),
    private readonly bonds: MarketDatafeed = new FredDatafeed(),
  ) {}

  getSymbols = async (): Promise<SymbolInfo[]> =>
    INSTRUMENTS.map(({ symbol, name, assetClass }) => ({ symbol, name, assetClass }));

  getBars = (symbol: string, timeframe: Timeframe): Promise<Candle[]> =>
    this.provider(symbol).getBars(symbol, timeframe);

  getQuotes = async (symbols: readonly string[]): Promise<Quote[]> => {
    const groups: [MarketDatafeed, string[]][] = [[this.stocks, []], [this.crypto, []], [this.bonds, []]];
    for (const symbol of symbols) {
      const index = this.groupIndex(symbol);
      groups[index][1].push(symbol);
    }
    const results = await Promise.all(groups.map(([provider, listed]) => provider.getQuotes(listed)));
    return results.flat();
  };

  private provider(symbol: string): MarketDatafeed {
    const index = this.groupIndex(symbol);
    return index === 1 ? this.crypto : index === 2 ? this.bonds : this.stocks;
  }

  private groupIndex(symbol: string): number {
    const assetClass = this.assetClass(symbol);
    // Stocks, ETFs, and FX all go through /api/market/bars, which routes server-side.
    return assetClass === 'crypto' ? 1 : assetClass === 'bond' ? 2 : 0;
  }

  private assetClass(symbol: string) {
    return INSTRUMENTS.find((instrument) => instrument.symbol === symbol)?.assetClass;
  }
}
