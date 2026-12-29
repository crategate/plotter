import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { useDevPanelStore } from '../devtools/devPanelStore';
import { readButtonTuning } from '../devtools/bleedButtonTuning';
import { animateBankSwitch, applyBankTuningVars } from './bankMotion';

/**
 * Mechanical cam-bar interlock (8-track / cassette piano-key transport).
 *
 * In a real transport bank, keys sit on a shared cam bar with a ratchet detent:
 * pressing one key drives the bar, kicking neighboring keys slightly and
 * releasing (unlatching) the previously latched key. Here:
 *  - Latch/release itself is pure CSS on .pl-key[data-on='true'] (sinks 2px +
 *    drops contact shadow + lens glow fades via registered --_lens).
 *  - The cam-bar shudder on the OTHER keys is this module: an imperative WAAPI
 *    wave whose amplitude decays and delay grows with index distance from the
 *    pressed key. Runs directly on DOM nodes — zero React re-renders (AGENTS.md
 *    Invariant 1) and zero opacity changes (never flashes/strobes).
 */

export interface RecoilStep {
  index: number;
  /** Peak downward displacement in px (<1.5px — mechanical kick, not bounce). */
  amplitudePx: number;
  /** Propagation delay along the cam bar in ms. */
  delayMs: number;
}

/** Pure distance-decay plan so tests and tuning are deterministic. */
export function recoilPlan(count: number, sourceIndex: number, maxAmplitudePx = 1.15): RecoilStep[] {
  const steps: RecoilStep[] = [];
  for (let i = 0; i < count; i++) {
    if (i === sourceIndex) continue; // the pressed key is already moving via CSS latch travel
    const distance = sourceIndex >= 0 ? Math.abs(i - sourceIndex) : 1;
    const weight = Math.max(0.22, 1 - (distance - 1) * 0.3);
    const amplitudePx = Math.round(maxAmplitudePx * weight * 100) / 100;
    if (amplitudePx < 0.08) continue;
    steps.push({ index: i, amplitudePx, delayMs: (distance - 1) * 8 });
  }
  return steps;
}

/** Tracks the live recoil animation per key so rapid re-presses never stack/shake violently. */
const liveRecoil = new WeakMap<HTMLElement, Animation>();

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Plays the cam-bar recoil across sibling .pl-key children of bank.
 * Call synchronously on click or from useInterlockBank after a state commit.
 * Returns the started Animation[] (empty under reduced motion or empty bank).
 */
export function recoilBank(bank: HTMLElement, source: HTMLElement | null, exclude?: ReadonlySet<HTMLElement>): Animation[] {
  if (prefersReducedMotion()) return [];
  const keys = Array.from(bank.querySelectorAll<HTMLElement>(':scope > .pl-key'));
  const sourceIndex = source !== null ? keys.indexOf(source) : -1;
  const plan = recoilPlan(keys.length, sourceIndex);
  if (plan.length === 0) return [];

  const rootStyle = getComputedStyle(document.documentElement);
  const parsed = Number.parseFloat(rootStyle.getPropertyValue('--d-recoil'));
  const duration = Number.isFinite(parsed) && parsed > 0 ? parsed : 190;
  const easing = rootStyle.getPropertyValue('--m-cam').trim() || 'ease-out';

  const started: Animation[] = [];
  for (const step of plan) {
    const key = keys[step.index];
    if (!key || exclude?.has(key)) continue;
    liveRecoil.get(key)?.cancel(); // replace, never layer, mid-flight kicks
    const anim = key.animate(
      [{ transform: `translateY(${step.amplitudePx.toFixed(2)}px)` }, { transform: 'translateY(0px)' }],
      { duration, delay: step.delayMs, easing }, // fill omitted: lands on natural resting transform
    );
    liveRecoil.set(key, anim);
    void anim.finished
      .then(() => {
        if (liveRecoil.get(key) === anim) liveRecoil.delete(key);
      })
      .catch(() => {}); // cancel() rejects — expected on rapid re-press
    started.push(anim);
  }
  return started;
}

/**
 * Triggers recoil whenever a bank's selected value changes — whether from a
 * pointer click OR a keyboard hotkey (the physical cam bar moves either way).
 * Skips initial mount. Usage:
 *   const bankRef = useRef<HTMLDivElement>(null);
 *   useInterlockBank(bankRef, activeTool);
 *   <div ref={bankRef} className="pl-key-bank" data-interlock>…keys with class pl-key…</div>
 */
export function useInterlockBank(ref: RefObject<HTMLElement | null>, value: unknown): void {
  const prev = useRef(value);
  const prevKeyRef = useRef<HTMLElement | null>(null);

  // Keep raised-lift + glow CSS custom properties in sync with dev-panel sliders
  // before paint on mount and on slider input (4 style.setProperty calls, no React state).
  useLayoutEffect(() => {
    const apply = () => {
      const bank = ref.current;
      if (bank !== null) applyBankTuningVars(bank, readButtonTuning());
    };
    apply();
    const unsub = useDevPanelStore.subscribe(apply);
    return unsub;
  }, [ref]);

  useEffect(() => {
    const bank = ref.current;
    const latched = bank?.querySelector<HTMLElement>('.pl-key[data-on="true"]') ?? null;
    if (prev.current === value) {
      if (prevKeyRef.current === null) prevKeyRef.current = latched;
      return;
    }
    prev.current = value;
    if (bank === null) return;
    const prevLatched = prevKeyRef.current !== null && bank.contains(prevKeyRef.current) ? prevKeyRef.current : null;
    prevKeyRef.current = latched;
    if (latched === null) return;
    applyBankTuningVars(bank, readButtonTuning());
    animateBankSwitch(latched, prevLatched, bank);
    const exclude = prevLatched !== null ? new Set([prevLatched]) : undefined;
    recoilBank(bank, latched, exclude);
  }, [ref, value]);
}
