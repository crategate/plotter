import { MOTION } from '../chart/motion';
import { LOCKED_BUTTON_PARAMS, type ButtonTuning } from '../devtools/bleedButtonTuning';

/**
 * Interlock-bank switch motion (Kev 2026-12-29):
 *  - Selected keys sit RAISED UP by `liftPx` (CSS on `[data-interlock] > [data-on=true]`).
 *  - Click-IN: presses down slightly, rises up past the lift detent with letter-spacing
 *    bloom, then parks on the EXACT CSS resting transform `translateY(-liftPx)` and `0px` tracking.
 *  - Click-OUT: starts from the key's exact current on-screen Y/tracking (continuous even
 *    when spamming hotkeys mid-flight), settles down through a tiny detent dip to `translateY(0px)`.
 * WAAPI has NO fill so natural CSS state always wins on finish/cancel; underlying short CSS
 * transform transition (--d-press) completes well inside WAAPI duration so handoff never jumps.
 */

export function parseTranslateY(transform: string | null | undefined): number {
  if (!transform || transform === 'none') return 0;
  const m = /^matrix3d\(([^)]+)\)$/.exec(transform);
  if (m !== null) {
    const parts = m[1]!.split(',').map((s) => Number.parseFloat(s.trim()));
    return Number.isFinite(parts[13]) ? parts[13]! : 0;
  }
  const two = /^matrix\(([^)]+)\)$/.exec(transform);
  if (two !== null) {
    const parts = two[1]!.split(',').map((s) => Number.parseFloat(s.trim()));
    return Number.isFinite(parts[5]) ? parts[5]! : 0;
  }
  const direct = /translateY\(\s*(-?[\d.]+)px\s*\)/.exec(transform);
  return direct !== null ? Number.parseFloat(direct[1]!) : 0;
}

/** Uniform-scale extraction from a CSS matrix (1 for identity/none). */
export function parseScale(transform: string | null | undefined): number {
  if (!transform || transform === 'none') return 1;
  const m = /^matrix(?:3d)?\(([^)]+)\)$/.exec(transform);
  if (m !== null) {
    const parts = m[1]!.split(',').map((s) => Number.parseFloat(s.trim()));
    return Number.isFinite(parts[0]) && parts[0]! > 0 ? parts[0]! : 1;
  }
  return 1;
}

/**
 * Click-IN: presses into a slightly SMALLER state (further from the eye), pops
 * back up with letter-spacing bloom inside a FIXED-WIDTH key, then parks on the
 * exact CSS resting transform `translateY(-liftPx) scale(activeScale)`.
 */
export function bankInFrames(startY: number, startScale: number, startTrackPx: number, tune: ButtonTuning): Keyframe[] {
  const pressScale = Math.min(0.995, tune.activeScale - 0.015);
  return [
    { transform: `translateY(${startY.toFixed(2)}px) scale(${startScale.toFixed(4)})`, letterSpacing: `${startTrackPx.toFixed(2)}px`, offset: 0 },
    { transform: `translateY(1.15px) scale(${pressScale.toFixed(4)})`, letterSpacing: `${(startTrackPx * 0.5).toFixed(2)}px`, offset: 0.22 },
    {
      transform: `translateY(${(-(tune.liftPx + 0.65)).toFixed(2)}px) scale(1)`,
      letterSpacing: `${(tune.trackPx).toFixed(2)}px`,
      offset: 0.62,
    },
    { transform: `translateY(${(-tune.liftPx).toFixed(2)}px) scale(${tune.activeScale.toFixed(4)})`, letterSpacing: '0px', offset: 1 },
  ];
}

export function bankOutFrames(startY: number, startScale: number, startTrackPx: number, tune: ButtonTuning): Keyframe[] {
  const pressScale = Math.min(0.995, tune.activeScale - 0.015);
  return [
    { transform: `translateY(${startY.toFixed(2)}px) scale(${startScale.toFixed(4)})`, letterSpacing: `${startTrackPx.toFixed(2)}px`, offset: 0 },
    { transform: `translateY(0.55px) scale(${pressScale.toFixed(4)})`, letterSpacing: `${(tune.trackPx * 0.35).toFixed(2)}px`, offset: 0.5 },
    { transform: 'translateY(0px) scale(1)', letterSpacing: '0px', offset: 1 },
  ];
}

export function applyBankTuningVars(bank: HTMLElement, tune: ButtonTuning): void {
  bank.style.setProperty('--_bank-lift', `${tune.liftPx}px`);
  bank.style.setProperty('--_bank-active-scale', String(tune.activeScale));
  bank.style.setProperty('--_bank-glow-alpha', String(tune.glowAlpha));
  bank.style.setProperty('--_bank-glow-blur', `${tune.glowBlurPx}px`);
  bank.style.setProperty('--_bank-glow-color', tune.glowColor);
}

const liveSwitch = new WeakMap<HTMLElement, Animation[]>();

function currentVisual(key: HTMLElement): { y: number; scale: number; track: number } {
  const cs = getComputedStyle(key);
  const track = Number.parseFloat(cs.letterSpacing);
  return { y: parseTranslateY(cs.transform), scale: parseScale(cs.transform), track: Number.isFinite(track) ? track : 0 };
}

function reduceMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function playSwitchAnim(key: HTMLElement, frames: Keyframe[], duration: number): Animation | null {
  const prev = liveSwitch.get(key) ?? [];
  for (const a of prev) a.cancel();
  const rootStyle = getComputedStyle(document.documentElement);
  const calm = rootStyle.getPropertyValue('--m-calm').trim() || MOTION.glide.css;
  const anim = key.animate(frames, { duration: reduceMotion() ? 0 : duration, easing: calm });
  const list = [anim];
  liveSwitch.set(key, list);
  void anim.finished
    .then(() => {
      if (liveSwitch.get(key) === list) liveSwitch.delete(key);
    })
    .catch(() => {});
  return anim;
}

/** Plays click-IN on `inKey` and click-OUT on `outKey` (when it differs and is still in the bank). */
export function animateBankSwitch(inKey: HTMLElement, outKey: HTMLElement | null, bank?: HTMLElement): void {
  if (reduceMotion()) return;
  const tune = LOCKED_BUTTON_PARAMS;
  if (bank !== undefined) applyBankTuningVars(bank, tune);
  const inCur = currentVisual(inKey);
  playSwitchAnim(inKey, bankInFrames(inCur.y, inCur.scale, inCur.track, tune), tune.inMs);
  if (outKey !== null && outKey !== inKey) {
    const outCur = currentVisual(outKey);
    playSwitchAnim(outKey, bankOutFrames(outCur.y, outCur.scale, outCur.track, tune), tune.outMs);
  }
}

/** Dev-panel "Replay buttons" demo: runs IN on the latched key and OUT-style motion on a neighbor without changing state. */
export function previewBankSwitch(bank: HTMLElement): void {
  applyBankTuningVars(bank, LOCKED_BUTTON_PARAMS);
  const keys = Array.from(bank.querySelectorAll<HTMLElement>(':scope > .pl-key'));
  const inKey = keys.find((k) => k.getAttribute('data-on') === 'true') ?? keys[0];
  if (inKey === undefined) return;
  const inIndex = keys.indexOf(inKey);
  const outKey = keys[inIndex - 1] ?? keys[inIndex + 1] ?? null;
  animateBankSwitch(inKey, outKey, bank);
}

/**
 * Glides a fixed-position overlay element (like the trade menu's virtual
 * reticle) to an absolute page point on the shared --m-calm curve. One motion,
 * transform-only; callers keep 1:1 tracking on their own pointermove paths.
 */
export function glideOverlayTo(el: HTMLElement, x: number, y: number, durationMs = 170): void {
  const ease = getComputedStyle(document.documentElement).getPropertyValue('--m-calm').trim() || 'ease-out';
  const target = `translate3d(${x}px, ${y}px, 0)`;
  el.animate([{ transform: el.style.transform }, { transform: target }], { duration: durationMs, easing: ease });
  el.style.transform = target;
}
