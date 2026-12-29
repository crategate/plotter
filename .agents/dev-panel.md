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

## Current Panel: Timeframe Bleed & Buttons (`BLEED_BUTTON_SPEC` in `src/devtools/bleedButtonTuning.ts`)
Loaded via `ACTIVE_DEV_PANEL` in `activeDevPanel.ts` because Kev explicitly asked to dial the falling timeframe labels and bank buttons. Keys are prefixed `bleed*` / `btn*` so they can never collide with locked flatten keys.
- **Falling label (`TimeframeBleed.tsx` + parameterized `timeframeBleedPlan.ts`)**: `readBleedTuning()` is called per spawn, so every new label/trail immediately uses current sliders. Controls: fall duration, travel %, pop share, pop/end scale, start opacity, letter spacing (em), glow blur & strength, drop-shadow offset Y & blur, trail copy count / delay / opacity falloff (delayed copies use base `opacity: 0` + `fill: 'forwards'` so they are invisible at the button until their delay elapses — never stack bright ghosts), label color + glow color pickers. Action `bleed.replay` spawns a label on the current timeframe without clicking a slot.
- **Interlock banks — timeframe slots AND drawing tools (`src/ui/bankMotion.ts`, `interlock.ts`, `index.css`)**: selected bank keys sit **up** (`translateY(-var(--_bank-lift)) scale(var(--_bank-active-scale))` — fixed-width keycaps `w-11`/`w-20` + `min-w-0` so letter-spacing bloom NEVER changes bank width) with a light-tinted glow/inverted shadow. Click-IN and click-OUT run WAAPI transform + letter-spacing bloom frames from the key's *current* computed Y/tracking and land on exact CSS resting values with no `fill` (`DESIGN.md` [M7]/[M8]). `recoilBank` still kicks siblings but excludes both IN and OUT keys so animations never stack on one element. Sliders: `btnLiftPx`, `btnScale` (0.975 resting active scale — key sits slightly smaller/closer-detent without changing layout width), `btnTrackPx`, `btnInMs`, `btnOutMs`, `btnGlowAlpha`, `btnGlowBlur`, `btnGlowColor` color picker — CSS vars apply live to selected keys via `useInterlockBank`'s store subscription. Action `buttons.replay` animates a switch preview on all banks without changing the chart.
- **Axis-number dissolve on flatten (`ChartCanvas.tsx`)**: plot canvases apply Kev's locked grayscale/blur/opacity/scaleY. Axis labels animate `opacity` + `blur` on their **stable host `<div>`** (never the repainted canvas) using `axisLabelState`: old labels fade+blur to `(opacity 0, blur = peakBlur)` and new labels emerge from that exact state — continuous across the swap, never deleting/repopping, never exposing a full-opacity repainted frame.
