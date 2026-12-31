import { isWatchlistMode } from '../data/watchlistModes';
import type { WorkspaceState, WorkspaceStore } from '../store/workspaceStore';
import { isDrawing, type WorkspaceRepository, type WorkspaceSnapshot } from './repository';
import { WORKSPACE_SCHEMA_VERSION } from './repository';

/** The part of `window` the binder needs. Injected so the Node tests can drive it. */
export interface PageLifecycle {
  addEventListener(type: 'pagehide', listener: () => void): void;
  removeEventListener(type: 'pagehide', listener: () => void): void;
}

/** Minimal cross-tab message channel, backed by BroadcastChannel in the browser. */
export interface WorkspaceSyncChannel {
  postMessage(message: unknown): void;
  onMessage(listener: ((data: unknown) => void) | null): void;
  close(): void;
}

function openDefaultChannel(): WorkspaceSyncChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  const channel = new BroadcastChannel('plotter-workspace-sync');
  return {
    postMessage: (message) => channel.postMessage(message),
    onMessage: (listener) => {
      channel.onmessage = listener === null ? null : (event: MessageEvent) => listener(event.data);
    },
    close: () => channel.close(),
  };
}

/**
 * Slices shared across every open window on the same workspace. Symbol and
 * timeframe are intentionally NOT shared: the launcher opens separate windows
 * so NVDA and GME can sit on different screens at the same time.
 */
type SharedKey =
  | 'drawings'
  | 'watchlist'
  | 'watchlistMode'
  | 'customWatchlist'
  | 'indicators'
  | 'themeId'
  | 'themeRotation';
type SharedPatch = Partial<Pick<WorkspaceState, SharedKey>>;

interface SyncEnvelope {
  kind: 'hello' | 'patch';
  from: string;
  workspaceId: string;
  patch?: SharedPatch;
}

const SHARED_KEYS: readonly SharedKey[] = ['drawings', 'watchlist', 'watchlistMode', 'customWatchlist', 'indicators', 'themeId', 'themeRotation'];

function pickShared(state: WorkspaceState): SharedPatch {
  return {
    drawings: state.drawings.filter((drawing) => drawing.workspaceId === state.workspaceId),
    watchlist: state.watchlist,
    watchlistMode: state.watchlistMode,
    customWatchlist: state.customWatchlist,
    indicators: state.indicators,
    themeId: state.themeId,
    themeRotation: state.themeRotation,
  };
}

function diffShared(state: WorkspaceState, prev: WorkspaceState): SharedPatch | null {
  const full = pickShared(state);
  const out: SharedPatch = {};
  let any = false;
  for (const key of SHARED_KEYS) {
    if (state[key] !== prev[key]) {
      Object.assign(out, { [key]: full[key] });
      any = true;
    }
  }
  return any ? out : null;
}

function sanitizeSharedPatch(value: unknown): SharedPatch | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const patch: SharedPatch = {};
  if (Array.isArray(raw.drawings)) patch.drawings = raw.drawings.filter(isDrawing);
  if (Array.isArray(raw.watchlist)) patch.watchlist = raw.watchlist.filter((item): item is string => typeof item === 'string');
  if (isWatchlistMode(raw.watchlistMode)) patch.watchlistMode = raw.watchlistMode;
  if (Array.isArray(raw.customWatchlist)) patch.customWatchlist = raw.customWatchlist.filter((item): item is string => typeof item === 'string');
  if (Array.isArray(raw.indicators)) patch.indicators = raw.indicators;
  if (typeof raw.themeId === 'string') patch.themeId = raw.themeId;
  if (typeof raw.themeRotation === 'boolean') patch.themeRotation = raw.themeRotation;
  return Object.keys(patch).length > 0 ? patch : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toSnapshot(state: WorkspaceState): WorkspaceSnapshot {
  return {
    workspaceId: state.workspaceId,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    symbol: state.symbol,
    timeframe: state.timeframe,
    watchlist: state.watchlist,
    watchlistMode: state.watchlistMode,
    customWatchlist: state.customWatchlist,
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
    state.customWatchlist !== prev.customWatchlist ||
    state.indicators !== prev.indicators ||
    state.themeId !== prev.themeId ||
    state.themeRotation !== prev.themeRotation
  );
}

/**
 * Hydrates the workspace from the repository, then saves (debounced) whenever
 * anything persisted changes. Open windows share drawing/watchlist/indicator/theme
 * edits over a BroadcastChannel immediately so one window's full-snapshot save
 * cannot overwrite another window's newer drawings. Returns a dispose function
 * that flushes any pending save.
 */
export function bindWorkspacePersistence(
  store: WorkspaceStore,
  repository: WorkspaceRepository,
  debounceMs = 400,
  page: PageLifecycle | null = typeof window === 'undefined' ? null : window,
  /** Runs once the initial load settles (with data or null), after hydrate applied any loaded state. */
  onHydrated?: () => void,
  /** Injected in tests; defaults to a BroadcastChannel in browsers and null in Node. */
  syncChannelFactory: (() => WorkspaceSyncChannel | null) | null = openDefaultChannel,
): () => void {
  let disposed = false;
  // Nothing is saved until the first load settles. Saving earlier would overwrite the stored workspace with the defaults.
  let settled = false;
  // Set while hydration or a remote patch writes state, which has nothing left to save.
  let applying = false;
  let changedBeforeLoad = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Saves run one at a time, so a slow request can never land an older snapshot on top of a newer one.
  // When idle, the write starts synchronously so `pagehide` and `dispose` dispatch before teardown.
  let inFlight: Promise<void> | null = null;

  const instanceId = typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  const channel = syncChannelFactory?.() ?? null;
  let pendingRemote: SharedPatch | null = null;

  const applyShared = (patch: SharedPatch): void => {
    applying = true;
    try {
      // Deliberately store.setState (not hydrateWorkspace): keeps undo/redo, selection, symbol, and timeframe.
      store.setState(patch);
    } finally {
      applying = false;
    }
  };

  const onMessage = (data: unknown): void => {
    if (disposed || channel === null || !isRecord(data)) return;
    const message = data as Partial<SyncEnvelope>;
    if (message.from === instanceId || message.workspaceId !== store.getState().workspaceId) return;
    if (message.kind === 'hello') {
      if (settled) channel.postMessage({ kind: 'patch', from: instanceId, workspaceId: message.workspaceId, patch: pickShared(store.getState()) } satisfies SyncEnvelope);
      return;
    }
    if (message.kind !== 'patch') return;
    const patch = sanitizeSharedPatch(message.patch);
    if (patch === null) return;
    if (!settled) pendingRemote = { ...pendingRemote, ...patch };
    else applyShared(patch);
  };
  channel?.onMessage(onMessage);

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
    if (disposed) {
      settled = true;
      return;
    }
    settled = true;
    if (pendingRemote !== null) {
      applyShared(pendingRemote);
      pendingRemote = null;
    }
    onHydrated?.();
    // A change made before the load settled still needs saving, unless already disposed.
    if (changedBeforeLoad) {
      schedule();
      channel?.postMessage({ kind: 'patch', from: instanceId, workspaceId: store.getState().workspaceId, patch: pickShared(store.getState()) } satisfies SyncEnvelope);
    }
    channel?.postMessage({ kind: 'hello', from: instanceId, workspaceId: store.getState().workspaceId } satisfies SyncEnvelope);
  });

  const unsubscribe = store.subscribe((state, prev) => {
    if (!changed(state, prev) || applying) return;
    if (!settled) {
      changedBeforeLoad = true;
      return;
    }
    schedule();
    if (channel !== null) {
      const patch = diffShared(state, prev);
      if (patch !== null) {
        channel.postMessage({ kind: 'patch', from: instanceId, workspaceId: state.workspaceId, patch } satisfies SyncEnvelope);
      }
    }
  });
  page?.addEventListener('pagehide', flush);

  return () => {
    disposed = true;
    unsubscribe();
    channel?.onMessage(null);
    channel?.close();
    page?.removeEventListener('pagehide', flush);
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
      save(false);
    }
  };
}
