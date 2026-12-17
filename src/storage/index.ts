import type { SaveOptions, WorkspaceRepository, WorkspaceSnapshot } from './repository';
import { HttpWorkspaceRepository } from './httpRepository';
import { LocalStorageWorkspaceRepository } from './localStorageRepository';

/**
 * In development the Vite plugin in dev/workspaceApi.ts keeps workspaces in
 * files, so drawings survive a port change, another browser or cleared site
 * data. A static build has no server behind it and stays on localStorage.
 */
export function createWorkspaceRepository(): WorkspaceRepository {
  const browser = new LocalStorageWorkspaceRepository();
  return import.meta.env.DEV ? new DevWorkspaceRepository(new HttpWorkspaceRepository(), browser) : browser;
}

/** The file store, plus a one-time import of what an earlier build left in this browser's localStorage. */
export class DevWorkspaceRepository implements WorkspaceRepository {
  constructor(
    private readonly files: WorkspaceRepository,
    private readonly browser: WorkspaceRepository,
  ) {}

  async load(workspaceId: string): Promise<WorkspaceSnapshot | null> {
    const stored = await this.files.load(workspaceId);
    if (stored !== null) return stored;
    const imported = await this.browser.load(workspaceId);
    // Written straight through, so the browser copy is only ever imported once.
    if (imported !== null) await this.files.save(imported);
    return imported;
  }

  save(snapshot: WorkspaceSnapshot, options: SaveOptions = {}): Promise<void> {
    return this.files.save(snapshot, options);
  }
}
