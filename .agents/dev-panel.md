# Developer Tuning Panel (`src/devtools/`)

A floating, draggable, collapsible console window for dialing in animation/visual values live (sliders, color pickers, toggles) without prompt back-and-forth.

## Kev's Rule: Load Only When Asked
- **Default: do NOT create or show a developer panel.** Only load/populate one when Kev explicitly asks for a tuning panel / sliders / pickers for what we're building ("I want a slider for X, color picker for Y").
- When Kev asks for one, point `ACTIVE_DEV_PANEL` in `src/devtools/activeDevPanel.ts` at the new spec (set it back to `null` when a panel is no longer requested).
- `Ctrl+Shift+D` toggles the floating window open/hidden without unloading its spec or losing values. Closing/hiding the window automatically switches off a `loop` preview toggle.

## Files
- `src/devtools/devPanelStore.ts` — Zustand store (`spec`, `open`, `collapsed`, `pos`, `values`), `loadSpec` (same `spec.id` merges values across Vite HMR so Kev never loses dialed settings; new `id` resets defaults and opens), `readNumber` bounds-guarded reader, and the imperative command registry `registerDevAction` / `runDevAction`.
- `src/devtools/DeveloperPanel.tsx` — Tactile-80s floating window (`.pl-console`, `.pl-fader`, `.pl-key`, `.pl-lamp`, `.pl-enter-pop` with `data-open`). Outer shell owns drag position via imperative `translate3d` on `pointermove` (no React re-render per move); inner housing owns open/close transform; body collapse uses WAAPI height+opacity in `useLayoutEffect` with `--m-calm`/`--m-feather` and `prefers-reduced-motion` support.
- `src/devtools/flattenTuning.ts` — `FLATTEN_DEV_SPEC` + `FLATTEN_TUNING_DEFAULTS` + `readFlattenTuning()` for the flatten-transition panel.
- `src/devtools/activeDevPanel.ts` — single active spec pointer.

## Adding a New Panel for a Prompt (shadow angle, text shadow, letter spacing, colors, etc.)
1. Define a `DevPanelSpec` (`fields` + optional `actions`):
   - `{ kind: 'slider', key, label, min, max, step, default, unit?, group? }` — renders a `.pl-fader` with `tabular-nums` phosphor readout; double-click resets its default.
   - `{ kind: 'color', key, label, default, group? }` — hex color picker swatch + readout (use for backgrounds, text-shadow color, glow, borders).
   - `{ kind: 'toggle', key, label, default, group? }` — latched `.pl-key` with `.pl-lamp` (`loop` toggles are a good use).
   - `group` labels group related controls into divider-separated bays in declaration order.
2. Set `ACTIVE_DEV_PANEL` in `activeDevPanel.ts` to that spec.
3. Wire `key`s to the target visual **imperatively**:
   - rAF loops: call a `readXxxTuning()` helper reading `useDevPanelStore.getState().values` once per frame (fall back to defaults via `readNumber` with finite + min/max bounds so bad input can never NaN a canvas).
   - WAAPI/CSS effects: update custom properties (`el.style.setProperty('--x', ...)`) or cancel/re-start cleanly, respecting `prefers-reduced-motion` and Nothing Snaps (never snap position/speed mid-flight — integrate `progressMs += dt * speed` rather than multiplying absolute elapsed by `speed`).
4. Add momentary command buttons via `spec.actions` (`{ id, label }`) and register handlers with `registerDevAction(id, fn)` (return cleanup on unmount). Include a Replay action and/or a `loop` boolean toggle so Kev can watch the animation repeat while dragging sliders — never restart an animation on every slider input tick.
5. Keep all values non-persisted in workspace storage (this is session tuning state; persist nothing to `WorkspaceRepository`).

## Locked Flatten Values (flatten dev panel removed)
Kev dialed the flatten transition on the panel, locked his values, and asked for the flatten panel to be removed:
`src/devtools/flattenTuning.ts` exports `FLATTEN_TUNING_DEFAULTS` (`speed 1.2`, `peakScale 0.095`, `peakOpacity 0.83`, `fadePower 0.9`, `grayscale 0.8`, `blur 5.5`, `gutterRelax 0.4`) consumed directly by `startFlattenRun` in `ChartCanvas.tsx` — no store read per frame, no panel.

## Locked Bleed & Button Values (dev panel unloaded — `ACTIVE_DEV_PANEL = null`)
Kev locked his dialed sliders and removed this panel; `src/devtools/bleedButtonTuning.ts` now holds pure constants with NO Zustand reads:
- `LOCKED_BLEED_PARAMS` (`durationMs 600`, `travelRatio 0.05`, `popScale 1.7`, `endScale 2.3`, `startOpacity 0.49`, 3 trails @ 38ms spacing / 0.55 opacity falloff, etc.) + per-theme `bleedThemeColors(palette)` — label color is `palette.accent` mixed 26% toward `palette.text` (same hue family as the button glow, never the poppy +180° complementary yellow), glow uses `palette.accent`. Changing theme changes label colors automatically.
- `LOCKED_BUTTON_PARAMS` (`liftPx 1.75`, `activeScale 0.9`, `trackPx 2.75`, `inMs 400`, `outMs 480`, `glowAlpha 1`, `glowBlurPx 29`, `glowColor #f8e45c`). Applied once per bank before paint by `useInterlockBank` via `applyBankTuningVars`.
- **Glow containment** (`src/index.css` `.pl-key-bank[data-interlock]`): bank gets `position: relative; isolation: isolate; overflow: hidden` so outer glow never bleeds outside the bank container; sibling keys have `z-index: 2` with opaque faces and the selected key `z-index: 1` so the glow paints *underneath* left/right neighbors and never washes over them, plus an inner inset glow keeps the keycap itself luminous.
