import type { MarketDatafeed } from '../types/market';
import { CompositeDatafeed } from './compositeDatafeed';

/** Stocks/ETFs use Alpaca with cached Yahoo fallback; FX uses cached server feeds; crypto uses Backpack; yields use FRED. */
export const datafeed: MarketDatafeed = new CompositeDatafeed();
