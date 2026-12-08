import { DRAWING_SCHEMA_VERSION, type Drawing } from '../types/drawing';
import type { WorkspaceRepository, WorkspaceSnapshot } from './repository';

const keyFor = (workspaceId: string): string => `plotter:workspace:${workspaceId}`;

function isDrawing(value: unknown): value is Drawing {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.id === 'string' && typeof candidate.kind === 'string' && typeof candidate.symbol === 'string';
}

/** Phase 1 adapter. Zero setup, persists in the current browser only. */
export class LocalStorageWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly storage: Storage = window.localStorage) {}

  async load(workspaceId: string): Promise<WorkspaceSnapshot | null> {
    const raw = this.storage.getItem(keyFor(workspaceId));
    if (raw === null) return null;
    try {
      const parsed = JSON.parse(raw) as WorkspaceSnapshot;
      // Snapshots from another schema version are dropped until a migration exists.
      if (parsed.schemaVersion !== DRAWING_SCHEMA_VERSION) return null;
      return { ...parsed, drawings: Array.isArray(parsed.drawings) ? parsed.drawings.filter(isDrawing) : [] };
    } catch {
      return null;
    }
  }

  async save(snapshot: WorkspaceSnapshot): Promise<void> {
    this.storage.setItem(keyFor(snapshot.workspaceId), JSON.stringify(snapshot));
  }
}
