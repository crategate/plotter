# Plotter — Agent Context Index

Web-first financial charting & drawing app (Vite + React 19 + TypeScript + Tailwind v4 + Zustand v5 + TradingView `lightweight-charts` v5). Hotkey-first, built for one trading group's workflow. Tauri and multi-user ready by design, neither built yet.

## Commands
- `pnpm dev` — local dev server (fixed port 5201; the sway hotkey + launcher deep-link it)
- `pnpm typecheck` — TypeScript strict check
- `pnpm test` — Vitest suite (Node only, no browser needed)
- `pnpm build` — typecheck + production bundle

## Non-Negotiable Invariants
1. **60fps Canvas / React Split**: Zustand owns durable state. Pointer positions, drag and placement previews stay imperative in `src/chart/interactionController.ts` and `DrawingsPrimitive`, and commit to the store once per finished gesture. Never re-render React on `pointermove`.
2. **Coordinate Anchor Rule**: Drawings persist in chart coordinates (`{ time, price }`), never screen pixels.
3. **Storage Boundary**: UI and store talk only to `WorkspaceRepository` (`src/storage/`). No direct `localStorage`, IndexedDB, or `fetch` from components. Every drawing carries `ownerId`, `workspaceId`, and `schemaVersion` for the later multi-user database.
4. **Projection Through One Door**: Rendering and hit-testing both use `Projector` (`src/chart/render/projector.ts`) so they cannot disagree.
5. **Verify Library APIs**: Before using a `lightweight-charts` member not already used here, grep `node_modules/lightweight-charts/dist/typings.d.ts`. Do not trust recall of this API.
6. **Interaction Changes Ship With a Test**: Behaviour under `src/chart/` is tested in Node against the fakes in `src/test/chartFakes.ts`. `pnpm test` stays green.
7. **License Attribution**: `lightweight-charts` is Apache-2.0 and requires TradingView attribution. The in-chart attribution logo is disabled; the required notice is the small link at the bottom of the Watchlist. Never remove it without putting attribution somewhere else in the UI.
8. **Nothing Snaps / Never Blinks**: every visible value change fades — colors, sizes, opacities, positions animate to their new value, however quickly the timing demands. A change that clicks from one value to another is a bug. NEVER flash, blink, stutter, double-pulse, or repeat a feedback animation unless Kev explicitly asks (`DESIGN.md` [M8]). Honor `prefers-reduced-motion`.
9. **Design Contract (Tactile 80s)**: all DOM UI obeys `DESIGN.md` and `src/styles/tokens.css` — tactile 80s keycaps (`.pl-key` sink+bevel, backlit `--_lens` legends), interlocked `.pl-key-bank` + `interlock.ts` linkage, `.pl-fader` sliders, `.pl-console` gradients, not flat iPad tiles. Themes theme chrome via `--pl-*` (never hardcoded dark neutrals). Tailwind default palette/radius/shadow/easing utilities are banned (`designContract.test.ts` guards). Motion uses `linear()` tokens, `@starting-style` + `allow-discrete` (keep-mounted `data-open`) or FLIP (`playFlip` in `useLayoutEffect`). Never first-guess motion: read 2+ refs and verify pre-paint/no-flash per `DESIGN.md` §0; translate Kev's abstract feel via `DESIGN.md` §8.3.

## Progressive Disclosure — Read ONLY What Matches Your Task
| Task Area | File to Read |
| :--- | :--- |
| Repo content map (every file), commands, data flows, desktop integration | `README.md` |
| Module boundaries, data flow rules, testing map, Tauri/multi-user path | `.agents/architecture.md` |
| Chart primitive lifecycle, projection, hit priority, drag math | `.agents/chart-engine.md` |
| Zustand store, persistence, local -> hosted migration | `.agents/state-and-storage.md` |
| Drawing types, harmonic validator, hotkeys, what is built | `.agents/drawings-and-hotkeys.md` |
| Design contract: tokens, themes on UI, Tailwind bans, fluid type, motion/FLIP lanes, skill routing | `DESIGN.md` (+ `src/styles/tokens.css`) |
| Developer tuning panel (floating sliders/pickers; ONLY when Kev asks) | `.agents/dev-panel.md` |

Keep this root file under 65 lines. Put deep details in `.agents/`, never here.
