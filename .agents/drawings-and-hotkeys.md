# Drawings, Harmonic Validator & Hotkeys

## Status (2026-12-16)
- **Built and covered by tests**: `horizontal_line`, `vertical_line`, `trendline` (with Shift 0°/45°/90° angle lock + Extend Left/Right controls), `fib_retracement` (shaded bands between levels), `fib_timezone` (0-based sequence with baseline and signed direction), `measure`, and `harmonic_xabcd` (candle-snapped interactive placement, live legs/ratios/PRZ candidate zones, shaded XAB/BCD triangles, matched pattern labels, draggable X/A/B/C/D vertices + body drag).
- **Candle-snapped harmonic placement (2026-12-28)**: two tools, `harmonic_w` (X on bar high, wick sides alternate) and `harmonic_m` (X on bar low). Both drive the same stored `harmonic_xabcd` drawing. Placement is candle-index based, never free-price: the hovered/keyboard-selected candle is redrawn enlarged and recolored by `DrawingsPrimitive.setCandleHighlight({ index, bar })` (no band/lines — purely the candle glyph, theme PRZ color), and each point locks to that bar's high or low wick. Mouse clicks or `harmonicStep`/`harmonicCommit` (H/L, Shift+H/L = 5 bars, Space) place points; H/L held in `useHotkeys` accelerates (~180ms ramping to ~60ms per step). Works fully keyboard-only: press M or W, move, Space — the placement auto-starts when the tool arms, entering from the visible edge in the direction of travel (first L = leftmost visible candle, first H = most recent visible candle). After a keyboard action the mouse only takes the cursor back after moving ≥48px (`MOUSE_TAKEOVER_PX`), so jitter never steals it; a big move hands control back instantly. Ratio labels emphasize the live leg: the ratio touching the point being placed renders at 19px in the PRZ color; locked ratios settle at 13px dimmed (placing D shows CD/BC and AD/XA live together). The old free-price placement and the in-placement PRZ candidate bands/right-edge labels are gone (matched-pattern badge on committed drawings remains). All colors are theme-derived and re-tint on theme change; a per-drawing `Drawing.style` override still beats the theme.
- **Harmonic placement animations (2026-12-28)**: `DrawingsPrimitive` owns a small rAF-driven animation state (`noteHarmonicAnim` in `setPending`, `drive()`/`animActive()`; honors `prefers-reduced-motion`): the point being placed slides to the cursor candle (~220ms ease-out, horizontal only, via fractional `Projector.xOfLogical`), the live ratio label does one smooth size swell (~500ms, no opacity flashing) on value change, a freshly locked label boops out (~600ms ease-out-back: 26px, letter-spacing 5px, PRZ color/chip → settles to 13px locked) — `lockKey` holds the diagonal keys ('XB'|'AC'|'BD|XD') so the flourish fires on the right label — and `celebrateDrawing(id)` plays a whole-shape lock-in (~750ms: vertices push outward from the centroid, legs thicken ~2.4x, all settle back). The candle highlight itself animates in (~160ms: thickness 1→1.5x, alpha → 0.95) in the harmonic pop color. `frame.anim` (`HarmonicAnim` in drawDrawing) carries the timestamps; node tests run with animations settled.
- **Harmonic pop color**: `harmonicPopColor(palette)` in `palettes.ts` derives the harmonic stroke/fill/highlight color by rotating the accent's hue to maximize distance from the accent and both candle colors, with chroma pushed up (light themes get a deeper lightness). Theme-derived, re-tints live; `Drawing.style` overrides still beat it.
- **Nothing snaps (AGENTS.md invariant 8)**: every visible change fades. Implemented: `PlacementFx` (`src/chart/placementFx.ts`) breathes a subtle accent gradient across the chart background on every locked placement point (controller dispatches `plotter:placement-pulse`, `final: true` on the last point = stronger/slower, gradient angle cycles 60°/180° per point); the live ratio label color eases label→PRZ→label over 600ms with NO size change; the lock chip is translucent (0.3 alpha fading); the preview point chase-starts from its current animated position so fast candle hops glide; the candle highlight grows in. Defaults are thin: all drawing strokes 1px, indicator lines 1px (`IndicatorManager.line` default).
- **Theming**: drawings default to the active palette's derived colors. The SelectionBar exposes TradingView-style overrides — Line/Fill/Text swatches (fixed palette + "A" = follow theme), fill opacity, line width, Reset. Overrides live on `Drawing.style`, are undoable, persisted, and re-validated by `parseDrawingStyle`.
- Axis lines use one-click placement, one handle, and axis-locked body drag: horizontal changes price only; vertical changes time only.
- **TradingView placement workflow**: finishing any drawing automatically selects it and returns to `select` mode so it can be moved immediately. Hovering any drawing lights up its anchor handles. Capture-phase `pointerdown` ensures drawing clicks beat Lightweight Charts' drag handler.
- **Editing**: undo/redo (`HISTORY_LIMIT = 100`), copy/cut/paste (offset 10 bars rightward per paste), duplicate, floating `SelectionBar` when a drawing is selected.
- **Not started**: editing custom fib levels, drawing color/style picker, multi-select.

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
- `fib_retracement`: 2 anchors, `levels` (defaults `[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]`)
- `fib_timezone`: 2 anchors. Vertical lines at `FIB_TIMEZONE_STEPS` (`[0, 1, 2, 3, 5, 8, 13, 21, ...]`) along the signed bar interval, plus dashed baseline between anchors 0 and 1.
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
| `Alt+M` | Measure |
| `W` | Harmonic XABCD — W shape (X on bar high) |
| `M` | Harmonic XABCD — M shape (X on bar low) |
| `H` / `L` / `←` / `→` | Harmonic mode: move candle cursor (hold to accelerate) |
| `Shift+H` / `Shift+L` | Harmonic mode: jump 5 candles |
| `Space` | Harmonic mode: lock the point at the cursor candle |
| `V` | Select tool |
| `Esc` | Cancel placement/drag, back to select |
| `Alt+G` / `G` | Toggle magnet |
| `Mod+L` | Toggle watchlist |
| `Ctrl+M` | Toggle all moving averages (SMA + EMA) on the main chart — works in any tool mode |
| `Ctrl+B` | Toggle Bollinger Bands on the main chart — works in any tool mode |
| `Ctrl+,` | Toggle settings for the focused (or hovered) pane — replaces the old lone-Ctrl tap |
| `1`–`6` | Timeframe slot (1m, 5m, 15m, 1h, 4h, 1D — toolbar order; bonds stay on 1D) |
| `Shift+T` | Next color theme |
| `Mod+Z` | Undo |
| `Mod+Shift+Z` / `Ctrl+Y` | Redo |
| `Mod+C` / `Mod+X` / `Mod+V` | Copy / Cut / Paste drawing |
| `Shift+D` | Duplicate selected drawing |
| `Delete` / `Backspace` | Delete selected drawing |

- One window-level listener (`useHotkeys.ts`). Bindings are data in `DEFAULT_KEYMAP`.
- Lower indicator panes animate by one motion, one speed (see the `web-motion` skill): `IndicatorManager` reuses pane elements across updates, so a toggle tweens only the toggled pane's stretch factor (0.01 ↔ 0.65, ~200ms ease-in-out via rAF) while siblings ride along in step. New panes are `moveTo`-ordered after their series attach; the first render places panes at full size with no animation; re-toggling mid-collapse restores and re-expands the same pane; honors `prefers-reduced-motion`.
- **lightweight-charts gotcha: empty panes are silently PRUNED on every relayout** unless created via `addPane(true)` (preserveEmptyPane). Series recreation transiently empties reused panes — without the flag the library deletes them and cached `IPaneApi` references go stale (`paneIndex()` returns -1, later `addSeries`/`moveTo` assert). Also: `moveTo` asserts against the widget list, so move panes only after their series exist.
- `Alt` chords match by physical `event.code` (`KeyT`, `KeyF`, `KeyM`) so macOS `Option` symbols work identically.
- Bare `W`/`M`/`T` arm harmonic/trend tools; bare `H`/`L` are harmonic candle motion (inert outside harmonic placement, so they never shadow other uses).
- Keys typed into inputs, textareas, selects, and contenteditable elements are ignored. Edit commands with nothing to do (no selection / empty clipboard) or active text selection leave the event to the browser.
- Sizes: magnet snap radius 8px (`SNAP_RADIUS_PX`), handle grab radius 12px, line tolerance 6px (`HIT_TOLERANCE_PX`).
