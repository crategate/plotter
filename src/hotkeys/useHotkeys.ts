import { useEffect, type RefObject } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import { applyHotkey, ignoresOsRepeat, resolveHotkey, type HotkeyAction } from './keymap';

export interface ChartCommands {
  /** Aborts any in-flight placement or drag (Esc). */
  cancel(): void;
  /** Moves the harmonic candle cursor by `delta` bars. False when no harmonic is being placed. */
  harmonicStep(delta: number): boolean;
  /** Locks the harmonic point at the cursor's candle. False when no harmonic is being placed. */
  harmonicCommit(): boolean;
}

/**
 * Hold-to-accelerate repeat for the harmonic motion keys (H/L, arrows). Keydown
 * steps once immediately, then a timer chain repeats the step, starting slow
 * and speeding up to a fast cruise. Shift+H/L are deliberate 5-bar jumps, so
 * they ride the OS key repeat instead.
 */
class HarmonicRepeater {
  private static readonly START_MS = 180;
  private static readonly MIN_MS = 60;
  private static readonly SPEEDUP = 0.82;
  private timer: ReturnType<typeof setTimeout> | null = null;

  start(step: (delta: number) => boolean, delta: number): void {
    this.stop();
    let delay = HarmonicRepeater.START_MS;
    const tick = (): void => {
      if (step(delta)) {
        delay = Math.max(HarmonicRepeater.MIN_MS, delay * HarmonicRepeater.SPEEDUP);
        this.timer = setTimeout(tick, delay);
        return;
      }
      this.stop();
    };
    this.timer = setTimeout(tick, delay);
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** One window-level listener. Bindings live in keymap.ts. `chart` is a ref object, so it is stable for the life of the hook. */
export function useHotkeys(chart: RefObject<ChartCommands | null>): void {
  useEffect(() => {
    const repeater = new HarmonicRepeater();
    const onKeyDown = (event: KeyboardEvent): void => {
      const action = resolveHotkey(event);
      if (action === null) return;
      if (ignoresOsRepeat(action, event.repeat)) {
        event.preventDefault();
        return;
      }
      // If text is highlighted on the page, keep copy/cut with the browser.
      if ((action === 'copy_selected' || action === 'cut_selected') && window.getSelection()?.toString()) return;
      // An unbound chord, or one with nothing to do, stays with the browser.
      if (!applyHotkey(action, useWorkspaceStore.getState(), chart.current)) return;
      event.preventDefault();
      // Held H/L and arrows accelerate; a second key press restarts the ramp.
      if (action === 'harmonic_left' || action === 'harmonic_right') {
        repeater.start((delta) => chart.current?.harmonicStep(delta) ?? false, action === 'harmonic_left' ? -1 : 1);
      }
    };
    const onKeyUp = (): void => {
      repeater.stop();
    };
    const stopRepeat = (): void => repeater.stop();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', stopRepeat);
    return () => {
      repeater.stop();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stopRepeat);
    };
  }, [chart]);
}

/** Exposed for tests: which actions are treated as held harmonic motion keys. */
export function isHeldHarmonicAction(action: HotkeyAction): boolean {
  return action === 'harmonic_left' || action === 'harmonic_right';
}
