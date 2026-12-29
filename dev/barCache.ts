import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';

const DEFAULT_FRESH_MS = 10_000;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const REVALIDATE_HEADER = 'x-plotter-cache-revalidate';
export const CACHE_STATUS_HEADER = 'X-Plotter-Cache';

export interface BarCacheEntry {
  savedAt: number;
  body: string;
}

export interface BarCacheOptions {
  cacheDir?: string;
  freshMs?: number;
  now?: () => number;
  /** Injected in tests; defaults to a loopback HTTP GET back to this Vite server. */
  fetchFresh?: (pathAndQuery: string) => Promise<string | null>;
}

/** Only bar JSON endpoints — never arbitrary proxy paths. */
export function isCacheableBarUrl(pathname: string): boolean {
  return pathname === '/api/market/bars' || (pathname.startsWith('/api/backpack/') && pathname.endsWith('/klines'));
}

/**
 * Stable key per series/window-count. Backpack `startTime`/`endTime` shift every
 * second and would defeat caching, so they are dropped from the key (the body
 * carries its own bar timestamps and is refreshed in the background).
 */
export function barCacheKey(url: URL): string {
  const params = new URLSearchParams();
  for (const name of [...new Set(url.searchParams.keys())].sort()) {
    if (name === 'startTime' || name === 'endTime') continue;
    params.set(name, url.searchParams.get(name) ?? '');
  }
  return `${url.pathname}?${params.toString()}`;
}

function isValidBody(body: string | null): body is string {
  return body !== null && body.startsWith('[') && body.length <= MAX_BODY_BYTES;
}

/**
 * Stale-while-revalidate disk + memory cache for bar endpoints. Both fresh and
 * stale hits return cached bytes immediately, with stale hits kicking off one
 * deduplicated background refresh. Cold misses and refreshes fetch over a
 * loopback HTTP GET carrying a bypass header (so downstream routes and Vite's
 * Backpack proxy run unmodified) and store the returned JSON array.
 */
export function plotterBarCachePlugin(options: BarCacheOptions = {}): Plugin {
  const freshMs = options.freshMs ?? DEFAULT_FRESH_MS;
  const now = options.now ?? Date.now;
  const cacheDir = options.cacheDir ?? path.join(os.homedir(), '.local/share/plotter/bar-cache');
  const memory = new Map<string, BarCacheEntry>();
  const refreshing = new Map<string, Promise<string | null>>();
  let httpServerRef: { address(): unknown } | null = null;
  let dirEnsured = false;

  const fileFor = (key: string) => path.join(cacheDir, `${createHash('sha256').update(key).digest('hex').slice(0, 32)}.json`);

  const readEntry = async (key: string): Promise<BarCacheEntry | null> => {
    const inMemory = memory.get(key);
    if (inMemory !== undefined) return inMemory;
    try {
      const raw = await readFile(fileFor(key), 'utf8');
      const parsed = JSON.parse(raw) as BarCacheEntry;
      if (typeof parsed?.savedAt !== 'number' || typeof parsed?.body !== 'string') return null;
      memory.set(key, parsed);
      return parsed;
    } catch {
      return null;
    }
  };

  const store = (key: string, body: string): void => {
    const entry: BarCacheEntry = { savedAt: now(), body };
    memory.set(key, entry);
    try {
      if (!dirEnsured) {
        mkdirSync(cacheDir, { recursive: true });
        dirEnsured = true;
      }
      const target = fileFor(key);
      const tmp = `${target}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(entry));
      renameSync(tmp, target);
    } catch {
      // Disk persistence is best-effort; memory cache still serves this process.
    }
  };

  const defaultFetchFresh = async (pathAndQuery: string): Promise<string | null> => {
    const addr = httpServerRef?.address();
    const port = addr !== null && addr !== undefined && typeof addr === 'object' && 'port' in addr ? (addr as { port: number }).port : null;
    if (port === null) return null;
    try {
      const response = await fetch(`http://localhost:${port}${pathAndQuery}`, {
        headers: { [REVALIDATE_HEADER]: '1' },
        signal: AbortSignal.timeout(20_000),
      });
      return response.ok ? await response.text() : null;
    } catch {
      return null;
    }
  };
  const fetchFresh = options.fetchFresh ?? defaultFetchFresh;

  const fetchAndStore = (key: string, pathAndQuery: string): Promise<string | null> => {
    const existing = refreshing.get(key);
    if (existing !== undefined) return existing;
    const task = fetchFresh(pathAndQuery)
      .then((body) => {
        if (!isValidBody(body)) return null;
        store(key, body);
        return body;
      })
      .catch(() => null)
      .finally(() => refreshing.delete(key));
    refreshing.set(key, task);
    return task;
  };

  const sendJson = (response: ServerResponse, body: string, statusHeader: string): void => {
    response.statusCode = 200;
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader(CACHE_STATUS_HEADER, statusHeader);
    response.end(body);
  };

  const configure = (server: Pick<ViteDevServer, 'middlewares' | 'httpServer'>): void => {
    httpServerRef = server.httpServer ?? null;
    server.middlewares.use(async (request: IncomingMessage, response: ServerResponse, next: () => void) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (!isCacheableBarUrl(url.pathname) || request.method !== 'GET') {
        next();
        return;
      }
      // Loopback refresh requests run straight into the real route/proxy.
      if (request.headers[REVALIDATE_HEADER] === '1') {
        next();
        return;
      }

      const key = barCacheKey(url);
      const entry = await readEntry(key);
      if (entry !== null) {
        const isFresh = now() - entry.savedAt < freshMs;
        sendJson(response, entry.body, isFresh ? 'HIT' : 'STALE');
        if (!isFresh) void fetchAndStore(key, request.url ?? '/');
        return;
      }

      const body = await fetchAndStore(key, request.url ?? '/');
      if (body !== null) sendJson(response, body, 'MISS');
      else next();
    });
  };

  return {
    name: 'plotter-bar-cache',
    configureServer: configure,
    configurePreviewServer: configure,
  };
}
