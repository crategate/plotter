/**
 * Platform registry for the radial trade menu — pure data plus the ring
 * builders that turn picks into the next circle of options. No DOM.
 */

import type { PlatformId, TradeKind, TradeSide } from '../types/trading';

export interface PlatformSpec {
  id: PlatformId;
  name: string;
  /** Rings offered after the platform pick. */
  kinds: TradeKind[];
  /** Perps get a leverage ring; spot/options go straight to the side ring. */
  supportsLeverage: boolean;
  blurb: string;
}

export const PLATFORMS: readonly PlatformSpec[] = [
  { id: 'hyperliquid', name: 'Hyperliquid', kinds: ['perps', 'spot'], supportsLeverage: true, blurb: 'Perps + spot CLOB' },
  { id: 'jupiter', name: 'Jupiter', kinds: ['spot', 'perps', 'dca'], supportsLeverage: true, blurb: 'Aggregator + perps + DCA' },
  { id: 'phoenix', name: 'Phoenix Trade', kinds: ['perps'], supportsLeverage: true, blurb: 'Solana orderbook perps' },
  { id: 'alpaca', name: 'Alpaca', kinds: ['spot', 'options', 'crypto'], supportsLeverage: false, blurb: 'Stocks · options · crypto' },
];

/** Crypto venues sign with the user's wallet; Alpaca executes through the dev server proxy with server-side keys. */
export function requiresWallet(id: PlatformId): boolean {
  return id !== 'alpaca';
}

export const TRADE_KIND_LABEL: Record<TradeKind, string> = {
  spot: 'Spot',
  perps: 'Perps',
  options: 'Options',
  dca: 'DCA',
  crypto: 'Crypto',
};
export const TRADE_KIND_META: Record<TradeKind, string> = {
  spot: 'Trade the underlying',
  perps: 'Leveraged, no expiry',
  options: 'Contracts & spreads',
  dca: 'Splits the fill over time',
  crypto: '24/7 coins, same account',
};

/** Collateral presets, smallest first. */
export const SIZE_PRESETS: readonly number[] = [100, 250, 500, 1000, 2500, 5000];
/** Leverage ladder for perps. */
export const LEVERAGE_STEPS: readonly number[] = [1, 2, 5, 10, 20, 50];

export const SIDE_LABEL: Record<TradeSide, string> = {
  buy: 'Buy',
  sell: 'Sell',
  long: 'Long',
  short: 'Short',
};

export function platformFor(id: PlatformId): PlatformSpec {
  const spec = PLATFORMS.find((platform) => platform.id === id);
  if (spec === undefined) throw new Error(`Unknown platform: ${id}`);
  return spec;
}

/** `$500`, `$2.5k` — compact sector/readout formatting. */
export function formatUsd(size: number): string {
  return size >= 1000 ? `$${Number.parseFloat((size / 1000).toFixed(1))}k` : `$${size}`;
}

/** Sides the chosen trade kind can take. */
export function sidesFor(kind: TradeKind): TradeSide[] {
  return kind === 'perps' ? ['long', 'short'] : ['buy', 'sell'];
}
