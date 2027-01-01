/**
 * Execution seam for the radial trade menu — the trade-world analog of
 * `WorkspaceRepository`: UI and store only ever talk to `TradeExecutor`, so
 * venue specifics live in src/trading/adapters/ and never in the menu.
 */

import type { PlatformId, TradeTicket, WalletContext } from '../types/trading';
import { executeHyperliquid } from './adapters/hyperliquid';
import { executeJupiter } from './adapters/jupiter';
import { executeAlpaca } from './adapters/alpaca';
import { executePhoenix } from './adapters/phoenix';

export interface ExecutionResult {
  ticketId: string;
  status: 'dry-run' | 'submitted' | 'rejected';
  detail: string;
}

export interface TradeExecutor {
  /** `live` flips real-money paths on; the menu passes the store's session flag. */
  execute(ticket: TradeTicket, wallet: WalletContext, live: boolean): Promise<ExecutionResult>;
}

/** Perps open as IOC limit orders at a slippage-cushioned price — the standard Hyperliquid market idiom. */
export const MARKET_SLIPPAGE = 0.03;

/** One executor per platform; the menu resolves through `executorFor`. */
export const EXECUTORS: Record<PlatformId, TradeExecutor> = {
  hyperliquid: { execute: (ticket, wallet, live) => executeHyperliquid(ticket, wallet, live) },
  jupiter: { execute: (ticket, wallet, live) => executeJupiter(ticket, wallet, live) },
  phoenix: { execute: (ticket) => executePhoenix(ticket) },
  alpaca: { execute: (ticket) => executeAlpaca(ticket) },
};

export function executorFor(platform: PlatformId): TradeExecutor {
  return EXECUTORS[platform];
}
