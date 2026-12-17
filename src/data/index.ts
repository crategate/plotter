import type { MarketDatafeed } from '../types/market';
import { CompositeDatafeed } from './compositeDatafeed';

/** US equities use Alpaca through the credential-keeping dev server; crypto uses Backpack's public API. */
export const datafeed: MarketDatafeed = new CompositeDatafeed();
