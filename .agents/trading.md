# Trade Execution (radial menu, Shift+T)

Flow: `src/trading/radialMenu.ts` (pure reducer, unit-tested) → `src/ui/RadialTradeMenu.tsx`
(overlay, session-only `tradeMenuOpen` in the store) → `src/trading/executor.ts`
(`TradeExecutor` seam — the trade-world `WorkspaceRepository`) → `src/trading/adapters/*`
(one module per venue). Fired tickets land in the session log `store.tradeTickets`.
Types: `src/types/trading.ts`.

Ring order: platform → contract → order type → limit price (gauge, limit only) →
size (gauge) → leverage (gauge, perps only) → direction → TP/SL (two-pass: pick TP or
SL first, dial its price, a yes/no ring asks about the other) → center FIRE.

Numeric rings are **continuous gauges** (`src/trading/gauge.ts`, pure + tested): the
pointer angle IS the value, the center shows it big. Limit/TP/SL dials are centered on
the venue mark price at 12 o'clock (fetched via `/api/trade/mark` in the dev plugin,
chart last close as fallback); clockwise = above, counterclockwise = below. Size and
leverage run one full clockwise turn from their minimum. Dials are `role="slider"` —
arrow keys step, Shift+arrow ×10, Enter commits.

Hotkey: Shift+T opens/closes; Esc walks back one ring (closes when empty; back clears
the flow-dependent last pick via `lastFilledPick`); Alt+Shift+T still cycles themes.
The menu's capture-phase key listener swallows all other keys while open.

## Lighting system (steady-state only — Kev's standing rule: NO flashing, NO pulsing,
NO animation loops, even for extreme states)

- `riskMood(picks)` (pure, tested) → `{ tone, intensity, extreme }`: direction paints
  bull/bear, leverage/size paint intensity 0..1, extreme = ≥25x or ≥$10k.
- The plate aura is a radial glow tinted by tone via the registered numeric `--_glow`
  property (same mechanism as keycap `--_lens`) — brightness glides, never loops.
  Extreme only scales the same gradient up (transform), plus a static amber LIVE chip
  when `store.liveTrading` is on.
- Each ring has a lens color (`data-lens` → `--ring-color`): warn for decision rings,
  bull/bear for direction rings, theme accent otherwise. Everything transitions on the
  `--m-*` `linear()` tokens; ticket-panel rows fade in via `@starting-style`.

## Ticket panel

The side panel beside the dial builds the trade up row by row (venue, contract, order,
limit, size, leverage, side, TP, SL) with bull/bear-tinted values, plus the chart
symbol header, a status line, and the last execution result. Fixed width, always
mounted while open — rows appearing never shift the plate.

## Venues (status: wired / blocked)

| Platform | Adapter | Money path |
| :--- | :--- | :--- |
| Hyperliquid | `adapters/hyperliquid.ts` — `@nktkas/hyperliquid` + viem over the injected EVM provider. Sets cross leverage, market = IOC limit at ±3% slippage. | **Testnet** unless `store.liveTrading`; flips to mainnet with the flag. |
| Jupiter | `adapters/jupiter.ts` — Swap API v2 (`/order` → Phantom signs → `/execute`) for spot; perps REST (`/positions/increase` → sign → public RPC). | **Dry-run** until `store.liveTrading` (mainnet = real USDC). |
| Alpaca | `adapters/alpaca.ts` → dev/preview plugin `dev/tradeApi.ts` (`/api/trade/order`) → paper API with server-side keys. Notional-sized, bracket class when TP/SL ride along. | **Paper** always; `ALPACA_TRADING_MODE=live` env is the only route to live. |
| Phoenix Trade | `adapters/phoenix.ts` — fails loudly. Needs trader registration + Rise SDK decision. | Blocked. |

Wallet: Phantom injects both chains (`src/trading/wallet.ts`). FIRE gates on a wallet
for crypto venues — the center readout becomes CONNECT, click links the chain the
venue needs, addresses land in session-only `store.wallets`.

`store.liveTrading` (session) is the real-money gate; no UI toggle yet — flip it via
the devtools console or a dev-panel slider next session.

Fidelity: dropped per Kev — no retail API exists (confirmed 2026-06/07); read-only
aggregators only. TradFi is covered by Alpaca (in-stack); Schwab/IBKR/Tradier are the
alternatives if a real brokerage ever replaces it.

Deps added: `@nktkas/hyperliquid`, `viem`, `@solana/web3.js` (Jupiter tx sign). The
production bundle carries them un-split today — a `manualChunks`/dynamic-import pass
is owed if startup regresses.

Note: the "phoenix" skills online (skills.sh arize-ai) are Arize ML tracing — unrelated
to Phoenix Trade; do not install.
