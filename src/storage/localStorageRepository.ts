import { parseSnapshot, type WorkspaceRepository, type WorkspaceSnapshot } from './repository';

const keyFor = (workspaceId: string): string => `plotter:workspace:${workspaceId}`;

/**
 * Keeps the workspace in the current browser, under the current origin. Zero
 * setup, but the port is part of the origin, so a dev server that moves ports
 * reads an empty store. That is why development uses files (dev/workspaceApi.ts).
 */
export class LocalStorageWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly storage: Storage = window.localStorage) {}

  async load(workspaceId: string): Promise<WorkspaceSnapshot | null> {
    let raw: string | null;
    try {
      raw = this.storage.getItem(keyFor(workspaceId));
    } catch {
      return null;
    }
    if (raw === null) return null;
    try {
      return parseSnapshot(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  async save(snapshot: WorkspaceSnapshot): Promise<void> {
    this.storage.setItem(keyFor(snapshot.workspaceId), JSON.stringify(snapshot));
  }
}
