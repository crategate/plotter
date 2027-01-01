/**
 * Alpaca adapter — the TradFi venue. Orders go through the dev/preview server
 * proxy (`/api/trade/order`), which holds the API keys server-side and targets
 * PAPER trading by default (see dev/tradeApi.ts). Stocks and options later.
 */

import type { TradeTicket } from '../../types/trading';
import type { ExecutionResult } from '../executor';

export async function executeAlpaca(ticket: TradeTicket): Promise<ExecutionResult> {
  if (ticket.kind === 'options' || ticket.kind === 'crypto') {
    return { ticketId: ticket.id, status: 'rejected', detail: `Alpaca ${ticket.kind} flow not wired yet — see .agents/trading.md` };
  }
  if (ticket.kind !== 'spot') {
    return { ticketId: ticket.id, status: 'rejected', detail: 'Alpaca adapter trades stocks only for now' };
  }
  try {
    const response = await fetch('/api/trade/order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: ticket.symbol,
        side: ticket.side,
        type: ticket.orderType,
        notional: ticket.sizeUsd,
        limitPrice: ticket.limitPrice,
      }),
    });
    const payload = (await response.json()) as { id?: string; error?: string };
    return response.ok
      ? { ticketId: ticket.id, status: 'submitted', detail: `Alpaca paper order ${payload.id ?? 'accepted'}` }
      : { ticketId: ticket.id, status: 'rejected', detail: payload.error ?? `Alpaca rejected (${response.status})` };
  } catch (error) {
    return { ticketId: ticket.id, status: 'rejected', detail: error instanceof Error ? error.message : 'Alpaca order failed' };
  }
}
