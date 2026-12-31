import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MarketFetch } from '../src/data/providerUtils';

export interface CatalogEntry {
  symbol: string;
  name: string;
  assetClass: 'stock' | 'etf';
}

const NASDAQ_LISTED_URL = 'https://www.nasdaqtrader.com/dynamic/symdir/nasdaqlisted.txt';
const OTHER_LISTED_URL = 'https://www.nasdaqtrader.com/dynamic/symdir/otherlisted.txt';
const DEFAULT_CACHE_FILE = path.join(os.homedir(), '.local/share/plotter/symbol-catalog.json');
/** One trading day; the directory only moves at listings/delistings pace. */
const REFRESH_MS = 24 * 60 * 60 * 1000;

/** Common shares and plain ETFs only: skip test issues and the warrant/right/unit shell noise. */
const SYMBOL_PATTERN = /^[A-Z]{1,5}$/;
const NOISE_NAME = /\b(warrants?|rights?|units?)\b/i;

export interface SymbolCatalogOptions {
  fetch?: MarketFetch;
  now?: () => number;
  cacheFile?: string;
  refreshMs?: number;
  /** In tests: serve these texts instead of the network. */
  responses?: { nasdaqListed?: string; otherListed?: string };
}

interface CacheFile {
  savedAt: number;
  entries: CatalogEntry[];
}

function field(row: Record<string, string>, ...names: string[]): string {
  for (const name of names) {
    const value = row[name];
    if (value !== undefined) return value;
  }
  return '';
}

/** Parses one Nasdaq Trader pipe-delimited directory into catalog entries. */
export function parseSymbolDirectory(text: string, etfColumn: string, testColumn: string): CatalogEntry[] {
  const [header, ...rows] = text.trim().split('\n');
  if (header === undefined) return [];
  const columns = header.split('|').map((name) => name.trim());
  const entries: CatalogEntry[] = [];
  for (const line of rows) {
    const values = line.split('|');
    const row: Record<string, string> = {};
    columns.forEach((column, index) => {
      row[column] = (values[index] ?? '').trim();
    });
    const symbol = field(row, 'Symbol', 'ACT Symbol').toUpperCase();
    const name = field(row, 'Security Name');
    if (!SYMBOL_PATTERN.test(symbol) || name === '') continue;
    if (field(row, testColumn).toUpperCase() !== 'N') continue;
    if (NOISE_NAME.test(name)) continue;
    entries.push({
      symbol,
      name,
      assetClass: field(row, etfColumn).toUpperCase() === 'Y' ? 'etf' : 'stock',
    });
  }
  return entries;
}

function readCache(cacheFile: string): CacheFile | null {
  try {
    return JSON.parse(readFileSync(cacheFile, 'utf8')) as CacheFile;
  } catch {
    return null;
  }
}

function storeCache(cacheFile: string, entries: CatalogEntry[]): void {
  try {
    mkdirSync(path.dirname(cacheFile), { recursive: true });
    const tmp = `${cacheFile}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ savedAt: Date.now(), entries } satisfies CacheFile));
    renameSync(tmp, cacheFile);
  } catch {
    // Disk persistence is best-effort; the in-memory value still serves this process.
  }
}

async function fetchDirectory(
  url: string,
  etfColumn: string,
  testColumn: string,
  options: SymbolCatalogOptions,
): Promise<CatalogEntry[]> {
  const fetcher = options.fetch ?? (globalThis.fetch.bind(globalThis) as MarketFetch);
  const response = await fetcher(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Symbol directory request failed with HTTP ${response.status}`);
  const text = await response.text();
  return parseSymbolDirectory(text, etfColumn, testColumn);
}

/**
 * The full US listed universe (stocks + ETFs) from the free Nasdaq Trader
 * directories, cached to disk and refreshed at most once per day. A failed
 * refresh keeps serving the stale cache; with no cache it throws.
 */
export async function getSymbolCatalog(options: SymbolCatalogOptions = {}): Promise<CatalogEntry[]> {
  const now = options.now ?? Date.now;
  const cacheFile = options.cacheFile ?? DEFAULT_CACHE_FILE;

  if (options.responses === undefined) {
    const cached = readCache(cacheFile);
    if (cached !== null && now() - cached.savedAt < (options.refreshMs ?? REFRESH_MS)) return cached.entries;
    try {
      const [nasdaq, other] = await Promise.all([
        fetchDirectory(NASDAQ_LISTED_URL, 'ETF', 'Test Issue', options),
        fetchDirectory(OTHER_LISTED_URL, 'ETF', 'Test Issue', options),
      ]);
      const merged = new Map<string, CatalogEntry>();
      for (const entry of [...nasdaq, ...other]) {
        if (!merged.has(entry.symbol)) merged.set(entry.symbol, entry);
      }
      const entries = [...merged.values()];
      if (entries.length === 0) throw new Error('Symbol directory came back empty');
      storeCache(cacheFile, entries);
      return entries;
    } catch (error) {
      if (cached !== null && cached.entries.length > 0) return cached.entries;
      throw error;
    }
  }

  // Injected responses (tests): no cache, pure parse of the fixture text.
  const merged = new Map<string, CatalogEntry>();
  const nasdaq = options.responses.nasdaqListed !== undefined
    ? parseSymbolDirectory(options.responses.nasdaqListed, 'ETF', 'Test Issue')
    : [];
  const other = options.responses.otherListed !== undefined
    ? parseSymbolDirectory(options.responses.otherListed, 'ETF', 'Test Issue')
    : [];
  for (const entry of [...nasdaq, ...other]) {
    if (!merged.has(entry.symbol)) merged.set(entry.symbol, entry);
  }
  return [...merged.values()];
}
