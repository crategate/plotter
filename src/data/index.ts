import type { MarketDatafeed } from '../types/market';
import { MockDatafeed } from './mockDatafeed';

/** The single datafeed instance. Swap this binding to move from mock data to a real exchange or vendor adapter. */
export const datafeed: MarketDatafeed = new MockDatafeed();
