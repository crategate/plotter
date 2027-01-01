# Trade Execution (radial menu, Shift+T)

Flow: `src/trading/radialMenu.ts` (pure reducer, unit-tested) → `src/ui/RadialTradeMenu.tsx`
(overlay, session-only `tradeMenuOpen` in the store) → `src/trading/executor.ts`
(`TradeExecutor` seam) → `src/trading/adapters/*` (one module per venue). Fired tickets
land in the session log `store.tradeTickets`. Types: `src/types/trading.ts`.

Ring order: platform → contract → order type (skipped for DCA) → limit price (limit
only) → size → leverage (perps only) → direction → TP/SL → center FIRE.

## Gauges (`src/trading/gauge.ts`, pure + tested)

Speedometer geometry, v2 per Kev's feedback: the **bottom sixth of the ring is a dead
wedge** (60°, styled hatch). Centered dials (limit price, TP, SL) anchor the venue mark
price at 12 o'clock and sweep ±150°; linear dials (size, leverage) run a 300° turn from
lower-left (min) clockwise through top to lower-right (max).

- **Nonlinear price mapping**: dial distance → percent via a power curve
  (`NONLINEAR_GAMMA` 1.43, `maxPct` 10%/25%) — ±30° ≈ ±1%, granular at the money
  price, coarse at the ends.
- **Tone ladder** (`dialColor`): white at the anchor → fades to `--signal-blue` over
  0..1% → blue fades to green/red over 1%..5% (side decides) → solid past 5%. Drives
  the readout numerals, the needle line, and the arc fill.
- **Fill + needle**: conic arc fill via registered numeric `--_fill` (glides, never
  snaps — M6); one full-length needle line replaces the old dot + anchor notch.
- Size dial tops out at the venue account value (`/api/trade/balance` dev route:
  Alpaca equity, HL clearinghouseState; falls back to $25k when unknown).

## TP/SL knockout flow

The chooser ring (TP top-right / No bottom / SL top-left) loses each option once set:
set SL → ring comes back with just [Take Profit, No] → pick TP → dial → armed. Back
walks this chain via `lastFilledPick` (flow-dependent fill order).

## Virtual cursor (pointer lock)

On Shift+T the overlay calls `requestPointerLock()` synchronously in the keydown (user
gesture). The OS cursor hides; a virtual reticle is driven by `movementX/Y`, hit-tests
by radius+angle math (no DOM hit tests), and **recenters on every ring advance**
(WAAPI glide on `--m-calm`) — repeated flicks in one direction walk down a ring, true
CS2 feel. Locked controls: LMB pick/fire, RMB back, Esc exits lock (browser-reserved;
menu stays open in fallback mode, second Esc closes). Without lock support the menu
runs in absolute-pointer mode unchanged. `glideOverlayTo` lives in `src/ui/bankMotion.ts`.

## Ticket panel

Fixed-width side bay building the trade live (venue, contract, order, limit, size,
leverage, side, TP, SL) with bull/bear-tinted values, symbol header, status line, and
last execution result. Rows fade in; the plate never shifts.

## Lighting (steady-state only — NO flashing/pulsing/loops, ever)

`riskMood(picks)` → tone + intensity + extreme. Plate aura tinted by tone via
registered `--_glow`; extreme only scales it. Ring lens (`data-lens` → `--ring-color`):
warn for decision rings, bull/bear for direction. Backdrop veil: transparent stage +
pointer-following radial glow colored by the dial ladder / mood (`--mx/--my` set
imperatively). Everything transitions on `--m-*` `linear()` tokens; panel rows fade in
via `@starting-style`. Material recipes mirror `.pl-tf-btn` (tracking bloom, text
shadow halos, inset accent underline, --m-snap enter / --m-poise settle).

## Venues (status: wired / blocked)

| Platform | Kinds | Adapter money path |
| :--- | :--- | :--- |
| Hyperliquid | perps, spot | `@nktkas/hyperliquid` + viem over injected EVM provider; perps set cross leverage + IOC limit ±3%; spot = 10000+pair index. **Testnet** unless `store.liveTrading`. |
| Jupiter | spot, perps, dca | Swap v2 (`/order`→sign→`/execute`), perps REST, DCA Recurring v1 (`/recurring/v1/createOrder`→sign→`/execute`; defaults 10× daily — dial rings for orders/interval later). **Dry-run** until `store.liveTrading`. |
| Alpaca | spot, options, crypto | Paper API via `/api/trade/order` (server-side keys, bracket class with TP/SL). options/crypto kinds listed but rejected until their flows exist. **Paper** always; `ALPACA_TRADING_MODE=live` env for live. |
| Phoenix | perps | Fails loudly — needs trader registration + Rise SDK decision. |

Wallets: Phantom injects both chains (`src/trading/wallet.ts`). The menu no longer
gates FIRE on a connect step — adapters self-connect (`provider.connect()` /
`eth_requestAccounts`) inside execution; failures land in the ticket panel status.

Deps: `@nktkas/hyperliquid`, `viem`, `@solana/web3.js` (un-split in the bundle —
manualChunks pass owed if startup regresses). `store.liveTrading` (session) is the
real-money gate; flip via console until it gets a dev-panel control.

Fidelity: dropped per Kev — no retail API exists (confirmed 2026-06/07). TradFi =
Alpaca; Schwab/IBKR/Tradier are the swap-in alternatives.

Note: the "phoenix" skills online (skills.sh arize-ai) are Arize ML tracing — unrelated
to Phoenix Trade; do not install.
