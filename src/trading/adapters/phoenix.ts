/**
 * Phoenix Trade adapter — the venue is real (REST + Rise SDK, wallet-session
 * auth, trader registration) but the SDK dependency and onboarding flow are a
 * separate work order. Until then it fails loudly instead of pretending.
 */

import type { TradeTicket } from '../../types/trading';
import type { ExecutionResult } from '../executor';

export async function executePhoenix(ticket: TradeTicket): Promise<ExecutionResult> {
  return {
    ticketId: ticket.id,
    status: 'rejected',
    detail: 'Phoenix needs trader registration + the Rise SDK — see .agents/trading.md',
  };
}
