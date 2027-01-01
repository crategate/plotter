/**
 * Jupiter adapter — Swap API v2 for spot (quote → Phantom signs → /execute)
 * and the perps REST API (BTC/ETH/SOL) for leveraged positions. Both paths
 * return serialized transactions the wallet signs; nothing custodial here.
 */

import { VersionedTransaction, Connection, clusterApiUrl, type SendOptions } from '@solana/web3.js';
import type { TradeTicket, WalletContext } from '../../types/trading';
import type { ExecutionResult } from '../executor';
import { detectSolana } from '../wallet';
import { formatUsd } from '../platforms';

const SWAP_API = 'https://api.jup.ag/swap/v2';
const PERPS_API = 'https://perps-api.jup.ag/v1';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
/** Chart symbol root → Jupiter mint (SOL is native SOL). */
const MINTS: Record<string, string> = {
  SOL: 'So11111111111111111111111111111111111111112',
  ETH: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
  BTC: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh',
};

function mintFor(symbol: string): string | null {
  return MINTS[symbol.replace(/USD(T)?$/i, '').toUpperCase()] ?? null;
}

async function signWithPhantom(serializedBase64: string): Promise<string> {
  const provider = detectSolana();
  if (provider === null) throw new Error('No Solana wallet (Phantom) connected');
  const transaction = VersionedTransaction.deserialize(Buffer.from(serializedBase64, 'base64'));
  const signed = (await provider.signTransaction(transaction)) as { serialize(): Uint8Array };
  return Buffer.from(signed.serialize()).toString('base64');
}

async function ensureSolanaAddress(wallet: WalletContext): Promise<string | null> {
  if (wallet.solana !== null) return wallet.solana;
  // Phantom connect happens here so the quote can be addressed to the user.
  const provider = detectSolana();
  if (provider === null) return null;
  const response = await provider.connect();
  return response.publicKey.toString();
}

async function executeSpot(ticket: TradeTicket, wallet: WalletContext): Promise<ExecutionResult> {
  const address = await ensureSolanaAddress(wallet);
  if (address === null) return { ticketId: ticket.id, status: 'rejected', detail: 'No Solana wallet connected' };
  const mint = mintFor(ticket.symbol);
  if (mint === null) return { ticketId: ticket.id, status: 'rejected', detail: `No Jupiter market for ${ticket.symbol}` };
  const isBuy = ticket.side === 'buy';
  const query = new URLSearchParams({
    inputMint: isBuy ? USDC_MINT : mint,
    outputMint: isBuy ? mint : USDC_MINT,
    amount: String(Math.round(ticket.sizeUsd * 1e6)), // USDC has 6 decimals
    slippageBps: '50',
    taker: address,
  });
  const orderResponse = await fetch(`${SWAP_API}/order?${query}`);
  if (!orderResponse.ok) {
    return { ticketId: ticket.id, status: 'rejected', detail: `Jupiter quote failed (${orderResponse.status})` };
  }
  const order = (await orderResponse.json()) as { swapTransaction?: string; transaction?: string };
  const serialized = order.swapTransaction ?? order.transaction;
  if (serialized === undefined) return { ticketId: ticket.id, status: 'rejected', detail: 'Jupiter returned no transaction' };

  const signedTransaction = await signWithPhantom(serialized);
  const executeResponse = await fetch(`${SWAP_API}/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signedTransaction }),
  });
  const execute = (await executeResponse.json()) as { signature?: string; error?: string };
  return executeResponse.ok
    ? { ticketId: ticket.id, status: 'submitted', detail: `Jupiter spot ${execute.signature ?? 'sent'}` }
    : { ticketId: ticket.id, status: 'rejected', detail: execute.error ?? 'Jupiter execute failed' };
}

/** DCA v1 defaults: 10 rounds, one per day. Dial rings for these come later. */
const DCA_ORDERS = 10;
const DCA_INTERVAL_SEC = 86_400;

async function executeDca(ticket: TradeTicket, wallet: WalletContext): Promise<ExecutionResult> {
  const address = await ensureSolanaAddress(wallet);
  if (address === null) return { ticketId: ticket.id, status: 'rejected', detail: 'No Solana wallet connected' };
  const mint = mintFor(ticket.symbol);
  if (mint === null) return { ticketId: ticket.id, status: 'rejected', detail: `No Jupiter market for ${ticket.symbol}` };
  const isBuy = ticket.side === 'buy';
  const createResponse = await fetch(`${SWAP_API.replace('/swap/v2', '')}/recurring/v1/createOrder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user: address,
      inputMint: isBuy ? USDC_MINT : mint,
      outputMint: isBuy ? mint : USDC_MINT,
      params: {
        time: {
          inAmount: Math.round(ticket.sizeUsd * 1e6),
          numberOfOrders: DCA_ORDERS,
          interval: DCA_INTERVAL_SEC,
          minPrice: null,
          maxPrice: null,
          startAt: null,
        },
      },
    }),
  });
  if (!createResponse.ok) {
    return { ticketId: ticket.id, status: 'rejected', detail: `Jupiter DCA create failed (${createResponse.status})` };
  }
  const created = (await createResponse.json()) as { requestId?: string; transaction?: string };
  if (created.requestId === undefined || created.transaction === undefined) {
    return { ticketId: ticket.id, status: 'rejected', detail: 'Jupiter DCA returned no order transaction' };
  }
  const signedTransaction = await signWithPhantom(created.transaction);
  const executeResponse = await fetch(`${SWAP_API.replace('/swap/v2', '')}/recurring/v1/execute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId: created.requestId, signedTransaction }),
  });
  const execute = (await executeResponse.json()) as { status?: string; error?: string };
  return execute.status === 'Success'
    ? { ticketId: ticket.id, status: 'submitted', detail: `Jupiter DCA ${formatUsd(ticket.sizeUsd)} over ${DCA_ORDERS} days` }
    : { ticketId: ticket.id, status: 'rejected', detail: execute.error ?? 'Jupiter DCA execute failed' };
}

async function executePerps(ticket: TradeTicket, wallet: WalletContext): Promise<ExecutionResult> {
  if (wallet.solana === null) return { ticketId: ticket.id, status: 'rejected', detail: 'No Solana wallet connected' };
  const asset = ticket.symbol.replace(/USD(T)?$/i, '').toUpperCase();
  if (!(asset in MINTS)) return { ticketId: ticket.id, status: 'rejected', detail: `Jupiter perps trade BTC/ETH/SOL only (got ${asset})` };
  // Perps are opened with USDC collateral; sizeUsd is the notional, leverage the dial value.
  const response = await fetch(`${PERPS_API}/positions/increase`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      asset,
      side: ticket.side,
      inputToken: 'USDC',
      inputTokenAmount: String(Math.round((ticket.sizeUsd / ticket.leverage) * 1e6)),
      leverage: String(ticket.leverage),
      maxSlippageBps: 300,
      walletAddress: wallet.solana,
    }),
  });
  if (!response.ok) return { ticketId: ticket.id, status: 'rejected', detail: `Jupiter perps failed (${response.status})` };
  const payload = (await response.json()) as { serializedTxBase64?: string; transaction?: string };
  const serialized = payload.serializedTxBase64 ?? payload.transaction;
  if (serialized === undefined) return { ticketId: ticket.id, status: 'rejected', detail: 'Jupiter perps returned no transaction' };

  const signedTransaction = await signWithPhantom(serialized);
  // Landing is self-managed for the perps API; the public RPC is fine at trade cadence.
  const connection = new Connection(clusterApiUrl('mainnet-beta'));
  const signature = await connection.sendRawTransaction(Buffer.from(signedTransaction, 'base64'), {} as SendOptions);
  return { ticketId: ticket.id, status: 'submitted', detail: `Jupiter perps ${asset} ${signature.slice(0, 12)}…` };
}

export async function executeJupiter(ticket: TradeTicket, wallet: WalletContext, live: boolean): Promise<ExecutionResult> {
  // Jupiter settles on mainnet with real USDC — the session live flag gates it.
  if (!live) {
    return { ticketId: ticket.id, status: 'dry-run', detail: 'Jupiter live trading is off — ticket logged only' };
  }
  try {
    if (ticket.kind === 'perps') return await executePerps(ticket, wallet);
    if (ticket.kind === 'dca') return await executeDca(ticket, wallet);
    return await executeSpot(ticket, wallet);
  } catch (error) {
    return { ticketId: ticket.id, status: 'rejected', detail: error instanceof Error ? error.message : 'Jupiter order failed' };
  }
}
