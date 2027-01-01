import {
  DRAWING_SCHEMA_VERSION,
  HARMONIC_POINTS,
  parseDrawingStyle,
  TWO_ANCHOR_KINDS,
  type Drawing,
} from '../types/drawing';
import { DEFAULT_INDICATORS, type IndicatorConfig } from '../types/indicator';
import { isTimeframe, type Timeframe } from '../types/market';
import { isWatchlistMode, type WatchlistMode } from '../data/watchlistModes';

export const WORKSPACE_SCHEMA_VERSION = 3;

export interface WorkspaceSnapshot {
  workspaceId: string;
  schemaVersion: number;
  drawings: Drawing[];
  savedAt: number;
  /** The chart the user left off on and their watchlist. Snapshots from before these existed load with the defaults. */
  symbol?: string;
  timeframe?: Timeframe;
  watchlist?: string[];
  watchlistMode?: WatchlistMode;
  customWatchlist?: string[];
  indicators?: IndicatorConfig[];
  /** Look and feel. Snapshots from before theming existed load with the default palette. */
  themeId?: string;
  /** When true, the theme advances to the next palette every day. */
  themeRotation?: boolean;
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
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function isAnchor(value: unknown): boolean {
  return isRecord(value) && isFiniteNumber(value.time) && Number.isSafeInteger(value.time) && value.time >= 0 && isFiniteNumber(value.price);
}

export function isDrawing(value: unknown): value is Drawing {
  if (!isRecord(value)) return false;
  if (!isString(value.id) || !isString(value.kind) || !isString(value.symbol)) return false;
  if (!isString(value.workspaceId) || !isString(value.ownerId) || value.schemaVersion !== DRAWING_SCHEMA_VERSION) return false;
  if (!isFiniteNumber(value.createdAt) || !isFiniteNumber(value.updatedAt)) return false;
  if (value.kind === 'harmonic_xabcd') {
    const anchors = value.anchors;
    return isRecord(anchors) && HARMONIC_POINTS.every((point) => {
      const anchor = anchors[point];
      return anchor === undefined || isAnchor(anchor);
    });
  }
  if (value.kind === 'fib_channel') {
    return Array.isArray(value.anchors) && value.anchors.length === 3 && value.anchors.every(isAnchor) &&
      Array.isArray(value.levels) && value.levels.every(isFiniteNumber) &&
      typeof value.extendLeft === 'boolean' && typeof value.extendRight === 'boolean';
  }
  if (!(TWO_ANCHOR_KINDS as readonly string[]).includes(value.kind) && value.kind !== 'horizontal_line' && value.kind !== 'vertical_line') return false;
  if (value.kind === 'horizontal_line' || value.kind === 'vertical_line') return isAnchor(value.anchor);
  if (!Array.isArray(value.anchors) || value.anchors.length !== 2 || !value.anchors.every(isAnchor)) return false;
  if (value.kind === 'trendline') return typeof value.extendLeft === 'boolean' && typeof value.extendRight === 'boolean';
  if (value.kind === 'fib_retracement' || value.kind === 'fib_speed_fan') {
    return Array.isArray(value.levels) && value.levels.every(isFiniteNumber);
  }
  return true;
}

function parseIndicator(value: unknown): IndicatorConfig | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.kind) || typeof value.enabled !== 'boolean') return null;
  const base = { id: value.id, enabled: value.enabled };
  const color = isString(value.color) ? value.color : '#38bdf8';
  switch (value.kind) {
    case 'sma':
    case 'ema':
      return isFiniteNumber(value.period) && Number.isInteger(value.period) && value.period > 0
        ? { ...base, kind: value.kind, period: value.period, color }
        : null;
    case 'bollinger':
      return isFiniteNumber(value.period) && Number.isInteger(value.period) && value.period > 0 && isFiniteNumber(value.deviations) && value.deviations > 0
        ? { ...base, kind: value.kind, period: value.period, deviations: value.deviations, color }
        : null;
    case 'rsi':
      return isFiniteNumber(value.period) && Number.isInteger(value.period) && value.period > 0
        ? { ...base, kind: value.kind, period: value.period, color }
        : null;
    case 'macd':
      return isFiniteNumber(value.fastPeriod) && isFiniteNumber(value.slowPeriod) && isFiniteNumber(value.signalPeriod)
        && [value.fastPeriod, value.slowPeriod, value.signalPeriod].every((period) => Number.isInteger(period) && period > 0)
        ? { ...base, kind: value.kind, fastPeriod: value.fastPeriod, slowPeriod: value.slowPeriod, signalPeriod: value.signalPeriod }
        : null;
    case 'dmi':
      return isFiniteNumber(value.period) && Number.isInteger(value.period) && value.period > 0
        ? { ...base, kind: value.kind, period: value.period }
        : null;
    case 'relative_strength':
      return isString(value.benchmark) && value.benchmark.length > 0
        ? { ...base, kind: value.kind, benchmark: value.benchmark, color }
        : null;
    default:
      return null;
  }
}

/**
 * Reads current and older snapshots. Indicator settings, theming and drawing
 * styles were each additive migrations, not data migrations: existing drawings
 * survive unchanged.
 */
export function parseSnapshot(value: unknown): WorkspaceSnapshot | null {
  if (!isRecord(value)) return null;
  if (!isString(value.workspaceId) || (value.schemaVersion !== 1 && value.schemaVersion !== 2 && value.schemaVersion !== WORKSPACE_SCHEMA_VERSION)) return null;
  if (value.drawings !== undefined && !Array.isArray(value.drawings)) return null;
  const indicators = Array.isArray(value.indicators)
    ? value.indicators.map(parseIndicator).filter((indicator) => indicator !== null)
    : DEFAULT_INDICATORS.map((indicator) => ({ ...indicator }));
  return {
    workspaceId: value.workspaceId,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    // Styles are re-validated so junk keys in a workspace file never reach the canvas.
    drawings: (Array.isArray(value.drawings) ? value.drawings : []).flatMap((drawing) => {
      if (!isDrawing(drawing)) return [];
      // `style` may be undefined here, which strips an invalid override entirely.
      return [{ ...drawing, style: parseDrawingStyle((drawing as { style?: unknown }).style) }];
    }),
    savedAt: typeof value.savedAt === 'number' ? value.savedAt : 0,
    ...(isString(value.symbol) ? { symbol: value.symbol } : {}),
    ...(isTimeframe(value.timeframe) ? { timeframe: value.timeframe } : {}),
    ...(Array.isArray(value.watchlist) ? { watchlist: value.watchlist.filter(isString) } : {}),
    ...(isWatchlistMode(value.watchlistMode) ? { watchlistMode: value.watchlistMode } : {}),
    ...(Array.isArray(value.customWatchlist) ? { customWatchlist: value.customWatchlist.filter(isString) } : {}),
    indicators,
    ...(isString(value.themeId) ? { themeId: value.themeId } : {}),
    ...(typeof value.themeRotation === 'boolean' ? { themeRotation: value.themeRotation } : {}),
  };
}
