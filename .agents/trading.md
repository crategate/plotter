# Trade Execution (radial menu, Shift+T)

Flow: `src/trading/radialMenu.ts` (pure reducer, unit-tested) → `src/ui/RadialTradeMenu.tsx`
(overlay, session-only `tradeMenuOpen` in the store) → `src/trading/executor.ts`
(`TradeExecutor` seam — the trade-world `WorkspaceRepository`). Fired tickets land in
the session log `store.tradeTickets`. Types: `src/types/trading.ts`.

Ring order: platform → contract → size → leverage (perps only) → direction → center FIRE.
Hotkey: Shift+T opens/closes; Esc walks back one ring (closes when empty); Alt+Shift+T
still cycles themes. The menu's capture-phase key listener swallows all other keys
while open so chart hotkeys never fire underneath.

## Venue API status (researched 2026-12-31)

| Platform | API | Wire path | Blocker |
| :--- | :--- | :--- | :--- |
| Hyperliquid | ✅ Mature. `@nktkas/hyperliquid` TS SDK; `ExchangeClient` takes any viem/ethers-compatible wallet incl. injected `window.ethereum` (browser pattern is documented first-class). EIP-712 signing. **Real testnet** (`HttpTransport({ isTestnet: true })`). | Browser-direct. Deps: `@nktkas/hyperliquid` + `viem`. Gotcha: chainId mismatch on browser signing — use the approveAgent (agent wallet) pattern or `signatureChainId`. | New deps (P4 needs approval); EVM wallet; funds live on HL (Arbitrum USDC). |
| Jupiter | ✅ Spot: `api.jup.ag/swap/v2` — GET `/order` (quote+tx, free keyless 0.5 RPS; `x-api-key` for more), wallet signs, POST `/execute`. Perps: `perps-api.jup.ag` REST (BTC/ETH/SOL) — POST `/positions/increase` returns `serializedTxBase64` to sign; docs mark the perps API "work in progress". | Browser-direct + Solana wallet (`window.phantom.solana`) `signTransaction`. | Wallet layer; perps API WIP; prod needs an API key. Bookshelf skill `integrating-jupiter` covers endpoint selection. |
| Phoenix Trade | ✅ Real. REST `perp-api.phoenix.trade` + WS + **Rise SDK (TypeScript/Rust)** with transaction builders; wallet-session auth via `/v1/auth/*`. Market/limit/IOC/post-only/reduce-only/TP-SL, cross+isolated. | Rise TS SDK builds + wallet signs (non-custodial Solana settlement). | Trader registration; new SDK dep; wallet layer. |
| Fidelity | ❌ **No public retail API** (Fidelity reps confirmed again May + July 2026). ToS explicitly bans third-party automation. Read-only via SnapTrade/Plaid only. Unofficial Playwright-automation and reverse-engineered Trader+ SDKs exist — fragile + ToS/account risk. | Honest options: keep paper/dry-run; a "stage order" mode (fill the ticket, human clicks Place); or route real equity execution to a broker WITH an API (Schwab, IBKR, Tradier, **Alpaca — already in Plotter for market data**). | Fidelity fundamentally won't sanction it. |

## Wiring order (recommended)

1. **Wallet layer first** — the one missing primitive. Phantom injects BOTH
   `window.phantom.solana` and `window.ethereum`, so one connect flow covers all three
   wireable venues. Wallet adapter interface lives next to `executor.ts`.
2. **Hyperliquid first**: full fire path provable end-to-end on testnet with zero real
   money at risk; map chart symbol BTCUSD → asset via `InfoClient.meta()`.
3. **Jupiter spot swaps** second (simplest real venue), Jupiter perps when its API
   stabilizes; **Phoenix** behind its Rise SDK.
4. **Fidelity stays dry-run/stage-order** until Kev picks the compromise he wants.

Note: the "phoenix" skills online (skills.sh arize-ai) are Arize ML tracing — unrelated
to Phoenix Trade; do not install.
