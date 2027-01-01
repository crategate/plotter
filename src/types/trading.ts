/**
 * Trade execution domain types (pure). The radial buy menu builds a
 * `TradeTicket` one ring at a time; `src/trading/executor.ts` consumes it.
 * Nothing here touches DOM, storage, or the network.
 */

export type PlatformId = 'hyperliquid' | 'jupiter' | 'phoenix' | 'alpaca';

/** What the chosen platform can execute. */
export type TradeKind = 'spot' | 'perps' | 'options' | 'dca' | 'crypto';

/** How the venue fills the order. */
export type OrderType = 'market' | 'limit';

/** Direction. Spot/options trade buy/sell; perps trade long/short. */
export type TradeSide = 'buy' | 'sell' | 'long' | 'short';

/** One completed buy-menu flow, ready to hand to a `TradeExecutor`. */
export interface TradeTicket {
  id: string;
  platform: PlatformId;
  kind: TradeKind;
  orderType: OrderType;
  /** Required when `orderType` is `limit`; the dial value. */
  limitPrice?: number;
  /** Notional size in USD. */
  sizeUsd: number;
  /** 1 for spot/options; the leverage ring only appears for perps. */
  leverage: number;
  side: TradeSide;
  /** Take-profit trigger price, when the user set one. */
  takeProfit?: number;
  /** Stop-loss trigger price, when the user set one. */
  stopLoss?: number;
  /** Chart symbol the menu was opened on. */
  symbol: string;
  createdAt: number;
}

/**
 * The user's picks across the rings; every ring fills exactly one field.
 * TP/SL is a two-pass flow: pick which to set first ('tp' | 'sl' | 'none'),
 * dial its price, then a yes/no ring asks about the other one.
 */
export interface TradePicks {
  platform?: PlatformId;
  kind?: TradeKind;
  orderType?: OrderType;
  limitPrice?: number;
  sizeUsd?: number;
  leverage?: number;
  side?: TradeSide;
  tpslFirst?: 'tp' | 'sl' | 'none';
  tpPrice?: number;
  slPrice?: number;
  /** Second pass through the TP/SL chooser: the remaining bracket or 'none'. */
  tpslSecond?: 'tp' | 'sl' | 'none';
}

/** Wallet addresses the executors sign with, connected via Phantom's injected providers. */
export interface WalletContext {
  solana: string | null;
  evm: string | null;
}
