import { useEffect, type RefObject } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { ToolId } from '../types/drawing';
import { resolveHotkey, TOOL_ACTION_PREFIX } from './keymap';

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
      event.preventDefault();
      const store = useWorkspaceStore.getState();
      if (action.startsWith(TOOL_ACTION_PREFIX)) {
        store.setActiveTool(action.slice(TOOL_ACTION_PREFIX.length) as ToolId);
        return;
      }
      switch (action) {
        case 'cancel':
          chart.current?.cancel();
          store.setActiveTool('select');
          break;
        case 'toggle_magnet':
          store.toggleMagnet();
          break;
        case 'delete_selected':
          if (store.selectedDrawingId !== null) store.removeDrawing(store.selectedDrawingId);
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chart]);
}
