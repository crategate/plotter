/**
 * Execution seam for the radial trade menu — the trade-world analog of
 * `WorkspaceRepository`: UI and store only ever talk to this interface, so
 * wiring real brokers later (Fidelity OAuth, Jupiter API, Hyperliquid SDK,
 * Tauri IPC) touches only adapters, never the menu.
 */

import type { TradeTicket } from '../types/trading';

export interface ExecutionResult {
  ticketId: string;
  status: 'dry-run' | 'submitted' | 'rejected';
  detail: string;
}

export interface TradeExecutor {
  execute(ticket: TradeTicket): Promise<ExecutionResult>;
}

/**
 * Today's adapter: an explicit dry run. Tickets are recorded in the store's
 * session log either way, so the paper trail exists before any real venue is
 * connected.
 */
export const dryRunExecutor: TradeExecutor = {
  async execute(ticket) {
    return { ticketId: ticket.id, status: 'dry-run', detail: `${ticket.platform} adapter not wired yet` };
  },
};
