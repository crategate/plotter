# Architecture & Module Boundaries

## Directory Layout
- `src/types/` — Pure domain types (`market.ts`, `drawing.ts`, `indicator.ts`). Type-only imports.
- `src/indicators/` — Pure, input-aligned SMA/EMA, Bollinger, RSI, MACD, DMI/ADX, and relative-strength calculations. Null warm-up values; no DOM or vendor code.
- `src/drawings/` — Pure drawing math, starting with `harmonics.ts` (pattern ratios, candidates, D-zone projection). No DOM or canvas.
- `src/chart/` — Everything that touches the chart library.
  - `ChartCanvas.tsx` — thin React owner of the chart instance for the current symbol + timeframe.
  - `interactionController.ts` — imperative pointer handling (place, select, drag). `anchors.ts` holds its pure drag math.
  - `primitives/DrawingsPrimitive.ts` — the one `ISeriesPrimitive` that renders every drawing and answers hit tests.
  - `render/` — `projector.ts` (chart coords to pixels), `geometry.ts`, `hitTest.ts`, `drawDrawing.ts` (canvas drawing).
  - `indicators/IndicatorManager.ts` — owns overlay series and lower panes; rebuilds series only on bars/settings changes, retints in place on `setTheme`, never touches pointer moves.
- `src/store/` — Zustand durable state (`workspaceStore.ts`). No storage or network I/O.
- `src/theme/` — `palettes.ts`: the 17-palette registry (pure data + CSS var applier + per-day rotation + canvas drawing colors). No DOM except `applyThemeVars(target)`.
- `src/storage/` — the `WorkspaceRepository` seam, `LocalStorageWorkspaceRepository`, `HttpWorkspaceRepository`, `createWorkspaceRepository()` (file-backed in dev via `dev/workspaceApi.ts`, localStorage in static builds), and `persistWorkspace.ts` (hydrate + debounced save + unload flush).
- `src/data/` — `MarketDatafeed`, `instruments.ts`, `CompositeDatafeed` (Alpaca stocks/ETFs + Backpack crypto + FRED daily Treasury yields), provider adapters, `mockDatafeed.ts`, and `index.ts`.
- `dev/` — `workspaceApi.ts` for file-backed workspaces and `marketDataApi.ts` for server-side Alpaca credentials in dev and preview. Both dev and preview proxy `/api/backpack` and `/api/fred`; a hosted deployment must provide equivalent server routes.
- `src/hotkeys/` — data-driven `keymap.ts` (pure) and the one window listener in `useHotkeys.ts`.
- `src/ui/` — thin React chrome (`Toolbar.tsx`, `Watchlist.tsx`, `SelectionBar.tsx`, `IndicatorMenu.tsx`, `ThemeMenu.tsx`, `ThemeGallery.tsx`). Reads store slices, dispatches actions.
- `dev/` workspace files live at `~/.local/share/plotter/workspaces/` on Linux, `~/Library/Application Support/plotter/workspaces/` on macOS, or `PLOTTER_DATA_DIR`.
- `src/test/` — Node-only fakes for the chart and canvas (`chartFakes.ts`). Never imported by app code.

## Data & Interaction Flow
1. `datafeed.getBars()` pushes candles straight into the series. Raw candles never enter the store.
2. `ChartCanvas` subscribes to the store (plain `subscribe`, not React) and mirrors drawings and selection into the primitive. It passes bars and indicator configs to `IndicatorManager` (`relative_strength` is shelved and never rendered, and `ChartCanvas` does not fetch benchmark bars).
3. Pointer events go to the controller. It updates drag and placement previews on the primitive imperatively and commits to the store exactly once per finished gesture.
4. Drawing and indicator-setting changes trigger a debounced save through the repository and broadcast shared slices to sibling windows over `BroadcastChannel` (see `.agents/state-and-storage.md`).

See root `README.md` for the full file-by-file content map, desktop file paths, and system flows.

## Testing Map
| Code under change | Test that should change too |
| :--- | :--- |
| Drag, placement, snapping, cursor | `src/chart/interactionController.test.ts` |
| Hit priority, primitive lifecycle, renderers | `src/chart/primitives/DrawingsPrimitive.test.ts` |
| Per-drawing hit zones, projection, geometry | `src/chart/render/*.test.ts` |
| Pattern ratios and zones | `src/drawings/harmonics.test.ts` |
| Indicator formulas and warm-up | `src/indicators/*.test.ts` |
| Indicator series and pane cleanup | `src/chart/indicators/IndicatorManager.test.ts` |
| Provider parsing/routing | `src/data/*Datafeed.test.ts`, `dev/marketDataApi.test.ts` |
| Persistence debounce and hydration | `src/storage/persistWorkspace.test.ts` |
| Hotkey chords | `src/hotkeys/keymap.test.ts` |

Controller and primitive tests run in Node against the fakes in `src/test/chartFakes.ts`. Add a case there for any new pointer behaviour. A browser check is still worth doing for pointer work: on 2026-12-01 it caught two real bugs the unit tests of the time missed.

## Web-First, Tauri-Ready, Multi-User-Ready Rules
- No browser-only globals in `src/types/`, `src/drawings/`, or `src/chart/render/geometry.ts`, so they stay fast to test in Node.
- All external data goes through `MarketDatafeed` and all persistence through `WorkspaceRepository`. Moving to Tauri IPC or a hosted API touches only those adapters.
- Keep files small and cohesive, so an edit reads one to three files.

## Themes
- `src/theme/palettes.ts` is the single source of truth. Palettes theme CHART CONTENT only — background, grid, axes, candles, indicator lines (`indicatorColorsFor`) and drawings. App chrome is fixed neutral (`CHROME` + `applyChromeVars`, applied once at boot in `main.tsx`).
- Chart + drawings re-theme imperatively inside ChartCanvas's store subscription (chart.applyOptions + primitive.setTheme + indicators.setTheme/update). Never a React re-render.
- Theme state is durable in the workspace snapshot (`themeId`, `themeRotation`, schema v3). A manual pick turns rotation off; `advanceDailyTheme` is the tick. The theme-day rolls over at 03:00 local (`themeIdForDate`).
- Per-drawing overrides (`Drawing.style`: line/fill/text/fillOpacity/lineWidth) beat the theme; absent keys follow it. `parseDrawingStyle` re-validates at the storage boundary. Indicator `config.color` is schema-retained but palette colors win at render.
- Gallery: `http://localhost:5199/?gallery=1` renders one live mockup per palette; `?only=<id>` shows one full-screen. Renderings saved in `~/Pictures/plotter-themes/`.
- Attribution: chart `attributionLogo: false`; the required Apache-2.0 notice is the small link at the bottom of the Watchlist.

## Desktop Integration
- Dev/preview server is pinned to port 5199 (`vite.config.ts`, strictPort) — the launcher deep-links it.
- Launcher `~/.local/bin/plotter-launch` (symlink to `~/dotfiles/plotter/.local/bin/plotter-launch`): prepends nvm Node 24 (`~/.nvm/versions/node/v24.10.0/bin`) to `PATH` because Sway's minimal PATH resolves `node` to `/usr/bin/node` v20 while pnpm 11 needs `node:sqlite` (Node >= 22.13). Starts the dev server on demand (log `~/.local/state/plotter/dev-server.log`), then `firefox --new-window` — every invocation is another window.
- Sway: `bindsym $mod+p` and `bindsym Mod1+p` both run it. `.desktop` entry `plotter.desktop` exposes it to fuzzel/rofi.
- URL params: `?symbol=NVDA&tf=15m` boots a window straight onto a symbol/timeframe (applied after hydration); `?gallery=1`, `?only=<id>` for the gallery.
- Agent profile chrome (`~/dotfiles/plotter/.local/share/plotter/firefox-profile/chrome/`): Ctrl+T is handled in `JS/plotter.uc.js` (not `keymap.ts`), reading the saved workspace file synchronously to open the next symbol in `watchlistMode` (crypto / stocks / macro = etf+bond) at the current tab's timeframe, wrapping at the end. Both `userChrome.css` and `.uc.js` load only on a full restart of that Firefox profile.
- Tab strip peek: `#TabsToolbar` is a `position: fixed` overlay (never reflows the chart canvas) that slides via compositor transform/opacity. Hidden by default; F11 removes `plotter-tabs-hidden` to pin it open. While unpinned, Ctrl+T or `g t` sets `plotter-tabs-peek` for 1800ms (`peekTabs()` in `plotter.uc.js`) so the strip glides down, shows the active tab, then glides back up.
- Main price scale defaults to `PriceScaleMode.Logarithmic` (`logScale` session state in the store, toolbar Log/Linear button); `IndicatorManager` and `ChartCanvas` force `PriceScaleMode.Normal` on every lower metric pane (RSI, MACD, DMI/ADX). No indicator value badges/legends are rendered.

- **Per-pane surfaces**: `PaneSurfaceFx` (`src/chart/paneSurfaceFx.ts`) gives every pane its own `zIndex:0` bottom-to-top gradient layer (under canvases, driven by tweened `mixPalettes` hexes so theme changes glide) plus an `overflow:hidden` clip wrapper (`zIndex:5`) holding the right-to-left focus sweep and the bottom-to-top placement breath — strictly confined to that one pane. Shared cubic-bezier ease-in-out curves live in `src/chart/motion.ts` (`MOTION`, WAAPI/CSS strings + matching JS solver).
- **Motion personalities (`src/chart/motion.ts`)**: not one ease-in-out — `snap`/`snapSoft` are logarithmic launches (~14x initial slope, long taper; hover-in, pane grow, popover entrance), `surge`/`surgePark` are slow wind-up → steep rush → crisp park (tab peek slide-down, pane collapse), `glide` is symmetric ease-in-out (theme, tints, unhover), `drift` is a slow-inhale-then-late-rush exit (watchlist close). `applyMotionVars()` publishes them as `--m-*` on `:root`. **Holistic CSS micro-interactions** live at the bottom of `src/index.css` (`pl-toolbar`, `pl-tf-btn`, `pl-wl-*`, `pl-pop`): enter rules use `--m-snap` while base rules carry `--m-poise` exit timing (CSS transitions take timing from the post-change rule), driving letter-spacing tracking bloom, text-shadow halos, multi-layer box-shadow rim/outer bloom, and inset accent underlines; gated behind `@media (hover:hover) and (pointer:fine)` and flattened for `prefers-reduced-motion`. Popover mount entrances run pre-paint via `usePopEntrance` (`src/ui/usePopEntrance.ts`). Firefox tab peek CSS mirrors enter (`surge`) vs exit (`glide`) transition curves.
