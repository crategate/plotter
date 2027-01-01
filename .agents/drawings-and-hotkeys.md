# Drawings, Harmonic Validator & Hotkeys

## Status (2026-12-16)
- **Built and covered by tests**: `horizontal_line`, `vertical_line`, `trendline` (with Shift 0°/45°/90° angle lock + Extend Left/Right controls), `fib_retracement` (rainbow level lines + faint per-level band fills), `fib_timezone` (0-based sequence with baseline and signed direction), `fib_speed_fan` (rainbow rays from anchor 0 through Fibonacci fractions of the 0→1 move, `Alt+R`), `measure`, and `harmonic_xabcd` (candle-snapped interactive placement, live legs/ratios/PRZ candidate zones, shaded XAB/BCD triangles, matched pattern labels, draggable X/A/B/C/D vertices + body drag).
- **Candle-snapped harmonic placement (2026-12-28)**: two tools, `harmonic_w` (X on bar high, wick sides alternate) and `harmonic_m` (X on bar low). Both drive the same stored `harmonic_xabcd` drawing. Placement is candle-index based, never free-price: the hovered/keyboard-selected candle is redrawn enlarged and recolored by `DrawingsPrimitive.setCandleHighlight({ index, bar })` (no band/lines — purely the candle glyph, theme PRZ color), and each point locks to that bar's high or low wick. Mouse clicks or `harmonicStep`/`harmonicCommit` (H/L, Shift+H/L = 5 bars, Space) place points; H/L held in `useHotkeys` accelerates (~180ms ramping to ~60ms per step). Works fully keyboard-only: press M or W, move, Space — the placement auto-starts when the tool arms, entering from the visible edge in the direction of travel (first L = leftmost visible candle, first H = most recent visible candle). After a keyboard action the mouse only takes the cursor back after moving ≥48px (`MOUSE_TAKEOVER_PX`), so jitter never steals it; a big move hands control back instantly. Ratio labels emphasize the live leg: the ratio touching the point being placed renders at 19px in the PRZ color; locked ratios settle at 13px dimmed (placing D shows CD/BC and AD/XA live together). The old free-price placement and the in-placement PRZ candidate bands/right-edge labels are gone (matched-pattern badge on committed drawings remains). All colors are theme-derived and re-tint on theme change; a per-drawing `Drawing.style` override still beats the theme.
- **Harmonic placement animations (2026-12-28, timings verified 2026-12-29)**: `DrawingsPrimitive` owns a small rAF-driven animation state (`noteHarmonicAnim` in `setPending`, `drive()`/`animActive()`; honors `prefers-reduced-motion`): the preview point slides to the cursor candle over 340ms (`PREVIEW_SLIDE_MS`, cubic ease-out, both axes via `Projector.xOfLogical` and price interpolation, chase-starts from current position), the live ratio label renders at 19px (locked ones 13px) and its color eases one-way toward a 0.4 PRZ tint over 600ms (`RATIO_FADE_MS`, no size swell), a freshly locked diagonal label flourishes over 600ms (`LOCK_FLOURISH_MS`: 26px → 13px font size, 5px letter-spacing → 0, `lockKey` pipe-separated diagonal keys like `'XB'`/`'AC'`/`'BD'`/`'XD'`), and `celebrateDrawing(id)` plays a whole-shape lock-in over 750ms (`CELEBRATE_MS`: vertices push outward, legs thicken, settle back). The candle highlight grows in over 160ms (`HIGHLIGHT_MS`: thickness and alpha ease in) in the harmonic pop color and is drawn once in the bitmap pass. Durations are duplicated in `DrawingsPrimitive.ts` and `render/drawDrawing.ts`; keep them equal when editing. `frame.anim` (`HarmonicAnim` in drawDrawing) carries the timestamps; node tests run with animations settled.
- **Harmonic pop color**: `harmonicPopColor(palette)` in `palettes.ts` derives the harmonic stroke/fill/highlight color by rotating the accent's hue to maximize distance from the accent and both candle colors, with chroma pushed up (light themes get a deeper lightness). Theme-derived, re-tints live; `Drawing.style` overrides still beat it.
- **Nothing snaps (AGENTS.md invariant 8)**: every visible change fades. Implemented: `PaneSurfaceFx.placementBreath` (`src/chart/paneSurfaceFx.ts`) breathes a bottom-to-top accent glow on the main pane on locked placement legs (controller dispatches `plotter:placement-pulse` with `{ final }`, `final: true` on the last point = stronger/slower). Earlier `PlacementFx` and `paneFocusFx.ts` were deleted in commit `39ae29d`; do not reference them. WAAPI animations in `PaneSurfaceFx` cancel prior `getAnimations()` runs before starting so rapid focus hops or held-key locks never stack animations on the same element. The live ratio label color eases one-way toward a 0.4 PRZ tint over 600ms; the preview point chase-starts from its current animated position; the candle highlight grows in. Defaults are thin: all drawing strokes 1px, indicator lines 1px (`IndicatorManager.line` default).
- **Theming**: drawings default to the active palette's derived colors. The SelectionBar exposes TradingView-style overrides — Line/Fill/Text swatches (fixed palette + "A" = follow theme), fill opacity, line width, Reset. Overrides live on `Drawing.style`, are undoable, persisted, and re-validated by `parseDrawingStyle`. Sticky session defaults: the Op slider seeds `defaultDrawingOpacity` for all new drawings; color/fill/width picks seed `defaultStyleByKind` so the next drawing of the same kind starts from them (Reset clears that kind's sticky entry); a trendline's Extend L/R seeds `defaultTrendlineExtend` for the next trendline.
- Axis lines use one-click placement, one handle, and axis-locked body drag: horizontal changes price only; vertical changes time only.
- **TradingView placement workflow**: finishing any drawing automatically selects it and returns to `select` mode so it can be moved immediately. Hovering any drawing lights up its anchor handles. Capture-phase `pointerdown` ensures drawing clicks beat Lightweight Charts' drag handler.
- **Editing**: undo/redo (`HISTORY_LIMIT = 100`), copy/cut/paste (offset 10 bars rightward per paste), duplicate, floating `SelectionBar` when a drawing is selected.
- **Not started**: editing custom fib levels (`levels` persists and renders, no UI to edit them yet), multi-select.

## Serializable Drawing Contract (`src/types/drawing.ts`)
Every drawing is plain JSON anchored in chart coordinates, never pixels:
```ts
interface ChartAnchor {
  time: UTCTimestamp; // Unix seconds, snapped to a bar
  price: number;
}
```
- `horizontal_line` / `vertical_line`: one `anchor`; both coordinates persist but only the relevant axis drives visible geometry
- `trendline`: 2 anchors, plus `extendLeft` and `extendRight` (toggled in `SelectionBar`)
- `fib_retracement`: 2 anchors, `levels` (defaults `[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]`). Levels render as a per-level rainbow (`channelColorsFor`, same spectrum as the fib channel) unless `style.line` pins one color; bands default to a faint per-level rainbow wash (7% alpha) until a Fill/fill-opacity override says otherwise.
- `fib_speed_fan`: 2 anchors, `levels` = `DEFAULT_FIB_LEVELS`. Rays radiate from anchor 0 toward anchor 1's x at each level's fraction of the move, extended to the right viewport edge; rainbow per level, dashed anchor baseline, level labels at the right edge.
- `fib_timezone`: 2 anchors. Vertical lines at `FIB_TIMEZONE_STEPS` (`[0, 1, 2, 3, 5, 8, 13, 21, ...]`) along the signed bar interval, plus dashed baseline between anchors 0 and 1.
- `fib_channel`: 3 free-form anchors (`FibChannelAnchors`) — A0 baseline left start, A1 far-right baseline point, A2 top-line point (level 1 passes through A2; vector offset `A2 - A0` along baseline direction `A1 - A0`). `levels` (`DEFAULT_FIB_CHANNEL_LEVELS`), `extendLeft` (false), `extendRight` (true). Three-click placement (`Alt+C`); handles `start` (A0), `top` (A2), `end` (A1). Renders 1px rainbow lines from `channelColorsFor(palette)` (accent-anchored hue walk, re-tints live; rainbow survives selection — amber handles mark selection — unless `style.line` overrides).
- **Overall opacity (`DrawingStyle.opacity`, 0..1)**: SelectionBar `Op` slider for every drawing; commits also set session-only `workspaceStore.defaultDrawingOpacity`, which `add*Drawing` applies to new drawings (opacity only — color overrides never carry over). `parseDrawingStyle` validates it; renderer multiplies all stroke/fill/label alphas by `style.opacity` (handles stay full strength).
- `measure`: 2 anchors, shows price delta, percent, bars, and duration
- `harmonic_xabcd`: up to 5 anchors `{ X?, A?, B?, C?, D? }` (`HARMONIC_POINTS`)

## Harmonic Plotter & Validator (`src/drawings/harmonics.ts`, pure)
- `computeLegRatios(anchors)` returns `AB/XA`, `BC/AB`, `CD/BC`, `AD/XA`, each `null` when not computable. Zero-height legs never divide.
- `matchPatterns(anchors, { tolerance })` returns patterns whose computable ratios sit inside their band widened by `tolerance` (default `0.05`). `complete` is true once D exists.
- `projectDZone(anchors, pattern)` returns the price range where D completes the pattern (needs only X and A).
- `assistHarmonic(anchors)` drives live PRZ bands while placing and ratio/pattern labels on committed drawings.
- `PATTERN_DEFINITIONS`: Gartley, Bat, Butterfly, Crab, Deep Crab, Cypher, Shark.

## Hotkeys (`src/hotkeys/keymap.ts`)
Rule: **Every tool that makes a mark on the chart uses `Alt+<key>`.** Edit commands use `Mod` (`Ctrl` on Linux/Windows, `Cmd` on macOS).

**Chords may shadow browser defaults — this is a decision, not an oversight.** Plotter runs exclusively in a custom Firefox agent profile with the stock browser hotkeys removed (see `architecture.md` on the agent profile chrome), and the window-level keydown listener `preventDefault()`s every chord it handles, so e.g. `Mod+L` never reaches the address bar. There is deliberately no "reserved browser chords" guard test anymore.

| Chord | Action |
| :--- | :--- |
| `Alt+H` | Horizontal line |
| `Alt+V` | Vertical line |
| `T` / `Alt+T` | Trendline |
| `Alt+F` | Fib retracement |
| `Alt+Shift+F` | Fib time zone |
| `Alt+C` | Fib channel (3 free-form points) |
| `Alt+M` | Measure |
| `Alt+R` | Fib speed resistance fan |
| `W` | Harmonic XABCD — W shape (X on bar high) |
| `M` | Harmonic XABCD — M shape (X on bar low) |
| `H` / `L` / `←` / `→` | Harmonic mode: move candle cursor (hold to accelerate). With a trendline selected instead: H = Extend L, L = Extend R |
| `Shift+H` / `Shift+L` | Harmonic mode: jump 5 candles |
| `Space` | Harmonic mode: lock the point at the cursor candle |
| `V` | Select tool |
| `Esc` | Cancel placement/drag, back to select |
| `Alt+G` / `G` | Toggle magnet |
| `Mod+L` | Toggle watchlist |
| `Ctrl+M` | Toggle all moving averages (SMA + EMA) on the main chart — works in any tool mode |
| `Ctrl+B` | Toggle Bollinger Bands on the main chart — works in any tool mode |
| `Ctrl+,` | Toggle settings for the focused (or hovered) pane — replaces the old lone-Ctrl tap |
| `1`–`7` | Timeframe slot (1m, 5m, 15m, 1h, 4h, 1D, 1W — toolbar order; bonds stay on 1D) |
| `Alt+1`–`Alt+4` | Pane visibility: pane 1 is a consumed no-op (always shown); `Alt+2` RSI, `Alt+3` DMI/ADX, `Alt+4` MACD |
| `Ctrl+J` / `Ctrl+K` | Step keyboard pane focus next / previous (wraps across candles + enabled lower panes) |
| `Shift+T` | Radial trade menu (platform → contract → order type → price/size/leverage gauges → direction → TP/SL → FIRE; ticket panel alongside) |
| `Shift+Y` | Next color theme |
| `Mod+Z` | Undo |
| `Mod+Shift+Z` / `Ctrl+Y` | Redo |
| `Mod+C` / `Mod+X` / `Mod+V` | Copy / Cut / Paste drawing |
| `Shift+D` | Duplicate selected drawing |
| `Delete` / `Backspace` | Delete selected drawing |

- One window-level listener (`useHotkeys.ts`). Bindings are data in `DEFAULT_KEYMAP`.
- Hold-to-accelerate `H`/`L`/arrow motion uses `HarmonicRepeater` (180ms → 60ms via 0.82 factor). `ignoresOsRepeat` swallows OS auto-repeat `keydown` (`event.repeat`) for `harmonic_left`/`harmonic_right` only, because OS repeats otherwise restart the ramp timer on every event and step at OS rate. `Shift+H`/`Shift+L` jumps and `Space` commit ride normal OS key repeat. Repeater stops on `keyup`, window `blur`, and effect cleanup.
- Lower indicator panes animate by one motion, one speed (see the `web-motion` skill): `IndicatorManager` reuses pane elements across updates, so a toggle tweens only the toggled pane's stretch factor (0.01 ↔ 0.65, ~200ms ease-in-out via rAF) while siblings ride along in step. New panes are `moveTo`-ordered after their series attach; the first render places panes at full size with no animation; re-toggling mid-collapse restores and re-expands the same pane; honors `prefers-reduced-motion`.
- **lightweight-charts gotcha: empty panes are silently PRUNED on every relayout** unless created via `addPane(true)` (preserveEmptyPane). Series recreation transiently empties reused panes — without the flag the library deletes them and cached `IPaneApi` references go stale (`paneIndex()` returns -1, later `addSeries`/`moveTo` assert). Also: `moveTo` asserts against the widget list, so move panes only after their series exist.
- `Alt` chords match by physical `event.code` (`KeyT`, `KeyF`, `KeyM`) so macOS `Option` symbols work identically.
- Bare `W`/`M`/`T` arm harmonic/trend tools; bare `H`/`L` are harmonic candle motion (inert outside harmonic placement, so they never shadow other uses).
- Keys typed into inputs, textareas, selects, and contenteditable elements are ignored. Edit commands with nothing to do (no selection / empty clipboard) or active text selection leave the event to the browser.
- Sizes: magnet snap radius 8px (`SNAP_RADIUS_PX`), handle grab radius 12px, line tolerance 6px (`HIT_TOLERANCE_PX`).
