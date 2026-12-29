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

## Current Panel: Flatten Transition
Wired into `src/chart/ChartCanvas.tsx` (`startFlattenRun`, `readFlattenTuning()` per rAF):
- `speed` — delta-time playback multiplier (0.25×–3×) integrated per frame so speed changes mid-flight never jump scale/opacity.
- `peakScale` — peak `scaleY` thickness at the flattened line (0.01–0.3).
- `peakOpacity` — plot opacity at the line (0–1).
- `fadePower` — front-load power of the opacity fade (`<1` drops opacity harder/faster early).
- `grayscale` / `blur` — peak grayscale amount (0–1) and Gaussian blur px (0–12) on plot canvases, ramped by flatten depth so they reach full slider value at the line and settle cleanly back to zero.
- `axisOutPoint` / `axisInStart` — fraction of squash where axis numbers finish disappearing, and fraction of expand where they start returning (labels never move; opacity only).
- `gutterRelax` — share of expand spent easing `minimumWidth` back down to natural gutter width.
- `loop` toggle + `Replay flatten` action (`flatten.preview`) — loop repeats with a 420ms rest beat so you can see the resting state between cycles; stopping loop lets the in-flight cycle finish cleanly to expanded rest instead of snapping.
