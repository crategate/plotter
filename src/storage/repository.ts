import { DRAWING_SCHEMA_VERSION, type Drawing } from '../types/drawing';
import { isTimeframe, type Timeframe } from '../types/market';

export interface WorkspaceSnapshot {
  workspaceId: string;
  schemaVersion: number;
  drawings: Drawing[];
  savedAt: number;
  /** The chart the user left off on and their watchlist. Snapshots from before these existed load with the defaults. */
  symbol?: string;
  timeframe?: Timeframe;
  watchlist?: string[];
}

export interface SaveOptions {
  /** The request has to outlive the page, as when flushing during unload. Browsers cap those at 64 KB. */
  keepalive?: boolean;
}

/**
 * The only persistence seam. Store and UI code never touch localStorage,
 * IndexedDB, or fetch directly, so swapping this adapter is the whole
 * local -> hosted migration.
 */
export interface WorkspaceRepository {
  load(workspaceId: string): Promise<WorkspaceSnapshot | null>;
  save(snapshot: WorkspaceSnapshot, options?: SaveOptions): Promise<void>;
}

const isString = (value: unknown): value is string => typeof value === 'string';

export function isDrawing(value: unknown): value is Drawing {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return isString(candidate.id) && isString(candidate.kind) && isString(candidate.symbol);
}

/**
 * Reads a snapshot of any age. Fields that are missing or malformed are left
 * out rather than failing the load. Returns null when it is not a snapshot
 * this version can read.
 */
export function parseSnapshot(value: unknown): WorkspaceSnapshot | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as Record<string, unknown>;
  // Snapshots from another schema version are dropped until a migration exists.
  if (!isString(candidate.workspaceId) || candidate.schemaVersion !== DRAWING_SCHEMA_VERSION) return null;
  if (candidate.drawings !== undefined && !Array.isArray(candidate.drawings)) return null;
  return {
    workspaceId: candidate.workspaceId,
    schemaVersion: DRAWING_SCHEMA_VERSION,
    drawings: Array.isArray(candidate.drawings) ? candidate.drawings.filter(isDrawing) : [],
    savedAt: typeof candidate.savedAt === 'number' ? candidate.savedAt : 0,
    ...(isString(candidate.symbol) ? { symbol: candidate.symbol } : {}),
    ...(isTimeframe(candidate.timeframe) ? { timeframe: candidate.timeframe } : {}),
    ...(Array.isArray(candidate.watchlist) ? { watchlist: candidate.watchlist.filter(isString) } : {}),
  };
}
