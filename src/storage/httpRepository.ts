import type { SaveOptions, WorkspaceRepository, WorkspaceSnapshot } from './repository';
import { parseSnapshot } from './repository';

/** Browsers refuse keep-alive requests above this size. */
const KEEPALIVE_LIMIT_BYTES = 60 * 1024;

/**
 * Talks to any server offering `GET` and `PUT /api/workspaces/:id`. In
 * development that is the plugin in dev/workspaceApi.ts. A hosted backend for
 * the group only has to serve the same two routes.
 */
export class HttpWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly baseUrl = '/api/workspaces') {}

  async load(workspaceId: string): Promise<WorkspaceSnapshot | null> {
    const response = await fetch(`${this.baseUrl}/${encodeURIComponent(workspaceId)}`, {
      headers: { Accept: 'application/json' },
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Loading workspace "${workspaceId}" failed with ${response.status}`);
    return parseSnapshot(await response.json());
  }

  async save(snapshot: WorkspaceSnapshot, options: SaveOptions = {}): Promise<void> {
    const body = JSON.stringify(snapshot);
    const response = await fetch(`${this.baseUrl}/${encodeURIComponent(snapshot.workspaceId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body,
      // Too large to survive the page, so it goes as an ordinary request instead of being refused outright.
      keepalive: options.keepalive === true && body.length <= KEEPALIVE_LIMIT_BYTES,
    });
    if (!response.ok) throw new Error(`Saving workspace "${snapshot.workspaceId}" failed with ${response.status}`);
  }
}
