import type { Drawing } from '../types/drawing';

export interface WorkspaceSnapshot {
  workspaceId: string;
  schemaVersion: number;
  drawings: Drawing[];
  savedAt: number;
}

/**
 * The only persistence seam. Store and UI code never touch localStorage,
 * IndexedDB, or fetch directly, so swapping this adapter is the whole
 * local -> hosted migration.
 */
export interface WorkspaceRepository {
  load(workspaceId: string): Promise<WorkspaceSnapshot | null>;
  save(snapshot: WorkspaceSnapshot): Promise<void>;
}
