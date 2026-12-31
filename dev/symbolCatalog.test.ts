import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getSymbolCatalog, parseSymbolDirectory } from './symbolCatalog';

const NASDAQ_FIXTURE = [
  'Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares',
  'AAPL|Apple Inc. - Common Stock|Q|N|Q|100|N|N',
  'GEO|Geo Group Inc (The) REIT|Q|N|N|100|N|N',
  'AAAP|Pacer Barings CLO Market Flex ETF|G|N|N|100|Y|N',
  'TEST|Test Issue Company|Q|Y|N|100|N|N',
  'WARR|Some Company Warrant|Q|N|N|100|N|N',
  'BAD+|Plus Signed Symbol|Q|N|N|100|N|N',
].join('\n');

const OTHER_FIXTURE = [
  'ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol',
  'CRL|Charles River Laboratories International, Inc. Common Stock|N|CRL|N|40|N|CRL',
  'AAA|Alternative Access First Priority CLO Bond ETF|P|AAA|Y|100|N|AAA',
  'DUP|Duplicate Symbol Wins Nothing|N|DUP|N|100|N|DUP',
].join('\n');

function stubFetch(body: string, status = 200): typeof globalThis.fetch {
  return (async () => new Response(body, { status })) as unknown as typeof globalThis.fetch;
}

describe('parseSymbolDirectory', () => {
  it('parses both directory formats, filtering test issues, shell noise, and malformed symbols', () => {
    const entries = [...parseSymbolDirectory(NASDAQ_FIXTURE, 'ETF', 'Test Issue'), ...parseSymbolDirectory(OTHER_FIXTURE, 'ETF', 'Test Issue')];
    const symbols = entries.map((entry) => entry.symbol);
    expect(symbols).toContain('GEO');
    expect(symbols).toContain('CRL');
    expect(symbols).not.toContain('TEST');
    expect(symbols).not.toContain('WARR');
    expect(symbols).not.toContain('BAD+');
    const etfs = entries.filter((entry) => entry.assetClass === 'etf').map((entry) => entry.symbol);
    expect(etfs).toEqual(expect.arrayContaining(['AAAP', 'AAA']));
  });
});

describe('getSymbolCatalog', () => {
  it('merges both directories, first listing wins on duplicates', async () => {
    const entries = await getSymbolCatalog({
      responses: { nasdaqListed: NASDAQ_FIXTURE, otherListed: OTHER_FIXTURE },
    });
    const dup = entries.find((entry) => entry.symbol === 'DUP');
    expect(dup?.name).toBe('Duplicate Symbol Wins Nothing');
    expect(entries.some((entry) => entry.symbol === 'GEO')).toBe(true);
  });

  it('caches to disk and serves the stale cache when the network fails', async () => {
    const cacheFile = path.join(mkdtempSync(path.join(os.tmpdir(), 'plotter-catalog-')), 'catalog.json');
    const now = { value: 1_000_000 };
    let fetcher = stubFetch(NASDAQ_FIXTURE);

    const first = await getSymbolCatalog({ fetch: fetcher, now: () => now.value, cacheFile });
    expect(first.map((entry) => entry.symbol)).toContain('GEO');

    // Fresh cache: never touches a broken network.
    fetcher = (async () => {
      throw new Error('network must not be used');
    }) as unknown as typeof globalThis.fetch;
    now.value += 1000;
    expect(await getSymbolCatalog({ fetch: fetcher, now: () => now.value, cacheFile })).toEqual(first);

    // Expired cache with a failing network still serves the stale entries.
    now.value += 100 * 60 * 60 * 1000;
    const stale = await getSymbolCatalog({ fetch: fetcher, now: () => now.value, cacheFile });
    expect(stale.map((entry) => entry.symbol)).toContain('GEO');
  });

  it('throws when there is neither network nor cache', async () => {
    const cacheFile = path.join(mkdtempSync(path.join(os.tmpdir(), 'plotter-catalog-')), 'missing.json');
    await expect(getSymbolCatalog({ fetch: stubFetch('nope', 500), cacheFile })).rejects.toThrow(/HTTP 500|Symbol directory/);
  });
});
