/**
 * Trade execution domain types (pure). The radial buy menu builds a
 * `TradeTicket` one ring at a time; `src/trading/executor.ts` consumes it.
 * Nothing here touches DOM, storage, or the network.
 */

export type PlatformId = 'fidelity' | 'jupiter' | 'phoenix' | 'hyperliquid';

/** What the chosen platform can execute. */
export type TradeKind = 'spot' | 'perps' | 'options';

/** Direction. Spot/options trade buy/sell; perps trade long/short. */
export type TradeSide = 'buy' | 'sell' | 'long' | 'short';

/** One completed buy-menu flow, ready to hand to a `TradeExecutor`. */
export interface TradeTicket {
  id: string;
  platform: PlatformId;
  kind: TradeKind;
  /** Notional size in USD. */
  sizeUsd: number;
  /** 1 for spot/options; the leverage ring only appears for perps. */
  leverage: number;
  side: TradeSide;
  /** Chart symbol the menu was opened on. */
  symbol: string;
  createdAt: number;
}

/** The user's picks across the rings; every ring fills exactly one field. */
export interface TradePicks {
  platform?: PlatformId;
  kind?: TradeKind;
  sizeUsd?: number;
  leverage?: number;
  side?: TradeSide;
}
