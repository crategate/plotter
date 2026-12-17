import { useEffect, type RefObject } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import { applyHotkey, resolveHotkey } from './keymap';

export interface ChartCommands {
  /** Aborts any in-flight placement or drag (Esc). */
  cancel(): void;
}

/** One window-level listener. Bindings live in keymap.ts. `chart` is a ref object, so it is stable for the life of the hook. */
export function useHotkeys(chart: RefObject<ChartCommands | null>): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const action = resolveHotkey(event);
      if (action === null) return;
      // If text is highlighted on the page, keep copy/cut with the browser.
      if ((action === 'copy_selected' || action === 'cut_selected') && window.getSelection()?.toString()) return;
      // An unbound chord, or one with nothing to do, stays with the browser.
      if (!applyHotkey(action, useWorkspaceStore.getState(), chart.current?.cancel ?? null)) return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chart]);
}
