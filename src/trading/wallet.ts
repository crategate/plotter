/**
 * Wallet detection + connection for the crypto venues. Phantom injects BOTH
 * providers, so one connect flow covers Solana (Jupiter, Phoenix) and EVM
 * (Hyperliquid). Browser-only; every accessor is null-safe for Node tests.
 */

export interface SolanaProvider {
  connect(): Promise<{ publicKey: { toString(): string } }>;
  signTransaction(transaction: unknown): Promise<unknown>;
}

export interface EvmProvider {
  request(args: { method: string }): Promise<unknown>;
}

interface PhantomWindow {
  phantom?: { solana?: SolanaProvider };
  solana?: SolanaProvider & { isPhantom?: boolean };
  ethereum?: EvmProvider;
}

function phantomWindow(): PhantomWindow | null {
  return typeof window === 'undefined' ? null : (window as unknown as PhantomWindow);
}

export function detectSolana(): SolanaProvider | null {
  return phantomWindow()?.phantom?.solana ?? null;
}

export function detectEvm(): EvmProvider | null {
  return phantomWindow()?.ethereum ?? null;
}

/** Phantom availability for the whole menu (both chains). */
export function walletAvailable(): boolean {
  return detectSolana() !== null || detectEvm() !== null;
}

/** Connects the Phantom Solana provider and returns the base58 address. */
export async function connectSolana(): Promise<string | null> {
  const provider = detectSolana();
  if (provider === null) return null;
  try {
    const response = await provider.connect();
    return response.publicKey.toString();
  } catch {
    return null;
  }
}

/** Connects the injected EVM provider (Phantom/MetaMask) and returns the 0x address. */
export async function connectEvm(): Promise<string | null> {
  const provider = detectEvm();
  if (provider === null) return null;
  try {
    const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
    return accounts[0] ?? null;
  } catch {
    return null;
  }
}
