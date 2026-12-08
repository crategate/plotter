import { DRAWING_SCHEMA_VERSION } from '../types/drawing';
import type { WorkspaceState, WorkspaceStore } from '../store/workspaceStore';
import type { WorkspaceRepository, WorkspaceSnapshot } from './repository';

function toSnapshot(state: WorkspaceState): WorkspaceSnapshot {
  return {
    workspaceId: state.workspaceId,
    schemaVersion: DRAWING_SCHEMA_VERSION,
    drawings: state.drawings.filter((drawing) => drawing.workspaceId === state.workspaceId),
    savedAt: Date.now(),
  };
}

/**
 * Hydrates drawings from the repository, then saves (debounced) whenever they change.
 * Returns a dispose function that flushes any pending save.
 */
export function bindWorkspacePersistence(
  store: WorkspaceStore,
  repository: WorkspaceRepository,
  debounceMs = 400,
): () => void {
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  void repository.load(store.getState().workspaceId).then((loaded) => {
    if (disposed || loaded === null) return;
    store.getState().hydrateDrawings(loaded.drawings);
  });

  const unsubscribe = store.subscribe((state, prev) => {
    if (state.drawings === prev.drawings && state.workspaceId === prev.workspaceId) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void repository.save(toSnapshot(store.getState()));
    }, debounceMs);
  });

  return () => {
    disposed = true;
    unsubscribe();
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
      void repository.save(toSnapshot(store.getState()));
    }
  };
}
