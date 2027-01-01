# Plotter Design Contract (Agentic Design System)

**Binding on every UI change** — new features, bug fixes, refactors, debugging polish, overlays, buttons, drawers, cards, settings panels, and any future Tauri shell. This is Plotter's design **language** and source of truth. External design skills are advisory lenses; none of them may override this file or `src/styles/tokens.css`.

Related files:
- Tokens & reusable primitives: `src/styles/tokens.css` (imported by `src/index.css`)
- Palette data & `--pl-*` writer: `src/theme/palettes.ts` (`applyChromeVars(target, palette)`)
- Theme tween loop (canvas + DOM on one clock): `src/chart/ChartCanvas.tsx` (`applyTheme`)
- FLIP helper: `src/ui/flip.ts` (`playFlip`, `flipDelta`)
- Mechanical cam-bank interlock: `src/ui/interlock.ts` (`recoilBank`, `recoilPlan`, `useInterlockBank`)
- Popover entrance exemplar: `src/ui/usePopEntrance.ts`
- Automated ban guard: `src/theme/designContract.test.ts` (runs in `pnpm test`)

Rule IDs in brackets (`[C1]`, `[M4]`) are citable contract clauses — `improve-ui` and human reviews cite them as the "Contract" proof.

---

## 0. Non-negotiable process rules

1. **[P1] Never trust the first idea for motion or visual systems.** Before writing non-trivial animation, layout-transition, or token code, stop and think past the first working snippet. Trace the failure modes explicitly: What paints on frame 1? What happens on a rapid toggle mid-flight? What happens on unmount/cleanup? Does overshoot cause overflow/scrollbars or flash? Does `fill` leave a residual transform overriding hover?
2. **[P2] Read at least two independent references for unfamiliar browser mechanisms.** One blog post or one MDN snippet is not enough. Cross-check MDN / CSSWG spec or Chrome web.dev guidance against a second practitioner source (e.g. Josh Comeau, web-platform-tests, Emil Kowalski's field notes) and against Plotter's own verified lessons in the `flip-motion` and `web-motion` skills.
3. **[P3] Verification bar.** `pnpm typecheck` and `pnpm test` are necessary, never sufficient for motion. Visual/interactive motion must be checked in a real or headless browser (mid-transition freeze via WAAPI `anim.pause(); anim.currentTime = ...`, computed-style checks across frames, or screenshots). Never open GUI test windows on Kev's current Sway workspace — use headless Chrome against a separate preview port (Kev's dev server owns 5201), never `pkill` or restart it.
4. **[P4] Minimal, non-bloated diffs.** Reuse tokens, primitives, and existing tested components before inventing new abstractions. No animation libraries (GSAP, Motion/Framer) without Kev's explicit approval — CSS `linear()`, `@starting-style`/`allow-discrete`, WAAPI, and FLIP already cover Plotter's needs. Check `package.json` before any dependency.

---

## 1. Visual personality — Tactile 80s Console & anti-slop stance

Plotter's design language is **Tactile 80s** (internal name: **Tactile Console** — spelled *tactile*, touch/physical, never "tactical" clip-art): the physical instrument feel of an **80s nuclear reactor control board** (backlit legend pushbuttons, jeweled indicator lamps, linear faders), an **8-track / cassette mechanical transport bank** (interlocked piano keys on a shared cam bar), and a **1984–85 Nissan 300ZX Z31 digital instrument cluster** (phosphor readouts and segmented bar-graph meters over an anodized, non-reflective console plate). Mode: **Operate** (dense, keyboard-first, high signal-to-noise). Full material recipes, research citations, and the abstraction→CSS translator live in **§8** — they are normative.

What this means in practice:
- **Physical keycaps with real depth, never flat iPad slabs.** Primary controls use `.pl-key` (moulded gradient face, top specular bevel, bottom occlusion bevel, hard 2px contact drop shadow) sitting inside recessed socket housings (`.pl-key-bank`). Pressing/latching **sinks the keycap 2px into its socket (`translateY(2px)`) and collapses the contact shadow** — never the touch-screen trick of merely shrinking a flat tile (`scale(0.97)`). `.pl-btn` is kept only for simple utility buttons where socket keycaps would be noise; prefer `.pl-key` in chrome.
- **Linked mechanical controls, not isolated touchscreen events.** Mutually exclusive mode buttons (drawing tools, timeframes) behave like piano keys on a shared cam bar: one latches down and lights its backlit legend, the others pop up, and the neighboring keys get a tiny, damped cam-bar recoil (`useInterlockBank` / `recoilBank`, see `[M7]`). Independent toggles (Log, Magnet, Watchlist) behave like backlit reactor pilot switches — latched cap + lit lens + steady indicator lamp.
- **Gradient atmosphere under crisp data.** Chrome housings use `.pl-console` (`--console-grad` + subtle accent `--console-sheen`); chart panes carry a bottom-to-top theme-accent phosphor floor (`paneSurfaceGradient`) with candles and `palette.grid` hairlines drawn crisply on top. Gradients follow `--pl-*` so all 17 palettes (including light Latte/Solarized) keep their own identity.
- **Crisp instrument radii & hairlines.** `--r-tight` (3px) on keycaps/controls, `--r-soft` (6px) on banks/floating panels/cards, `rounded-pill` only for true pills. 1px theme-tinted borders (`border-line`) plus machined socket shadows encode grouping.
- **Typographic precision.** Prices, % changes, counts, and gauge readouts use `tabular-nums`. Latched backlit legends glow softly via `text-shadow` (phosphor), never blink.
- **One clear accent voice per view.** `--accent` leads; `--pl-warn` (warm amber from palette `warn`) is the secondary instrument/phosphor warning color; `bull`/`bear` are reserved for market up/down data. Don't paint random chrome red/green or rainbow-badge everything.

Explicit anti-slop rejects (from Anthropic's `frontend-design` calibration + Impeccable's craft floor):
- The SaaS-card kit: every section chopped into identical rounded cards with one border-radius and a uniform gray shadow (`shadow-md`). Group with layout/dividers first, cards second.
- Generic AI palettes: cream + serif + terracotta; purple/indigo gradient washes on dark; acid-green-on-black default techbro; random blue-to-purple hero gradients.
- Decorative template chrome: tracked-out ALL-CAPS "eyebrow" labels above headings (`01 / OVERVIEW`), `WORD — fragment` em-dash labels, middle-dot meta strings, arrows `→` glued to button text, numbering non-sequential items. (Existing uppercase micro-labels on Watchlist column headers are functional table headers, not decorative eyebrows.)
- Emoji as icons, or mixing stroke weights/families of icons within one toolbar.

---

## 2. Tokens & theming

1. **[T1] Three-layer tokens.** Primitive (`--r-tight`, `--fs-body`) → semantic (`--surface-1`, `--ink`, `--accent`, bridged to `--pl-*`) → component (`--btn-bg`, `--elev-pop`). New UI consumes semantic tokens via Tailwind utilities or `var(--semantic)`. Palette hex/rgb values live **only** in `src/theme/palettes.ts` (and test fixtures).
2. **[T2] Themes own the whole UI, not just the canvas.** `--pl-*` vars on `<html>` are written from the active `ChartPalette` and tweened over 350ms by ChartCanvas's `mixPalettes` rAF loop (the same clock that drives candles/grid/indicators). Therefore toolbar buttons, watchlist, menus, dialogs, scrollbars (`color-scheme`), inputs, and badges automatically follow Gruvbox, Latte, Solarized Light, Neon Void, etc. **Never** hardcode dark chrome hexes (`#1e222d`, `#131722`) or dark-only neutrals in components — that breaks light palettes.
3. **[T3] Tints with `color-mix`, not gray alpha washes.** For accent fills, soft borders, or hover rings, mix in `oklab` (perceptually clean, no muddy midpoints): `color-mix(in oklab, var(--accent) 16%, transparent)`. Raw `rgb(0 0 0 / .1)` shadow tints are banned; use `shadow-elev` / `shadow-pop` or mix from `--surface-0`.
4. **[T4] Theme-picker swatches are the one hex exception.** `ThemeMenu` / `ThemeGallery` may paint inline `style={{ background: palette.bg }}` to *preview a candidate palette's own colors*. That is data display, not UI chrome styling.

---

## 3. Tailwind default bans (enforced)

**Banned everywhere in `.tsx` classes** (enforced by `src/theme/designContract.test.ts` AND neutralized at compile time by `--color-*: initial`, `--radius-*: initial`, `--shadow-*: initial`, `--ease-*: initial` in `tokens.css` `@theme`, so banned classes don't even generate CSS):

| Banned | Replacement |
| :--- | :--- |
| All Tailwind named color utilities: `bg-slate-900`, `text-zinc-400`, `border-blue-500`, `bg-red-500`, `bg-white`, `text-black`, etc. (every `slate/gray/zinc/neutral/stone/*color-50..950/white/black` family) | `bg-canvas`, `bg-panel`, `bg-raised`, `text-ink`, `text-dim`, `border-line`, `bg-accent`, `text-accent`, `bg-accent-soft`, `border-accent-line`, `text-bull`, `text-bear` (or arbitrary `bg-[var(--pl-*)]` for a specific semantic bridge var like `--pl-up-soft`) |
| Default radii: `rounded`, `rounded-sm`, `rounded-md`, `rounded-lg`, `rounded-xl`, `rounded-2xl`, `rounded-3xl`, `rounded-none`, `rounded-full` | `rounded-tight` (3px), `rounded-soft` (6px), `rounded-pill` |
| Default shadows: `shadow`, `shadow-sm`, `shadow-md`, `shadow-lg`, `shadow-xl`, `shadow-2xl` | `shadow-elev` (resting panel/popover), `shadow-pop` (floating elevated menu/dialog) |
| Default easing classes: `ease-in`, `ease-out`, `ease-in-out`, `ease-linear` (also never write bare `linear` or `ease-in-out` CSS keywords) | Motion via CSS token rules using `--m-pop` / `--m-soft` / `--m-calm` / `--m-feather` / `--m-inhale` (all `linear()`) |
| `--m-glow` / `--d-glow-in` (700ms; `--d-glow-out` 380ms on exit) | Phosphor warm-and-settle: gentle ignition, warm mid bloom, long velvet tail. Monotonic (safe on opacity). Pane-focus gutter tint | `var(--d-glow-in)` / `var(--d-glow-out)` |
| `transition-all` / CSS `transition: all` | Explicit `transition-property` list (`opacity`, `transform`, `background-color`, `border-color`, etc.) — `all` animates accidental layout props |
| Hardcoded `text-[10px]`, `text-[11px]`, static `text-xs`/`text-sm` for new type | Fluid type role utilities: `text-micro` (10→11px), `text-caption` (11→12px), `text-body` (12→13px), `text-title` (13→15px), `text-display` (18→24px, hero/modal titles only) |
| Hardcoded hex in class strings (`bg-[#1e222d]`) or inline `style={{ color: '#d1d4dc' }}` | Semantic token (`bg-panel`, `text-ink`). Inline `style` is reserved for genuinely dynamic runtime values (swatch data, transforms, dynamic width) |

Also banned: adding icons or UI packages silently, using raw `<svg>` emoji substitutes when a clean icon exists, and default native focus outlines left unstyled on custom dark surfaces (use `box-shadow: var(--focus-ring)` or `outline` from `--accent` with `:focus-visible` — never remove focus indication entirely).

---

## 4. Fluid typography, spacing & intrinsic responsiveness

1. **[F1] Fluid only where it makes sense.** Font sizes and macro breathing room scale **continuously** with `clamp(min, intercept-rem + slope-vw, max)` between a 1024px and 1920px viewport — no breakpoint jumps where a panel suddenly snaps from 12px to 14px. Preferred values always contain a `rem` term alongside `vw` so browser text zoom still works (pure `vw` font sizes are banned).
2. **[F2] What must stay fixed:** control heights (`--control-h` 26px), minimum hit geometry (`--hit-min` 24px), 4px base spacing rhythm (`--s-1..4`), icon sizes (12/14px), 1px hairline borders, and chart geometry/paddings. Muscle memory and crosshair/chart alignment depend on stable control geometry. Fluid macro spacing uses `--sp-panel`, `--sp-stack`, `--sp-gutter`; fixed local gaps use `gap-1`, `gap-2` (`--s-*` scale).
3. **[R1] Components respond to their container, not the window.** Reusable cards, widgets, stat tiles, and settings blocks use **CSS container queries**, not viewport `@media` rules. Use `.pl-widget` (already provides `container-type: inline-size; container-name: widget`, theme surface, fluid padding, and `@container widget` grid breakpoints at 260px / 420px for `.pl-widget-grid`) or define your own named `container-type: inline-size` root + `@container name (...)` rules. Tailwind's `@container` class + `@md:` variants are also valid.
   - **Sharp edge:** `container-type: inline-size` applies inline-size containment. Give the container a definite width slot (grid/flex track, `w-full`, or explicit `w-*`); putting it on an auto-width shrink-to-fit element can collapse its width to zero.
   - Reserve viewport `@media` breakpoints for the **app shell** (watchlist docked vs overlay, toolbar overflow) — never for the internal layout of a reusable card/widget.

---

## 5. Motion language — `linear()` physics, never robotic or blinking

1. **[M1] `linear(...)` function, never bare `linear` keyword.** All UI CSS timing uses our `linear(...)` token curves (sampled from damped spring physics or analytic curves) in `tokens.css`:
   | Token | Personality | Use for | Paired duration |
   | :--- | :--- | :--- | :--- |
   | `--m-pop` / `--d-pop` (345ms) | 5.4% spring overshoot, one soft rebound | Small press/release bounce, toggles, pill activation, badge pop | `var(--d-pop)` |
   | `--m-soft` / `--d-soft` (293ms) | 1.5% barely-there overshoot | Popovers, dropdowns, floating menu entrances | `var(--d-soft)` |
   | `--m-calm` / `--d-calm` (264ms) | Zero-overshoot damped S-curve | Drawers, panels, layout position/size FLIP, reversible toggles | `var(--d-calm)` |
   | `--m-feather` / `--d-feather` (180ms) | Monotonic log-style deceleration (never >1) | Opacity fades, color/border/background transitions | `var(--d-feather)` |
   | `--m-inhale` / `--d-inhale` (170ms) | Accelerating exit (gathers then leaves briskly) | Exit opacity/translate timing (exits shorter & faster than entrances) | `var(--d-inhale)` |
   Never default to a generic `ease-in-out`/`cubic-bezier(0.42,0,0.58,1)` first-idea curve — give each recurring motion a named `linear()` personality in `tokens.css` (strictly monotonic `<1` for opacity; M2). `tokens.css` defines `cubic-bezier` fallbacks in `:root` and upgrades every `--m-*` token to `linear(...)` inside `@supports (animation-timing-function: linear(0, 1))`. Never sprinkle raw `cubic-bezier(...)` or hand-written `linear(...)` strings in components — if 80% of uses can't share tokens, propose a new shared token in `tokens.css` instead.
2. **[M2] Overshoot ONLY on transform — never on opacity, color, or glow.** `linear()` values >1 multiply distance. On `opacity` (or `filter` brightness) an overshoot pushes alpha >1, clamps flat, then dips back below 1 — a visible **blink/strobe**. Pair `--m-soft`/`--m-pop` on `transform` with `--m-feather` on `opacity`. Example of correct separation: `usePopEntrance.ts` (two WAAPI animations or CSS per-property easings). Also: never let width overshoot — `--m-calm` on layout width avoids horizontal scrollbar bounce.
3. **[M3] Reversals & interruptions.** CSS transitions retarget from current position mid-flight, but the CSS spec's *reversing-shortening factor* scales interrupted durations — on a loose `linear()` spring a rapid mid-flight reversal can look twitchy. Consequences:
   - Rapidly reversible UI (drawers, collapse toggles hit repeatedly) uses low/no-overshoot `--m-calm`, not bouncy `--m-pop`.
   - Use **CSS transitions** (or WAAPI with proper cancel cleanup) for reversible state — never CSS `@keyframes` on dynamic panels: keyframes restart from 0 on reversal, causing a snap/jump.
   - JS rAF canvas tweens keep `MOTION.*.ease` from `src/chart/motion.ts` (`tokens.css` owns DOM CSS vars; never write inline `--m-*` on `<html>` that clobbers tokens.css).
4. **[M4] Eye comfort & frequency budget (prevents stutter/seizure feel).**
   - Hotkey-spammed or high-frequency actions (symbol stepping, timeframe switching, keyboard theme cycling, rapid list navigation — things done tens to hundreds of times/day) get **instant state or ≤120ms color/opacity-only feedback**. Never play geometry bounce, stagger, or scale entrances on hotkey navigation. Keep the user in control of tempo.
   - Button press feedback: `scale(0.97)` for ~100–160ms (`--d-press`). Never `scale(0)` origins — enter from `scale(0.975–0.985)` + `opacity: 0`, and anchor popovers from their trigger side (`transform-origin` toward the trigger, not center; modals are the center-origin exception).
   - UI entrances finish under ~300ms; exits faster (~170ms). Only modal/large drawer sweeps may approach 350ms.
   - No infinite looping decorative animations on chrome, no auto-playing flashes, no layout-thrashing animations of `top`/`left`/`margin`. Prefer compositor `transform` + `opacity`. `will-change: transform` only while actively animating (or tiny fixed chrome buttons), never on long virtual lists.
     - **Narrow carve-out — `.pl-glare` ambient lens sheen (explicit opt-in):** permitted ONLY on at most 1–2 small status/notification tiles at a time (never toolbars, buttons, keycaps, lamps, or general chrome). Sweeps a transform-only `::after` sheen over 28% of a 10s cycle (~2.8s travel, ~7.2s parked fully off-card) with `--m-calm`; never touches host width/scale/position, and is fully off (`animation: none`) under `prefers-reduced-motion`.
5. **[M5] Reduced motion.** `tokens.css` already collapses `--d-*` tokens to `1ms` (1ms still fires `transitionend` reliably; 0ms CSS durations can skip transition events) and neutralizes spring overshoot and `.pl-btn`/`.pl-enter-*` transforms under `@media (prefers-reduced-motion: reduce)`. Any new motion must honor it too: CSS via the shared tokens/transform-none pattern; WAAPI via `duration: reduced ? 0 : ...` (WAAPI duration 0 still resolves `animation.finished`, keeping mount state machines working — never branch logic to skip unmount).
6. **[M6] Nothing Snaps (Invariant 8).** Every visible value change transitions — color, size, opacity, position. Never swap a class without a matching `transition` on the property being changed. Because CSS `background-image` gradient strings do not interpolate on their own, Plotter registers numeric custom properties with `@property` (`.pl-key` / `.pl-lamp` transition `--_lens` from `0` to `1` and re-evaluate `color-mix` inside the gradient every frame) — never swap a lit/unlit gradient background without `--_lens` or an equivalent crossfade.
7. **[M7] Cam-bar recoil safety envelope.** Sympathetic sibling motion (`recoilBank` in `src/ui/interlock.ts`) obeys hard bounds so it feels like a machined cam kick, never a rattle or seizure trigger: adjacent keys move **≤1.15px** `translateY` (decaying to a 0.22× whisper floor with distance), wave propagates at **8ms per key index**, easing is the `--m-cam` `linear()` spring with `--d-recoil` (190ms); the **source key is excluded** (its own CSS latch transition owns its transform — never run a WAAPI `transform` animation on top of a CSS `translateY` latch target or they hand off with a jump); in-flight recoil on a key is **cancelled and replaced, never layered** (WeakMap registry, so rapid key/hotkey repeat never accumulates into violent shaking); animation touches **`transform` only (never opacity)**, omits `fill` so natural resting transform wins on finish, and returns `[]` under `prefers-reduced-motion`. `useInterlockBank(ref, value)` skips initial mount and fires identically on pointer clicks and keyboard hotkeys (the physical cam bar moves either way).
8. **[M8] ZERO BLINK, FLASH, STUTTER, OR DOUBLE-PLAY — EVER (unless Kev explicitly asks).** Kev's standing rule (2026-12-29): he never wants to see a flash, blink, stutter, or a feedback animation repeating/playing twice. Feedback (hover, focus, pane-focus gutter tint, selection glow) is ONE monotonic glide from the current value to its resting target (e.g. focus makes a background **get lighter and stay lighter** — never `1 → 0.55 → 1` pulses, never WAAPI `opacity: 1` starting frames that override a CSS 0→1 transition). Never layer two animations/transitions on the same visual property of the same element. Throttle `minimumWidth` `applyOptions` updates, and animate axis `opacity`/`filter` on **axis label `<canvas>` elements only** — never on the shared axis host wrapper, because `PaneSurfaceFx` mounts the active-focus `tint` background inside that host and fading the host would fade the focused gutter background. A swap's outgoing and incoming states must be continuous at the crossover (`opacity 0, blur B` at end of out == `opacity 0, blur B` at start of in) so nothing deletes and repops. Reduced-motion and cleanup paths land on the exact resting state without a transient identity frame.

---

## 6. Choreography — pick the right lane first (zero-improv recipes)

Animation bugs in Plotter historically came from two traps: (a) `{open && <div/>}` deleting the DOM before exit can run, and (b) pairing a layout width animation with a transform slide (two speeds). Choose exactly ONE lane below before writing code:

| Scenario | Required lane | Why / governing reference |
| :--- | :--- | :--- |
| **A. Enter/exit of popover, dropdown, card, non-chart overlay, or simple drawer that can stay mounted** | **CSS `@starting-style` + `transition-behavior: allow-discrete`** (`.pl-enter-pop` or `.pl-enter-panel`) | Zero React phase state machine, native browser exit keeps `display` until transition ends |
| **B. Native `<dialog>` or `popover` attribute element** | `transition: opacity ..., transform ..., display ... allow-discrete, overlay ... allow-discrete` + `@starting-style` on `:popover-open` / `[open]` | Top layer escapes parent `overflow: hidden` clipping; browser handles open/close pseudo-classes |
| **C. Chart-coupled drawer whose width resizes the chart canvas** (Watchlist pattern) | **Wrapper-slot WAAPI pattern** from `web-motion` skill (`Watchlist.tsx` reference): outer wrapper owns width, inner panel `absolute` clipped by wrapper `overflow-hidden`, phase machine `closed→opening→open→closing→closed`, `fill: 'forwards'` on close only | Layout property itself animates at ONE speed; chart reflows in lockstep with slot |
| **D. A→B position/size move** (list reorder, item moving between groups, layout reflow jump, shared-card morph between layouts) | **FLIP via `src/ui/flip.ts`** (`playFlip`), and load `flip-motion` skill | Measures First → commits DOM → measures real Last → Invert → Play pre-paint; lands on natural Last |
| **E. Multi-element sequence** (panel + contents, leaving row + siblings closing gap) | **`choreograph` skill** (adapted rules below) + FLIP on siblings | Order/overlap/stillness rules prevent queue-like robotic motion |

### Lane A — canonical copy-paste (preferred for new popovers/panels)

Keep the element mounted; toggle `data-open` only. Do **not** write `{open && ...}`:

```tsx
// Parent always renders the node; data-open drives enter AND exit.
<div className="pl-enter-pop rounded-soft border border-line bg-panel shadow-pop p-[var(--sp-panel)]" data-open={open}>
  …content…
</div>
```

`tokens.css` handles the rest: closed state is `display: none; opacity: 0; transform: var(--_travel); pointer-events: none`; `allow-discrete` delays `display: none` until exit finishes; `@starting-style` supplies the pre-paint frame-1 start state when opening from nothing. Per-property easing pairs `--m-feather` on opacity with `--m-soft`/`--m-calm` on transform. Exits read `--d-inhale`. No `useEffect`, no timeouts, no `onTransitionEnd` bookkeeping. (Pointer events are disabled on the closed/closing box so it never eats clicks mid-exit.)

### Lane C — non-negotiables (from `web-motion` skill)

Load the `web-motion` skill for any drawer collapse where canvas/layout reflows. Never animate `margin` as a slide; never pair wrapper width tween with panel translate tween. Read `Watchlist.tsx`'s phase machine as the working reference; preserve its cleanup `animation.cancel()` + `.catch(() => {})` on `animation.finished`.

### Lane D — FLIP rules (`flip-motion` skill is mandatory reading)

- **First:** measure `el.getBoundingClientRect()` *before* mutating state (store in a ref).
- **Last:** commit DOM change; measure real `getBoundingClientRect()` from the DOM — `playFlip` does this synchronously and never guesses margins or sibling heights.
- **Invert + Play:** call `playFlip(el, firstRect, { scale: false })` inside **`useLayoutEffect`** (never `useEffect`). `scale: false` for position-only moves where scaling text looks distorted; default scale for pure box morphs. Play uses `--m-calm` (monotonic — overshooting a whole layout box past its slot causes bounce-into-neighbor glitches).
- **No double animation:** never put a CSS `width`/`height` transition on an element that `playFlip` is animating.
- **Cleanup:** `playFlip` omits `fill` so natural Last styles apply cleanly on finish (no hover-transform override residue). Cancel prior running FLIP animations on rapid re-trigger.
- **Canvas / lightweight-charts range moves:** do not use DOM FLIP for chart viewport — use the verified synchronous-flush recipe in the `flip-motion` skill (`takeScreenshot(false, true)` flush + single eased rAF loop).

### Lane E — choreography budget (Emil's `choreograph`, adapted to Plotter)

- **One entrance per container.** If a drawer slides in, its rows are already there — never animate the panel entrance *and* stagger its children.
- **No stagger on keyboard/hotkey menus or frequently opened lists.** Stagger is for rare, mouse-driven reveals only. When warranted: 30–80ms steps, total stagger window under ~300ms, stagger only the first handful of items, order by importance (vary distance slightly — never metronome-uniform delays).
- **Exits are simultaneous and faster** than entrances — no reverse-staggering items out when a panel closes; user has already decided to leave.
- **Leaving items release layout immediately** so siblings close the gap *during* exit (FLIP siblings, or `position: absolute` on the exiting item at its current rect). Never leave a dead gap until exit finishes.
- **Interaction never blocks on choreography.** Everything visible is clickable immediately; interruptions resolve cleanly to the new target.

---

## 7. Design-system generators & skill routing (authority order)

**Authority order:** (1) Kev's request + `AGENTS.md` + this `DESIGN.md` + `src/styles/tokens.css` → (2) Plotter's existing tested patterns (`Watchlist`, `usePopEntrance`, `flip.ts`) → (3) skills as advisory lenses. When a skill's default advice conflicts with this contract (e.g. Emil's `ease-out` cubic-bezier defaults or `impeccable` craft-floor defaults), **this contract wins**.

| Task | Load / use | Role & guardrails |
| :--- | :--- | :--- |
| New UI surface or reshaping an existing one | **This `DESIGN.md` + `tokens.css`** as the design language. `impeccable` skill (already in `~/.agents/skills`, v4.8.0) as a **craft/audit/polish skill** — Operate mode | `impeccable` is **not** Plotter's design language. It auto-loads `DESIGN.md` via its context script; its "brief wins" rule means our tokens/bans/`linear()` curves govern. Do not run its `bolder`/`new-work` commands to invent a replacement visual world for Plotter |
| Anti-slop direction / aesthetic calibration | Anthropic `frontend-design` skill (already installed in `~/.agents/skills`, do not duplicate) | Great for the 5 AI-slop-cluster checklist and deliberate typography/color rationale. Follow its principles, not generic marketing-page hero patterns — Plotter is Operate, not Persuade |
| Any A→B DOM/canvas motion | `flip-motion` skill (bookshelf) | Mandatory FLIP discipline + lightweight-charts flush recipe |
| Drawers, mount/unmount WAAPI, width collapse | `web-motion` skill (bookshelf) | Wrapper-slot pattern, phase machine, `useLayoutEffect` WAAPI, `fill` discipline |
| Choreographing multiple moving parts | `choreograph` skill (bookshelf, Emil's condensed) | Cast Lead/Support/Decoration/Static, overlap vs sequence, exits faster. Ignore Motion-library API names (`AnimatePresence`, `layoutId`) — use our CSS/WAAPI/FLIP equivalents |
| Auditing or fixing existing motion | `improve-animations` skill (bookshelf, Emil's condensed) | Use its interruptibility, frequency, physical-origin, and `will-change` checks. **Override** its `cubic-bezier`/`ease-out` values with our `--m-*` `linear()` tokens |
| Color theory, OKLCH tints, palette design, contrast | `color-expert` skill (bookshelf condensed + full upstream snapshot on bookshelf `design-library/color-expert-full/`) | Build/verify palettes in `src/theme/palettes.ts` in OKLCH / `color-mix(in oklab)`. Check contrast in **every** light and dark `kind` (WCAG AA 4.5:1 body text, 3:1 large text & UI component boundaries/focus rings; APCA is a useful perceptual cross-check for light-on-dark polarity, **not** a WCAG replacement). All 17 palettes must stay legible after changes |
| UI design-drift audit / refactor plan | `improve-ui` skill (Ibelick, bookshelf condensed) | Read-only audit against `DESIGN.md` rule IDs (`[T1]`, `[M2]` etc. are ready-made contract citations) and `tokens.css`. Never edits product source; writes plans only when Kev asks/selects |
| React code health audit plan | `improve-react` skill (Million Co, bookshelf condensed) + `vercel-react-best-practices` (already installed) | Read-only; runs `react-doctor` only when Kev asks for a React audit (npx fetch side-effect; never `--fix` during audit). Global `AGENTS.md` overrides its subagent fanout: primary audits itself, no parallel subagents, and Plotter Invariant 1 (no React re-render on pointermove) is supreme |
| Performance / WCAG / web quality audit | `web-quality-audit` skill (Addy Osmani, bookshelf condensed) | Run Lighthouse against production `pnpm build && pnpm preview` on a spare port (never Vite dev server — unminified modules skew metrics, and port 5201 may be Kev's live dev server). Lighthouse CWV ≠ canvas FPS — canvas hot paths are governed by `AGENTS.md` Invariant 1 |
| Icons | `better-icons` skill (Better Auth, bookshelf) | Fetch via `npx -y better-icons` (do **not** global `npm install -g`). Standardize Plotter chrome on **`lucide`** (crisp geometric stroke matching hairline instrument aesthetic), inline SVG using `currentColor` so icons inherit `text-ink`/`text-accent`/`text-dim` automatically, fixed 12/14px size, consistent stroke width, never hardcoded hex fills, never emoji |
| Greenfield style exploration outside Plotter / second-opinion UX check | Bookshelf non-registered `design-library/ui-ux-pro-max/` | 3.9MB searchable DB (UX rules, chart guidance, font pairings). Query **read-only** via `python3 .../scripts/search.py "<query>" --domain ux` (or `chart`). **Never** run `--persist` into Plotter and **never** treat its 80 generic style presets (`glassmorphism`, `bento`, etc.) or `--design-system` generator as Plotter's design language — that path produces generic slop |
| Token validation scripts (optional helper) | Bookshelf `design-library/design-system-generator/scripts/validate-tokens.cjs` | `node .../validate-tokens.cjs --dir src/` (read-only by default; never pass `--fix`) to spot stray hardcoded hex/px. Our hand-authored `tokens.css` remains source of truth, not generated JSON |
| GSAP reference | Bookshelf `design-library/gsap-skills/` | Reference only. GSAP is **not** a Plotter dependency and must not be added unless Kev explicitly asks. Prefer CSS `linear()` + WAAPI + FLIP |

---

## 8. Tactile 80s material system & abstraction → technique translator

Kev describes the feel in abstractions ("make it tactile", "8-track linked buttons", "like a reactor panel", "300ZX dash", "lean into the gradient with the grid"). **Translate those abstractions yourself using the exact CSS techniques below — do not ask Kev to supply CSS property names, and do not fall back to flat iPad cards or generic web sliders.**

### 8.1 Hardware lineage & references (studied 2026-12-29 — inspiration for physics, never copied clip-art)

1. **Reactor / plant backlit legend pushbuttons & annunciator tiles.**
   - *IEEE Trans. Power Apparatus & Systems (1980), "Modern Nuclear Generating Plant Controls"* (`doi.org/10.1109/tpas.1980.319859`): operators actuate **dedicated labelled backlighted pushbuttons** where the lamp is inside the pushbutton cap and illuminates the internal legend; grouped control and display elements share one panel ring/plate.
   - *NRC / OSTI annunciator engineering reports* (`osti.gov/servlets/purl/6168350`, `.../5462807`): annunciators are **backlit translucent window tiles** (lens has an unlit dark tint and a lit colored state — never "invisible" vs "present"), arranged in identical arrays with separate ACK / TEST / RESET pushbuttons.
   - *John Livingston, The Nuclear Electrical Engineer — Control Room Switches and Components* (`nuclearelectricalengineer.com/nuclear-plant-control-room-switches-and-components/`): GE **ET-16** & Eldema R-series panel indicating lamps (metal bezel + colored jeweled lens — basis of `.pl-lamp`); GE **CR104P** pilot pushbuttons/selectors praised in ABB literature for **"positive touch, crisp action… positive snap… rugged, heavy-duty nature"**; Kraus & Naimer rotary cam selectors (discrete mechanical detents); Safran/Eaton **Series 10 Twist Lite** and Honeywell **CMC 908/910/913 lighted pushbuttons** — explicitly compared to Space Shuttle flight-deck hardware. Takeaway: *crisp positive detent snap on short travel, lit internal legend, rugged bezel — not mushy slow fades or wobbly jelly.*
2. **8-track / cassette piano-key transport mechanics.**
   - Mechanical engineering reference on **interlocked switches** (cam-shaped mechanical bars slide when one key is pressed and push the other keys back up; a ratchet detent holds the pressed key down) — see `reddit.com/r/MechanicalEngineering/comments/1mi9yhv/what_is_a_radiovhscassette_button_array_mechanism` and tape-transport patents US4107749 (1978 cam-driven linkage) / US5561575, plus 1981 Hi-Fi Stereo Review's "piano-key play lever" latching transport platform. Takeaway: *all keys in a bank share one cam bar — pressing one causes a brief mechanical impulse through the bar while the latch state rearranges.*
3. **1984–1985 Nissan 300ZX (Z31) digital combination meter.**
   - Factory Service Manual `xenonzcar.com/z31/FSM/1984/EL.pdf` ("Digital Type Combination Meter") and Z31 cluster documentation (`xenonzcar.com/z31/DigitalDashRepair.html`): **green phosphor digital numerals and bar-graph tachometer**, segmented bars for fuel/telemetry, warm amber/red peak zones, all recessed behind a dark non-reflective hood binnacle with crisp hairline framing. Takeaway: *luminous phosphor numerals + segmented bars on a deep matte console — precision avionics of the early 80s, NOT Miami-Vice neon pink/purple wallpaper.*
4. **Dribbble tactile / hardware UI references (and what we reject from Dribbble).**
   - Searched `dribbble.com/search/tactile-ui`, `/search/tactile-button`, `/tags/skeuomorphic-buttons`, `/tags/skeuomorph` (e.g. S.H.I.E.L.D. Tactile UI elements, hardware tactile control buttons & skeuomorphic sliders, matte-black hardware remote `Omnimote`). What transfers: **machined bezels, physical slot tracks, stacked bevel highlights/shadows, inset socket wells, knurled/metallic thumb caps, tight key spacing**.
   - **Explicitly rejected from the skeuomorphic space:** soft pastel **neumorphism** (two faint gray shadows on a same-color blob — low contrast, iPad-adjacent mush — per `tactileui.dev` history of neumorphism's flat grey-on-grey problem); cartoon toy skeuomorphism (glossy candy gradients, exaggerated 10px bounce); literal photocopied gauge bezels, metallic textures with high-frequency noise that shimmer on scroll, or dark-iPad rounded rectangles that only do `scale(0.95)` on tap.

### 8.2 Exact CSS techniques behind each sensation (all implemented in `src/styles/tokens.css`)

1. **Keycap depth without images (`.pl-key`):**
   - Face luminance gradient `linear-gradient(180deg, lighter surface-2/surface-1 mix → surface-1)` so the top of the key cap catches light.
   - Multi-layer `box-shadow` stack via `--key-shadow-up`: `inset 0 1px 0` specular bevel highlight (`color-mix(in oklab, var(--ink) 18%, transparent)`), `inset 0 -1px 0` lower bevel occlusion, hard contact drop `0 2px 0` (dark `surface-0` mix — this crisp dark edge is what makes a button read as *physical* rather than floating on glass), plus a short ambient drop `0 5px 9px -5px`.
   - Hover lifts `0.5px` (`translateY(-0.5px)`) and increases contact drop to `2.5px` (key rises slightly out of socket); `:active` and latched `[data-on='true']` sink to `translateY(2px)` and switch to `--key-shadow-down` (deep inner top shadow + collapsed `0 0 0` outer drop). **Simultaneous travel + shadow collapse is the illusion of sinking into a cutout.**
   - Socket housing `.pl-key-bank`: dark `--socket-bg` well, `box-shadow: var(--socket-shadow)` (`inset 0 2px 4px` deep top shadow inside the well + faint `0 1px 0` bottom lip highlight outside it), 2px key pitch, 6px housing radius. Keys inside are direct children of the bank so `recoilBank`'s `:scope > .pl-key` selector finds them.
2. **Backlit legend illumination (`@property --_lens`):**
   - `@property --_lens { syntax: '<number>'; inherits: false; initial-value: 0; }` lets `transition: --_lens var(--d-feather) var(--m-feather)` animate a number 0→1 and smoothly interpolate `color-mix(in oklab, var(--accent) calc(var(--_lens) * 24%), ...)` inside the keycap's `background-image` gradient (CSS alone cannot crossfade two gradient images). Simultaneously `text-shadow` transitions from `0 0 0 transparent` to `0 0 9px color-mix(in oklab, var(--accent) 62%, transparent)` for glowing phosphor legend text. `prefers-reduced-motion` keeps the lit color (1ms transition) without position travel.
3. **Selector switches / different click states:**
   - Latched toggle = `[data-on='true']` sunk 2px + lit lens + accent border. Momentary push = `:active` sink with 60ms crisp press (`transition-duration: 60ms` on `:active` transform/box-shadow — the GE CR104P "crisp positive touch" — release returns on the `--m-cam` spring). Multi-position selector feel (e.g. mode A / B / Off) = one `.pl-key` with `data-pos="0|1|2"` (or a segmented bank with a tiny position pip `.pl-lamp` or indicator bar whose position shifts discretely-smoothly via `transform: translateX(...)` with `--m-cam`). Never fake a 3D knob with emoji or bitmap images.
4. **Cam-bar linkage (`useInterlockBank` + `recoilBank`):**
   - Latch state = `data-on` on each key inside `[data-interlock]` bank; hook `useInterlockBank(ref, activeValue)` watches the store value and calls `recoilBank(bank, latchedKey)` after DOM commit so pointer AND hotkey changes both drive the cam bar.
   - Wave physics = pure `recoilPlan` distance decay (`max(0.22, 1 - (d-1)*0.3)` weight × 1.15px peak, `(d-1)*8ms` propagation delay) + WAAPI `[translateY(amp) → translateY(0)]` under `--m-cam` (`linear()` ζ=0.44 spring with ~21% rebound of the small offset). All safety envelopes in `[M7]` apply.
5. **Reactor linear faders (`.pl-fader` on `<input type="range">`):**
   - Reset `-webkit-appearance: none; appearance: none` and style **BOTH** Firefox `::-moz-range-track` / `::-moz-range-thumb` AND WebKit `::-webkit-slider-runnable-track` / `::-webkit-slider-thumb` (Plotter's desktop browser is Firefox — never ship a WebKit-only custom slider; set `margin-top` on WebKit thumb to center on 6px track: `(6 - 16)/2 = -5px`).
   - Recessed track: dark vertical gradient + `inset 0 1px 2px` shadow + faint bottom outer highlight lip + **engraved tick ruler** via `repeating-linear-gradient(90deg, transparent 0 5px, tick 5px 6px)` layered on top of the track gradient.
   - Machined thumb cap: layered `linear-gradient(90deg, transparent 4px, var(--accent) 4px 5px, transparent 5px)` **accent witness stripe** over `repeating-linear-gradient` **knurling grooves** (1px light / 1px dark ridges) over a metallic vertical gradient, thin dark bezel border and drop shadow. Focus-visible applies `--focus-ring` to the thumb pseudo-element. Never leave bare `accent-accent` default browser sliders in tactile panels.
6. **Z31 phosphor readouts & segmented bar meters (`.pl-meter`):**
   - Numeric readout = `font-variant-numeric: tabular-nums` (`tabular-nums` class), phosphor color `text-accent` (or `color: var(--accent-warn)` for peak/warning value), optional very soft phosphor bloom `text-shadow: 0 0 10px color-mix(in oklab, var(--accent) 35%, transparent)`, set on a dark matte `.pl-console` surface.
   - Segmented bar meter = `.pl-meter` with inline custom property `style={{ '--meter-pct': `${pct}%` } as CSSProperties}`: two stacked `background-image` layers — the **first (painted on top)** is `repeating-linear-gradient(90deg, transparent 0 4px, var(--surface-0) 4px 5px)` which punches crisp 1px segment gaps every 5px; the **second (underneath)** is the `linear-gradient(90deg, var(--meter-color) 0 var(--meter-pct), track rest ...)` fill bar. Pure CSS segments, crisp at any width, zero DOM span spam. Set `--meter-color: var(--accent-warn)` on a wrapper class or inline style for amber warning segments.
7. **80s gradients on console AND chart with grid legibility:**
   - Chrome housings get `.pl-console` (`background-image: var(--console-sheen), var(--console-grad)`): subtle vertical machined-plate gradient (`ink` 9% lift at top lip → pure `--surface-1` at 42% → deeper `--surface-0` mix at bottom) plus a very faint 7% accent radial sheen at top center. Never high-contrast banding stripes.
   - Chart panes already have `paneSurfaceGradient(palette)` mounted BELOW the chart `<canvas>` elements (zIndex 0 vs canvas 1/2) — the candles and **grid (`palette.grid`) are drawn on canvas directly over that gradient**. `tokens.css` chrome gradient and this bottom-up accent floor now lean richer together: dark palettes blend the floor from `palette.bg` with `palette.accent` at an 8% accent weight (4% on light palettes — the floor must sit ALMOST at `palette.bg` so the gradient reads as gradual, never a bright pool) easing to clean `palette.bg` by 88%. Keep grid hairlines at `palette.grid` (never brighten grid lines just because a gradient sits underneath — candles and crosshair stay king) and keep the wash **bottom-up** (Nord and Everforest previously rejected *top-down* milky haze — their chart backgroundGradient overrides stay respected and haze-free).

8. **Opt-in glass/lens specular glare (`.pl-glare`):**
   - Apply `.pl-glare` to a small status/notification surface. It adds `position: relative; overflow: hidden` (does not change flex sizing or width) and an `::after` overlay carrying five parallel 115° specular bands of varied widths/alphas (`color-mix(in srgb, white …, transparent)` — reflected light reads on both dark and light palettes) across a 70%-wide strip. Only `transform: translateX(…)` animates on the pseudo-element (`-140%` parked off-left → `240%` parked off-right over the first 28% of `--t-glare-cycle` (10s) using `--m-calm`), so the card never squishes, grows, or reflows. Uses `pointer-events: none`; don't combine on an element whose own `::after` already has `content`. Honors `prefers-reduced-motion` by disabling the animation (leaving the band parked off-card).

### 8.3 Abstraction → technique lookup (Kev speaks abstractly; agent translates)

| When Kev says something like… | Implement with these concrete techniques (do not improvise flat alternatives) |
| :--- | :--- |
| "make it tactile / 80s / not flat / I want buttons, gosh darn it" | Replace flat tiles with `.pl-key` (gradient face + `--key-shadow-up` inset bevels + `0 2px 0` contact drop); press/latch via `data-on` uses `translateY(2px)` + `--key-shadow-down`. Put groups in `.pl-key-bank` recessed socket. Strip legacy `bg-accent-soft` flat fills off those buttons so lens gradient owns state. |
| "like an 8-track / reel-to-reel / cassette buttons — press one, the others jitter and lock in / controls linked" | Group mutually exclusive options in `.pl-key-bank[data-interlock]` with one `active` value in the store and `data-on` on each `.pl-key` (plus `aria-pressed`). Add `useInterlockBank(ref, activeValue)` to the bank container and `querySelectorAll(':scope > .pl-key')`-compatible direct-child key elements. CSS handles latch/pop; hook handles distance-decaying `--m-cam` recoil wave (≤1.15px, cancel-replace, transform only). Never animate sibling positions with React state per frame. |
| "reactor control panel / nuclear pushbutton / backlit legend / annunciator" | `.pl-key` for backlit caps (legend glow via `--_lens` + `text-shadow`), `.pl-lamp` (`<span className="pl-lamp" data-on={...} />`, `data-tone="warn"` for `--accent-warn` amber) for ET-16-style indicator lenses, `.pl-fader` for control faders. Latched lenses glow **steadily** — never add flashing/blinking alarm loops (`[M4]` eye safety). |
| "different click states / selector switch" | Independent toggle → `.pl-key` with `aria-pressed` + `data-on`. Mutually exclusive detent → `.pl-key-bank` of latched keys. Multi-position single control → `.pl-key` with `data-pos` shifting an internal indicator bar via `transform` (`--m-cam` spring), never a bitmap knob. |
| "300ZX / Z31 / 80s car dashboard / green or amber dash" | `.pl-console` housing + `tabular-nums` numerals in `--accent` phosphor (or `--accent-warn` for peak values) with subtle phosphor `text-shadow` bloom + `.pl-meter` segmented bar (`--meter-pct`) with `repeating-linear-gradient` segment gaps. Keep matte dark surround so luminous segments carry contrast — don't turn the whole theme neon green. |
| "reactor slider / console fader / make this slider tactile" | `<input type="range" className="pl-fader">` — styles `::-moz-range-*` AND `::-webkit-slider-*` with recessed tick-ruler track and knurled thumb + accent witness line. Size width via fixed layout class (`w-16` etc.), never height squeeze. |
| "lean into 80s background gradients / stock charts and grid on the gradient" | Put chrome headers/strips on `.pl-console` (`--console-grad` + `--console-sheen`), rely on `paneSurfaceGradient` bottom-up accent wash beneath the grid/candles (strengthen per-palette `backgroundGradient` subtly in oklab/low-luminance delta if Kev asks for more atmosphere on a specific palette — never top-down haze, never raise grid opacity at cost of candle legibility). |
| "make the panel background feel anodized / metal plate" | Add `.pl-console` to panel container (keeps semantic `--surface-1` colors and theme transitions); add hairline divider borders (`border-line`) and socket wells (`--socket-shadow`) to separate functional bays — never drop a noisy image texture. |
| "glass glare / bright diagonal sheen sweeping across a card" | Add `.pl-glare` to the small status/notification tile only (opt-in narrow `[M4]` carve-out, max 1–2 on screen, never toolbars/keycaps/lamps). Five parallel 115° white specular bands of varied width sweep via transform-only `::after` over the first 28% of `--t-glare-cycle` (10s) on `--m-calm`, ~7.2s parked off-card, `animation: none` under reduced motion — zero host width/scale change. |
| "too neon / too cartoon / too busy now" | Dial down lens wash `color-mix` percentages and `text-shadow` blur radius first, keep the **geometry** (bevel highlights, contact drop shadows, socket frames, `translateY` travel) intact — tactile feel lives in light edges and mechanical travel, not saturation. |
