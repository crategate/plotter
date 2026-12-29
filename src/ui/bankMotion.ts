import { MOTION } from '../chart/motion';
import { readButtonTuning, type ButtonTuning } from '../devtools/bleedButtonTuning';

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

export function bankInFrames(startY: number, startTrackPx: number, tune: ButtonTuning): Keyframe[] {
  return [
    { transform: `translateY(${startY.toFixed(2)}px)`, letterSpacing: `${startTrackPx.toFixed(2)}px`, offset: 0 },
    { transform: 'translateY(1.15px)', letterSpacing: `${(startTrackPx * 0.5).toFixed(2)}px`, offset: 0.22 },
    {
      transform: `translateY(${(-(tune.liftPx + 0.65)).toFixed(2)}px)`,
      letterSpacing: `${(tune.trackPx).toFixed(2)}px`,
      offset: 0.62,
    },
    { transform: `translateY(${(-tune.liftPx).toFixed(2)}px)`, letterSpacing: '0px', offset: 1 },
  ];
}

export function bankOutFrames(startY: number, startTrackPx: number, tune: ButtonTuning): Keyframe[] {
  return [
    { transform: `translateY(${startY.toFixed(2)}px)`, letterSpacing: `${startTrackPx.toFixed(2)}px`, offset: 0 },
    { transform: 'translateY(0.55px)', letterSpacing: `${(tune.trackPx * 0.35).toFixed(2)}px`, offset: 0.5 },
    { transform: 'translateY(0px)', letterSpacing: '0px', offset: 1 },
  ];
}

export function applyBankTuningVars(bank: HTMLElement, tune: ButtonTuning): void {
  bank.style.setProperty('--_bank-lift', `${tune.liftPx}px`);
  bank.style.setProperty('--_bank-glow-alpha', String(tune.glowAlpha));
  bank.style.setProperty('--_bank-glow-blur', `${tune.glowBlurPx}px`);
  bank.style.setProperty('--_bank-glow-color', tune.glowColor);
}

const liveSwitch = new WeakMap<HTMLElement, Animation[]>();

function currentVisual(key: HTMLElement): { y: number; track: number } {
  const cs = getComputedStyle(key);
  const track = Number.parseFloat(cs.letterSpacing);
  return { y: parseTranslateY(cs.transform), track: Number.isFinite(track) ? track : 0 };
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
  const tune = readButtonTuning();
  if (bank !== undefined) applyBankTuningVars(bank, tune);
  const inCur = currentVisual(inKey);
  playSwitchAnim(inKey, bankInFrames(inCur.y, inCur.track, tune), tune.inMs);
  if (outKey !== null && outKey !== inKey) {
    const outCur = currentVisual(outKey);
    playSwitchAnim(outKey, bankOutFrames(outCur.y, outCur.track, tune), tune.outMs);
  }
}

/** Dev-panel "Replay buttons" demo: runs IN on the latched key and OUT-style motion on a neighbor without changing state. */
export function previewBankSwitch(bank: HTMLElement): void {
  applyBankTuningVars(bank, readButtonTuning());
  const keys = Array.from(bank.querySelectorAll<HTMLElement>(':scope > .pl-key'));
  const inKey = keys.find((k) => k.getAttribute('data-on') === 'true') ?? keys[0];
  if (inKey === undefined) return;
  const inIndex = keys.indexOf(inKey);
  const outKey = keys[inIndex - 1] ?? keys[inIndex + 1] ?? null;
  animateBankSwitch(inKey, outKey, bank);
}
