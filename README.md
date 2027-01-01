# Plotter

Hotkey-first financial charting and drawing app built on TradingView `lightweight-charts` v5, React 19, TypeScript, Zustand 5, and Tailwind v4. Built for a specific trading group's workflow (harmonics, fibs, fast hotkeys, multi-monitor Sway layout) rather than TradingView parity.

Agent rules and non-negotiable invariants live in [`AGENTS.md`](AGENTS.md). The binding UI design language and agentic design contract is [`DESIGN.md`](DESIGN.md) (tokens in `src/styles/tokens.css`). This file is the repo content map and system overview. Deeper design rules live in [`.agents/`](.agents/).

## Commands and runtime

Requires Node.js >= 22.13 and pnpm 11.1.2. pnpm 11 imports `node:sqlite`, which does not exist on Debian's system Node v20. This machine uses nvm Node `v24.10.0` at `/home/kev/.nvm/versions/node/v24.10.0/bin` (interactive shells load it through nvm).

| Command | What it does |
| :--- | :--- |
| `pnpm dev` | Starts Vite on fixed port `5201` (`strictPort: true`) with file workspaces and server-side market routes |
| `pnpm typecheck` | Runs `tsc --noEmit` on `src` and `tsc -p tsconfig.node.json` on config, `vite.config.ts`, and `dev/` |
| `pnpm test` | Runs the Vitest suite in Node. No browser needed |
| `pnpm test:watch` | Runs Vitest in watch mode |
| `pnpm build` | Runs typecheck then builds the production bundle to `dist/` |
| `pnpm preview` | Serves the production bundle on port `5201` with the same server plugins and proxies |

`pnpm-workspace.yaml` allows build scripts only for `esbuild` (pnpm 11 blocks dependency build scripts by default).

### Market data environment variables

Copy `.env.example` to `.env` to enable Alpaca stock and ETF bars in `pnpm dev`:

```sh
APCA_API_KEY_ID=your_alpaca_key_id
APCA_API_SECRET_KEY=your_alpaca_secret_key
```

Never add a `VITE_` prefix to these. Vite plugins in `dev/marketDataApi.ts` read them on the server so keys never enter the browser bundle. Crypto bars (Backpack) and Treasury yields (FRED) work without keys. Without Alpaca keys, stocks and ETFs fall back to secondary sources in `dev/fallbackMarketData.ts`.

### URL parameters

| URL | Effect |
| :--- | :--- |
| `http://localhost:5201/` | Loads workspace `default` from disk, restoring its saved symbol and timeframe |
| `http://localhost:5201/?symbol=NVDA&tf=15m` | Boots on the given symbol and timeframe after hydration, and keeps the URL pinned to the tab's current symbol/timeframe |
| `http://localhost:5201/?gallery=1` | Renders all 17 chart palettes in `ThemeGallery` |
| `http://localhost:5201/?gallery=1&only=<id>` | Renders one palette full screen |

## Desktop launcher and hotkey

Sway launches Plotter with `Super+P` or `Alt+P` (Mac `Cmd` arrives as `Alt` in the VM), and the `.desktop` entry runs the same script.

| Piece | Path | Role |
| :--- | :--- | :--- |
| Sway bindings | `~/.config/sway/config` (`bindsym $mod+p`, `bindsym Mod1+p`) | Runs `~/.local/bin/plotter-launch` via `exec --no-startup-id` |
| Launcher script | `~/.local/bin/plotter-launch` (symlink to `~/dotfiles/plotter/.local/bin/plotter-launch`) | Prepends nvm Node 24 to `PATH`, starts `pnpm dev` if port `5201` is not serving, then opens a new Firefox window |
| Launcher log | `~/.local/state/plotter/dev-server.log` | stdout/stderr of the on-demand dev server. Check here first when the hotkey fails |
| Desktop entry | `~/.local/share/applications/plotter.desktop` | App-menu / launcher entry pointing at `plotter-launch` |
| Firefox profile | `~/.local/share/plotter/firefox-profile/` | Dedicated profile, separate from daily Firefox |
| Profile prefs | `<profile>/user.js` | Disables menubar `Alt` access keys (`ui.key.menuAccessKey = 0`) so `Alt+<letter>` reaches the app |
| Chrome CSS | `<profile>/chrome/userChrome.css` | Hides toolbars, slides the fixed tab strip (`plotter-tabs-hidden`, `plotter-tabs-peek`) |
| Chrome script | `<profile>/chrome/JS/plotter.uc.js` | Custom `Ctrl+T` (next watchlist symbol in a new tab) and `g t` tab-strip peek. Only reloads on a full Firefox profile restart |

The launcher adds `~/.nvm/versions/node/v24.10.0/bin` to `PATH` before calling pnpm because Sway passes a minimal system `PATH` (`/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin`). Without that line, `pnpm` runs `/usr/bin/node` v20 and crashes on `node:sqlite`.

## Content map

All paths are relative to `/home/kev/dev/plotter` unless marked absolute.

### Root and build

| File | What it owns |
| :--- | :--- |
| `index.html` | HTML shell mounting `#root` |
| `vite.config.ts` | Vite plugins (`plotterWorkspacePlugin`, `plotterBarCachePlugin`, `plotterMarketDataPlugin`), fixed port `5201`, public `/api/backpack` and `/api/fred` proxies |
| `vitest.config.ts` | Vitest config (Node environment) |
| `tsconfig.json` | Strict browser TypeScript project (`noUnusedLocals`, `noUnusedParameters`) |
| `tsconfig.node.json` | Node-side TypeScript project covering `vite.config.ts` and `dev/` |
| `third_party/lightweight-charts/` | Apache-2.0 `LICENSE` and `NOTICE` for TradingView's library |

### Types (pure domain, no runtime side effects)

| File | What it owns |
| :--- | :--- |
| `src/types/drawing.ts` | `Drawing` union (`trendline`, `fib_retracement`, `fib_timezone`, `measure`, `horizontal_line`, `vertical_line`, `harmonic_xabcd`), `ChartAnchor`, `DrawingStyle`, `ToolId`, `create*` factories, `cloneDrawing`, type guards (`isTwoAnchor`, `isHarmonic`, `isAxisLine`, `isHarmonicTool`, ...), `DRAWING_SCHEMA_VERSION` |
| `src/types/market.ts` | `Timeframe` (`1m`, `5m`, `15m`, `1h`, `4h`, `1D`, `1W`), `TIMEFRAME_SLOTS`, `Candle`, `Quote`, `SymbolInfo`, `MarketDatafeed` interface, `chartTitle`, `chartUrlQuery`, `chartStateFromQuery` |
| `src/types/indicator.ts` | `IndicatorConfig` discriminated union, `DEFAULT_INDICATORS`, `PANE_INDICATORS` (fixed order RSI, DMI, MACD), `defaultBenchmarkFor` |

### State and persistence

| File | What it owns |
| :--- | :--- |
| `src/store/workspaceStore.ts` | Zustand store `useWorkspaceStore` and `createWorkspaceState`. Durable state (`symbol`, `timeframe`, `drawings`, `indicators`, `watchlist`, `watchlistMode`, `themeId`, `themeRotation`) plus session state (`activeTool`, `magnetMode`, selection, `logScale`, `focusedPaneIndex`, `hoveredPaneIndex`, `paneSettingsOpen`, undo/redo `past`/`future` limited to 100, `clipboard`, `persistenceStatus`) |
| `src/storage/repository.ts` | `WorkspaceRepository` interface, `WorkspaceSnapshot`, `WORKSPACE_SCHEMA_VERSION = 3`, `parseSnapshot` (v1/v2/v3 reader and boundary validator), `isDrawing` |
| `src/storage/persistWorkspace.ts` | `bindWorkspacePersistence`: hydrate on boot, 400ms debounced saves, serialized writes, `pagehide` keepalive flush, and `BroadcastChannel` cross-window sync of shared slices |
| `src/storage/httpRepository.ts` | `HttpWorkspaceRepository` calling `GET`/`PUT /api/workspaces/:id` (respects 64 KB keepalive limit) |
| `src/storage/localStorageRepository.ts` | `LocalStorageWorkspaceRepository` under `plotter:workspace:<id>` (static build fallback and one-time migration source) |
| `src/storage/index.ts` | `createWorkspaceRepository()` and `DevWorkspaceRepository` (file store first, imports browser localStorage once when file is missing). `import.meta.env.DEV` picks file-backed repo; production build uses localStorage |

### Chart engine (`src/chart/`)

| File | What it owns |
| :--- | :--- |
| `src/chart/ChartCanvas.tsx` | React owner of the single `IChartApi`. Creates chart, primitive, `IndicatorManager`, `VerticalZoomController`, `PaneSurfaceFx`, and `ChartInteractionController` once on mount. Syncs drawings, selection, indicators, pane focus, theme tween, and `logScale` via plain store subscriptions. Loads bars and runs the two-beat Y-compress timeframe swap |
| `src/chart/interactionController.ts` | Imperative pointer controller on the main pane element. Owns `drag`, `placement`, harmonic cursor, keyboard `harmonicStep`/`harmonicCommit`, `MOUSE_TAKEOVER_PX` (48px), and magnet snapping. Commits to store once per finished gesture |
| `src/chart/anchors.ts` | Pure `shiftAnchors` and `shiftHarmonicAnchors` drag math from drag-start originals |
| `src/chart/verticalZoom.ts` | `VerticalZoomController` for Shift+wheel per-pane vertical price zoom (`priceScale.setVisibleRange`, autoscale toggle) |
| `src/chart/viewportGlide.ts` | Pure range math for resting view and Y-compress timeframe switch (`restingRange`, `expandPriceRange`, `glidePriceRange`, `swapZoomStep`, `swapCanvasOpacity`) |
| `src/chart/motion.ts` | Shared motion curves (`MOTION.snap`, `surge`, `glide`, `drift`, `poise`, ...) with matching CSS cubic-bezier and JS solver, plus `applyMotionVars` (`--m-*` on `:root`) |
| `src/chart/paneSurfaceFx.ts` | `PaneSurfaceFx` per-pane bottom-to-top gradient (`zIndex: 0`) and clipped FX layer (`zIndex: 5`): scale focus tint, right-to-left focus wave, and placement breath (`placementBreath`) |
| `src/chart/primitives/DrawingsPrimitive.ts` | Single `ISeriesPrimitive<Time>` rendering all drawings, drag overrides, pending preview, candle highlight, harmonic rAF animations, and two-pass `hitTestAt` (handles then bodies) |
| `src/chart/indicators/IndicatorManager.ts` | `IndicatorManager` owning overlay series and lower panes (RSI, DMI/ADX, MACD). Reuses pane elements, animates stretch on toggle, keeps lower panes linear, retints in place on `setTheme` |
| `src/chart/render/projector.ts` | `Projector` (`xOf`, `yOf`, `xOfLogical`, `barWidth`, `anchor`), `createProjector` (with future-bar extrapolation), `scaleProjector` for bitmap coordinates |
| `src/chart/render/geometry.ts` | Pure pixel geometry: distance to segment, line endpoints, point in triangle, Shift 45°/90° `snapAnglePoint` |
| `src/chart/render/hitTest.ts` | `hitTestDrawing`, `HIT_TOLERANCE_PX` (6px), handle hit zones, `timezoneXs` |
| `src/chart/render/drawDrawing.ts` | Canvas renderer for each drawing kind in `geometry` and `labels` phases, style/theme color resolution, harmonic label layout and animation math |

### Pure indicator and harmonic math

No DOM, canvas, or library imports in either folder. Safe to test in Node and reuse later on a server.

| File | What it owns |
| :--- | :--- |
| `src/indicators/sma.ts`, `ema.ts` | Simple and exponential moving averages |
| `src/indicators/bollingerBands.ts` | Bollinger basis, upper, lower |
| `src/indicators/rsi.ts` | RSI |
| `src/indicators/macd.ts` | MACD line, signal, histogram |
| `src/indicators/dmi.ts` | +DI, -DI, ADX |
| `src/indicators/relativeStrength.ts` | Ratio of close to benchmark close. Shelved in UI (see Known limits) |
| `src/indicators/validation.ts`, `types.ts`, `index.ts` | Period validation, shared indicator types, barrel exports |
| `src/drawings/harmonics.ts` | `PATTERN_DEFINITIONS` (Gartley, Bat, Butterfly, Crab, Deep Crab, Cypher, Shark), `computeLegRatios`, `matchPatterns`, `projectDZone`, `assistHarmonic` |

### Market data client (`src/data/`)

| File | What it owns |
| :--- | :--- |
| `src/data/index.ts` | Singleton `datafeed` (`CompositeDatafeed`) imported by chart and watchlist |
| `src/data/compositeDatafeed.ts` | Routes canonical symbols by `assetClass`: crypto to Backpack, bonds to FRED, stocks/ETFs/FX to Alpaca (`/api/market/bars`) |
| `src/data/alpacaDatafeed.ts` | Browser client for `/api/market/bars` |
| `src/data/backpackDatafeed.ts` | Backpack crypto client via `/api/backpack` proxy |
| `src/data/fredDatafeed.ts` | FRED daily Treasury yield client via `/api/fred` proxy |
| `src/data/mockDatafeed.ts` | Deterministic mock datafeed for tests and offline harnesses |
| `src/data/providerUtils.ts` | Response parsing helpers (`marketCandle`, `canonicalCandles`, `marketTimestamp`, `dailyQuote`) |
| `src/data/instruments.ts` | `INSTRUMENTS` registry, `DEFAULT_WATCHLIST`, `isValidMarketSymbol` |
| `src/data/watchlistModes.ts` | Watchlist modes (`crypto`, `stocks`, `macro`), symbol lists per mode |

### Developer tools (`src/devtools/`)

| File | What it owns |
| :--- | :--- |
| `src/devtools/DeveloperPanel.tsx` + `devPanelStore.ts` | Floating draggable collapsible tuning console (`Ctrl+Shift+D`), sliders/colors/toggles + Replay actions. Loaded ONLY when Kev asks — see `.agents/dev-panel.md` |
| `src/devtools/activeDevPanel.ts` + `flattenTuning.ts` | Active spec pointer + flatten-transition tuning spec/reader used by ChartCanvas |

### Hotkeys

| File | What it owns |
| :--- | :--- |
| `src/hotkeys/keymap.ts` | Pure `DEFAULT_KEYMAP` chord table, `resolveHotkey`, `applyHotkey`, `ignoresOsRepeat`, chord formatting, editable-target guard |
| `src/hotkeys/useHotkeys.ts` | Single window keydown/keyup/blur listener, `HarmonicRepeater` hold-to-accelerate timer (180ms ramping to 60ms), `ChartCommands` interface (`cancel`, `harmonicStep`, `harmonicCommit`) |

### Theme and CSS

| File | What it owns |
| :--- | :--- |
| `src/theme/palettes.ts` | `PALETTES` (17 chart palettes), `paletteFor`, `nextThemeId`, `themeIdForDate` (03:00 rollover), `mixPalettes` for theme tweens, `drawingColorsFor`, `harmonicPopColor`, `indicatorColorsFor`, `applyChromeVars(target, palette)` writing theme-driven `--pl-*` chrome vars + `color-scheme`, `DEFAULT_DRAW_COLORS` |
| `src/styles/tokens.css` | Design contract token foundation (primitive → semantic → component): fluid `clamp()` type/macro-space, fixed geometry, signature radii/elevation shadows, `linear()` spring tokens with `@supports` fallbacks, semantic Tailwind `@theme` (default color/radius/shadow/ease namespaces reset to `initial`), `.pl-btn`, `.pl-widget` (`@container`), `.pl-enter-pop`/`.pl-enter-panel` (`@starting-style` + `allow-discrete`). Governed by root `DESIGN.md` |
| `src/theme/designContract.test.ts` | Vitest guard scanning non-test `.tsx` for banned Tailwind default color/radius/shadow/ease/`transition-all` classes and checking `tokens.css` primitives |
| `src/index.css` | Tailwind v4 import + `./styles/tokens.css`, base `html/body` styles using `--pl-*` chrome vars, and hover micro-interactions (`.pl-toolbar`, `.pl-tf-btn`, `.pl-wl-*`, `.pl-pop`) with `prefers-reduced-motion` overrides |

### UI chrome (`src/ui/`)

React components here are thin. They read store slices and dispatch store actions. They never touch storage or fetch market bars directly.

| File | What it owns |
| :--- | :--- |
| `src/ui/Toolbar.tsx` | Top bar: symbol and logo, drawing tools, magnet, log/linear scale, indicator and theme menus |
| `src/ui/TimeframeBar.tsx` | Timeframe slot buttons (keys `1`–`7`), sets `--tf-accent` custom property from active palette |
| `src/ui/TimeframeBleed.tsx` + `src/ui/timeframeBleedPlan.ts` | Timeframe label pop-and-bleed accent animation. Plan math is pure and unit-tested separately from the component |
| `src/ui/Watchlist.tsx` | Watchlist drawer, mode tabs, add/remove symbol, logo, quote list, and the bottom TradingView attribution link (required by invariant 7) |
| `src/ui/SelectionBar.tsx` | Floating bar for selected drawing: trendline extend toggles, style overrides (line/fill/text colors, fill opacity, line width, reset to theme) |
| `src/ui/PaneSettingsOverlay.tsx` | Ctrl+, settings panel for hovered or focused pane (`indicatorsForPane` helper) |
| `src/ui/IndicatorMenu.tsx` | Overlay indicator controls (SMA, EMA, Bollinger). Filters `relative_strength` out of the list |
| `src/ui/ThemeMenu.tsx` | Palette picker, next-palette button, daily rotation toggle |
| `src/ui/ThemeGallery.tsx` | `?gallery=1` live mockups per palette |
| `src/ui/SymbolLogo.tsx` + `src/ui/symbolLogo.ts` | Toolbar symbol logo and tab favicon (`useSymbolFavicon`), logo URL candidates, monogram fallback |
| `src/ui/usePopEntrance.ts` | `useLayoutEffect` pre-paint WAAPI entrance on popovers — `--m-soft` spring on transform paired with monotonic `--m-feather` on opacity |
| `src/ui/flip.ts` | `playFlip` / `flipDelta` FLIP helper (First rect → real Last read → Invert keyframe 0 → Play via WAAPI in `useLayoutEffect`, no residual `fill`) |
| `src/ui/interlock.ts` | Tactile 80s cam-bar linkage: `recoilPlan` distance-decay math, `recoilBank` WAAPI recoil on sibling `.pl-key` (WeakMap cancel-replace, transform-only, reduced-motion guard), `useInterlockBank` hook on latch changes |

### Dev server plugins and test helpers

| File | What it owns |
| :--- | :--- |
| `dev/workspaceApi.ts` | Vite middleware for `GET`/`PUT /api/workspaces/:id` backed by atomic JSON files in `~/.local/share/plotter/workspaces/` (or `PLOTTER_DATA_DIR`), origin check, body limit 8 MB |
| `dev/marketDataApi.ts` | `/api/market/bars` server route: Alpaca credentials from env, paging, and fallback to `SecondaryMarketData` when Alpaca is unavailable or unkeyed |
| `dev/fallbackMarketData.ts` | Secondary server-side market fetchers (Yahoo quotes/chart bars, FX mappings, pacing) |
| `dev/barCache.ts` | Stale-while-revalidate bar cache (memory + disk in `~/.local/share/plotter/bar-cache/`, 10s fresh window, deduplicated loopback revalidation, drops shifting Backpack `startTime`/`endTime` from keys) |
| `src/test/chartFakes.ts` | Node-only chart, series, and canvas fakes for controller and primitive tests. Never imported by app code |

### Workspace data on disk (outside repo)

- Workspace files: `~/.local/share/plotter/workspaces/<workspaceId>.json` (override folder with `PLOTTER_DATA_DIR`). Current workspace id is `'default'`.
- Bar cache files: `~/.local/share/plotter/bar-cache/<sha256-prefix>.json`.
- Theme gallery captures referenced in docs: `~/Pictures/plotter-themes/`.

## How it works at a glance

### Boot and persistence

1. `src/main.tsx` applies initial theme-driven chrome vars (`applyChromeVars` from the store's palette) to `<html>`, then mounts `<App />`. Thereafter ChartCanvas's 350ms theme tween calls `applyChromeVars(document.documentElement, next)` every frame so DOM chrome and canvas tween on one clock.
2. `App.tsx` calls `bindWorkspacePersistence(useWorkspaceStore, createWorkspaceRepository(), ...)`.
3. `DevWorkspaceRepository.load` fetches `/api/workspaces/default`. `parseSnapshot` validates and migrates v1/v2/v3 JSON to current schema. If the file store is empty, the repo imports any prior `localStorage` snapshot once.
4. `hydrateWorkspace` populates store state without recording undo history or scheduling a save. Only after load settles does `App.tsx` apply URL `?symbol=` and `?tf=` overrides and start 400ms debounced saving.
5. `pagehide` flushes pending saves with `keepalive` (falling back to a normal `fetch` above 60 KB). `bindWorkspacePersistence` serializes writes in one chain so an older slow request never lands after a newer one.

Multi-window sync: `plotter-launch` opens extra windows on the same workspace id (`default`). Each window keeps its own `symbol`, `timeframe`, URL, selection, and undo stack. Shared slices (`drawings`, `watchlist`, `watchlistMode`, `indicators`, `themeId`, `themeRotation`) broadcast over `BroadcastChannel('plotter-workspace-sync')` at mutation time. Receivers apply them via `store.setState` under an `applying` guard so remote edits never trigger a re-save or overwrite local undo history. A newly opened window sends `hello` after load settles and receives the live shared state from already-open windows.

### Symbol and timeframe data flow

1. Store `symbol` or `timeframe` changes, so `ChartCanvas`'s `[symbol, timeframe]` effect runs and calls `datafeed.getBars(symbol, timeframe)`.
2. `dev/barCache.ts` serves warm or stale bar JSON immediately and revalidates stale entries in the background.
3. On same-symbol timeframe switches, `ChartCanvas` runs the Y-only compress, swap, expand animation (`viewportGlide.ts`), flushing autoscale with `takeScreenshot(false, true)` at the swap point. Symbol switches set data directly and set `restingRange`.
4. Candles go straight into `series.setData` and `controller.setBars`, never into Zustand. `IndicatorManager.update` computes enabled indicators and rebuilds series on bars or config changes only.

### Drawing placement and drag flow

1. `ChartInteractionController` listens on the main pane element (`pointerdown` capture phase beats lightweight-charts panning).
2. During placement or drag, anchors live on the controller and are pushed to `DrawingsPrimitive` via `setPending` or `setOverride`, which calls `requestUpdate()`. No React or Zustand updates happen on `pointermove`.
3. Drag body moves call `shiftAnchors` against the immutable drag-start `original` anchors so moves never compound.
4. On completion (second click, fifth harmonic point, or `pointerup`), the controller commits once to a store action (`addTwoAnchorDrawing`, `addHarmonicDrawing`, `updateDrawingAnchors`, ...). Store `commit` pushes one undo entry.
5. `DrawingsPrimitive.hitTestAt` checks every handle of every drawing before any body. Both rendering and hit testing use `Projector`.

### Theme flow

1. Theme changes (`setTheme`, `cycleTheme`, daily rotation tick in `App.tsx`) change `themeId` in store.
2. `ChartCanvas` runs a 350ms `requestAnimationFrame` tween calling `mixPalettes` (`MOTION.glide`), applying options imperatively each frame. React does not re-render.
3. `IndicatorManager.setTheme` retints existing series and RSI price lines in place (`applyOptions` for lines, `setData` with updated colors for MACD histogram). Never call `indicators.update` inside a theme tween. It tears down and recreates every series per frame.
4. App chrome stays fixed `CHROME` colors (`--pl-*`). Only chart content and explicit accents such as `--tf-accent` on the timeframe bar follow the palette.

### Harmonic keyboard placement and motion

- `W` arms `harmonic_w` (X on bar high, alternating high/low wick sides). `M` arms `harmonic_m` (X on bar low).
- First `H` or `L` starts placement from a visible chart edge (most recent bar for `H`, leftmost visible bar for `L`). After keyboard use, mouse movement must exceed `MOUSE_TAKEOVER_PX` (48px) from the last keyboard anchor before mouse takes over.
- `H`/`L`/`ArrowLeft`/`ArrowRight` step through `HarmonicRepeater`, not OS key repeat (`ignoresOsRepeat` swallows `event.repeat` for those two actions). `Shift+H`/`Shift+L` jump 5 bars on OS repeat. `Space` locks the point.
- Animation timings in `DrawingsPrimitive.ts` and `drawDrawing.ts` (kept equal by hand): preview slide `PREVIEW_SLIDE_MS` 340ms, ratio tint fade `RATIO_FADE_MS` 600ms toward a `0.4` PRZ tint, lock label flourish `LOCK_FLOURISH_MS` 600ms (26px to 13px, 5px letter-spacing decay), whole-shape celebration `CELEBRATE_MS` 750ms, candle highlight grow-in `HIGHLIGHT_MS` 160ms. All honor `prefers-reduced-motion`.

## Testing map

Run `pnpm test` for all Node tests. Run `pnpm typecheck` for both TypeScript projects.

| Changed code | Test file |
| :--- | :--- |
| Controller drag, placement, harmonic keyboard/mouse, magnet | `src/chart/interactionController.test.ts` |
| Primitive lifecycle, render invalidation, `hitTestAt` priority | `src/chart/primitives/DrawingsPrimitive.test.ts` |
| Indicator series, pane reuse, toggle collapse/grow, theme retint | `src/chart/indicators/IndicatorManager.test.ts` |
| Hit geometry and per-drawing zones | `src/chart/render/hitTest.test.ts` |
| Pure pixel geometry and Shift angle snap | `src/chart/render/geometry.test.ts` |
| Vertical price zoom math | `src/chart/verticalZoom.test.ts` |
| Timeframe viewport and Y-compress math | `src/chart/viewportGlide.test.ts` |
| Motion curves and solver | `src/chart/motion.test.ts` |
| Harmonic ratios, patterns, D zones | `src/drawings/harmonics.test.ts` |
| Indicator formulas and warm-up | `src/indicators/*.test.ts` (note SMA/EMA share `smaEma.test.ts`) |
| Provider parsing and composite routing | `src/data/*Datafeed.test.ts`, `src/data/compositeDatafeed.test.ts` |
| Market data server route and fallbacks | `dev/marketDataApi.test.ts`, `dev/fallbackMarketData.test.ts` |
| Bar cache stale-while-revalidate and dedupe | `dev/barCache.test.ts` (uses loopback HTTP and real timers in part) |
| Workspace file API, concurrency, schema | `dev/workspaceApi.test.ts`, `src/storage/persistWorkspace.test.ts` |
| Store actions, undo/redo, style overrides, migration parsing | `src/store/workspaceStore.test.ts`, `src/storage/persistWorkspace.test.ts` |
| Hotkey resolution and action dispatch | `src/hotkeys/keymap.test.ts` |
| Theme palettes, color derivation, daily rotation | `src/theme/palettes.test.ts` |
| Instrument metadata, watchlist modes, market types | `src/data/instruments.test.ts`, `src/data/watchlistModes.test.ts`, `src/types/market.test.ts`, `src/data/mockDatafeed.test.ts` |
| Timeframe bleed math, symbol logos | `src/ui/timeframeBleedPlan.test.ts`, `src/ui/symbolLogo.test.ts` |

## Known limits and sharp edges

- **Storage and sync scope**: file storage and `BroadcastChannel` sync only reach windows on the same machine, browser profile, and origin (`localhost:5201`). Two different browsers or machines do not sync. Concurrent edits to different shared slices merge cleanly; simultaneous writes to the exact same slice within one message round-trip are last-write-wins per slice. On disk, `symbol` and `timeframe` are last-saver-wins, which only affects the default view of a brand-new tab opened without `?symbol=`.
- **Relative strength is shelved**: `relative_strength` stays in `IndicatorConfig` and `parseIndicator` so older saved workspaces still parse. `IndicatorManager` and `IndicatorMenu` do not render it and `ChartCanvas` does not fetch benchmark bars. Re-enabling it means wiring benchmark bars into `IndicatorManager.update` and rendering a series, not flipping a flag.
- **Not built yet**: editing custom fib retracement levels, multi-select, hosted multi-user backend, Tauri wrapper. Watchlist attribution link must stay (Apache-2.0 requirement for `lightweight-charts`, since chart `attributionLogo` is off).
- **Internal DOM dependency**: `ChartCanvas` attaches pointer events to `chart.panes()[0].getHTMLElement()`, and `PaneSurfaceFx.hostForPane` locates pane plot wrappers by walking `<tr>` children (`<td style="position:relative">` holding a `canvas`). These are `lightweight-charts` internals. After upgrading `lightweight-charts`, verify in a real browser and check `node_modules/lightweight-charts/dist/typings.d.ts`.
- **Cross-timeframe drawings**: anchors persist as `{ time, price }`; the projector pins a time inside the loaded data to its floor bar (`floorBarIndex` over the bar-time list) and only extrapolates past either edge, so anchors from other timeframes stay on their candle across session gaps (verified live in a browser 2026-12-31).
- **Bundle size**: `pnpm build` emits one ~550 kB JS chunk (~173 kB gzip) and prints Vite's 500 kB chunk-size warning. Harmless for a local-first app.

## Deeper reference docs

| Topic | File |
| :--- | :--- |
| Agent invariants (always read first) | `AGENTS.md` |
| Design language, token & Tailwind bans, fluid type, motion/FLIP recipes | `DESIGN.md` |
| Architecture boundaries and data flow rules | `.agents/architecture.md` |
| `lightweight-charts` 5.3 primitive rules and gotchas | `.agents/chart-engine.md` |
| Store shape and persistence schema rules | `.agents/state-and-storage.md` |
| Drawing contract, harmonic details, full hotkey table | `.agents/drawings-and-hotkeys.md` |
| Web UI mount/unmount animation rules (`web-motion` skill) | `/home/kev/dev/bookshelf/skills/web-motion/SKILL.md` |
| A-to-B FLIP transitions (`flip-motion` skill) | `/home/kev/dev/bookshelf/skills/flip-motion/SKILL.md` |
