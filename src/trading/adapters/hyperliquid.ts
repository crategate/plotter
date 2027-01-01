/**
 * Hyperliquid adapter — `@nktkas/hyperliquid` ExchangeClient with the user's
 * injected EVM provider (the SDK's documented browser pattern). Runs on
 * TESTNET until Kev flips the flag; orders are EIP-712 signed in-browser.
 *
 * Symbol mapping: chart `BTCUSD` → HL universe name `BTC` (plain quotes are
 * perps). Leverage is set cross-margin right before the order, so the dial
 * value is what the venue enforces.
 */

import { ExchangeClient, HttpTransport, InfoClient } from '@nktkas/hyperliquid';
import { createWalletClient, custom } from 'viem';
import { arbitrum } from 'viem/chains';
import type { TradeTicket, WalletContext } from '../../types/trading';
import { MARKET_SLIPPAGE, type ExecutionResult } from '../executor';
import { detectEvm } from '../wallet';

/** The SDK's accepted wallet (AbstractWallet) — extracted from the single-wallet config branch. */
type WalletOf<T> = T extends { wallet: infer W } ? W : never;
type ExchangeWallet = WalletOf<ConstructorParameters<typeof ExchangeClient>[0]>;

/** Chart symbol → Hyperliquid perp universe name. */
function hlAssetName(symbol: string): string {
  return symbol.replace(/USD(T)?$/i, '').toUpperCase();
}

/** viem wallet client over the injected EIP-1193 provider (Phantom/MetaMask). */
async function browserWallet(): Promise<{ wallet: ExchangeWallet }> {
  const provider = detectEvm();
  if (provider === null) throw new Error('No injected EVM provider (Phantom)');
  const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
  const account = accounts[0] as `0x${string}` | undefined;
  if (account === undefined) throw new Error('No EVM account connected');
  // Our EvmProvider matches the EIP-1193 shape structurally; nktkas accepts a
  // viem WalletClient at runtime (documented browser pattern) but its
  // AbstractWallet interface narrows signTypedData differently, hence the cast.
  const wallet = createWalletClient({ account, chain: arbitrum, transport: custom(provider as never) });
  return { wallet: wallet as unknown as ExchangeWallet };
}

export async function executeHyperliquid(ticket: TradeTicket, wallet: WalletContext, live: boolean): Promise<ExecutionResult> {
  if (wallet.evm === null) return { ticketId: ticket.id, status: 'rejected', detail: 'No EVM wallet connected' };
  if (ticket.kind !== 'perps' && ticket.kind !== 'spot') {
    return { ticketId: ticket.id, status: 'rejected', detail: 'Hyperliquid adapter trades perps and spot only' };
  }
  try {
    const testnet = !live;
    const { wallet: walletClient } = await browserWallet();
    const transport = new HttpTransport({ isTestnet: testnet });
    const info = new InfoClient({ transport });
    const exchange = new ExchangeClient({ transport, wallet: walletClient });

    // Perps index the main universe; spot pairs index 10000 + their spotMeta position.
    const mids = await info.allMids();
    let asset: number;
    let mid: number;
    let name: string;
    if (ticket.kind === 'perps') {
      name = hlAssetName(ticket.symbol);
      asset = (await info.meta()).universe.findIndex((entry) => entry.name === name);
      if (asset < 0) return { ticketId: ticket.id, status: 'rejected', detail: `No Hyperliquid market for ${name}` };
      mid = Number.parseFloat(mids[name] ?? '');
      await exchange.updateLeverage({ asset, isCross: true, leverage: ticket.leverage });
    } else {
      const spotMeta = await info.spotMeta();
      name = hlAssetName(ticket.symbol);
      const pair =
        spotMeta.universe.find((entry) => entry.name === `${name}/USDC`) ??
        spotMeta.universe.find((entry) => entry.name.startsWith(`${name}/`));
      if (pair === undefined) return { ticketId: ticket.id, status: 'rejected', detail: `No Hyperliquid spot market for ${name}` };
      asset = 10_000 + pair.index;
      mid = Number.parseFloat(mids[`@${pair.index}`] ?? '');
    }
    if (!Number.isFinite(mid) || mid <= 0) return { ticketId: ticket.id, status: 'rejected', detail: 'No Hyperliquid mid price' };

    // Market idiom: IOC limit cushioned by slippage on the execution side.
    const isBuy = ticket.side === 'long' || ticket.side === 'buy';
    const price = isBuy ? mid * (1 + MARKET_SLIPPAGE) : mid * (1 - MARKET_SLIPPAGE);
    // Notional → base size at the cushioned price; 5 significant digits fits the venue's lot rules.
    const size = (ticket.sizeUsd / price).toPrecision(5);

    const result = await exchange.order({
      orders: [{ a: asset, b: isBuy, p: price.toPrecision(5), s: size, r: false, t: { limit: { tif: 'Ioc' } } }],
      grouping: 'na',
    });
    const status = result.response.data.statuses[0];
    const detail =
      typeof status === 'string'
        ? status
        : 'error' in status
          ? status.error
          : 'filled' in status
            ? `filled ${status.filled.totalSz} @ ${status.filled.avgPx}`
            : `resting oid ${status.resting.oid}`;
    return { ticketId: ticket.id, status: 'submitted', detail: `${testnet ? 'testnet' : 'mainnet'} ${name} ${detail}` };
  } catch (error) {
    return { ticketId: ticket.id, status: 'rejected', detail: error instanceof Error ? error.message : 'Hyperliquid order failed' };
  }
}
