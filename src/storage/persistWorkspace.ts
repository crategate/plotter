import type { WorkspaceState, WorkspaceStore } from '../store/workspaceStore';
import type { WorkspaceRepository, WorkspaceSnapshot } from './repository';
import { WORKSPACE_SCHEMA_VERSION } from './repository';

/** The part of `window` the binder needs. Injected so the Node tests can drive it. */
export interface PageLifecycle {
  addEventListener(type: 'pagehide', listener: () => void): void;
  removeEventListener(type: 'pagehide', listener: () => void): void;
}

function toSnapshot(state: WorkspaceState): WorkspaceSnapshot {
  return {
    workspaceId: state.workspaceId,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    symbol: state.symbol,
    timeframe: state.timeframe,
    watchlist: state.watchlist,
    watchlistMode: state.watchlistMode,
    indicators: state.indicators,
    themeId: state.themeId,
    themeRotation: state.themeRotation,
    drawings: state.drawings.filter((drawing) => drawing.workspaceId === state.workspaceId),
    savedAt: Date.now(),
  };
}

/** True when a change touches anything that is persisted. */
function changed(state: WorkspaceState, prev: WorkspaceState): boolean {
  return (
    state.drawings !== prev.drawings ||
    state.workspaceId !== prev.workspaceId ||
    state.symbol !== prev.symbol ||
    state.timeframe !== prev.timeframe ||
    state.watchlist !== prev.watchlist ||
    state.watchlistMode !== prev.watchlistMode ||
    state.indicators !== prev.indicators ||
    state.themeId !== prev.themeId ||
    state.themeRotation !== prev.themeRotation
  );
}

/**
 * Hydrates the workspace from the repository, then saves (debounced) whenever
 * anything persisted changes. Returns a dispose function that flushes any
 * pending save.
 */
export function bindWorkspacePersistence(
  store: WorkspaceStore,
  repository: WorkspaceRepository,
  debounceMs = 400,
  page: PageLifecycle | null = typeof window === 'undefined' ? null : window,
  /** Runs once the initial load settles (with data or null), after hydrate applied any loaded state. */
  onHydrated?: () => void,
): () => void {
  let disposed = false;
  // Nothing is saved until the first load settles. Saving earlier would overwrite the stored workspace with the defaults.
  let settled = false;
  // Set while hydration writes the loaded state, which has nothing left to save.
  let applying = false;
  let changedBeforeLoad = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Saves run one at a time, so a slow request can never land an older snapshot on top of a newer one.
  // When idle, the write starts synchronously so `pagehide` and `dispose` dispatch before teardown.
  let inFlight: Promise<void> | null = null;

  const save = (keepalive: boolean): void => {
    const snapshot = toSnapshot(store.getState());
    const run = () => repository.save(snapshot, { keepalive });
    const started = inFlight === null ? run() : inFlight.then(run, run);
    const tracked = started.then(
      () => {
        if (!disposed) store.getState().setPersistenceStatus('saved');
      },
      (error: unknown) => {
        // A lost save has to be visible. Silence here is how drawings go missing.
        if (!disposed) store.getState().setPersistenceStatus('error');
        console.error('Plotter could not save the workspace.', error);
      },
    );
    inFlight = tracked;
    void tracked.finally(() => {
      if (inFlight === tracked) inFlight = null;
    });
  };

  const schedule = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      save(false);
    }, debounceMs);
  };

  /** A pending change goes out now, in a request that outlives the page. */
  const flush = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    save(true);
  };

  repository.load(store.getState().workspaceId).then(
    (loaded) => {
      if (disposed || loaded === null) return;
      applying = true;
      try {
        store.getState().hydrateWorkspace(loaded);
      } finally {
        applying = false;
      }
    },
    (error: unknown) => {
      console.error('Plotter could not load the workspace.', error);
      if (!disposed) store.getState().setPersistenceStatus('error');
    },
  ).finally(() => {
    settled = true;
    onHydrated?.();
    // A change made before the load settled still needs saving, unless already disposed.
    if (!disposed && changedBeforeLoad) schedule();
  });

  const unsubscribe = store.subscribe((state, prev) => {
    if (!changed(state, prev) || applying) return;
    if (!settled) {
      changedBeforeLoad = true;
      return;
    }
    schedule();
  });
  page?.addEventListener('pagehide', flush);

  return () => {
    disposed = true;
    unsubscribe();
    page?.removeEventListener('pagehide', flush);
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
      save(false);
    }
  };
}
