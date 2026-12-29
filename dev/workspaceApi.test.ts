import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { HttpWorkspaceRepository } from '../src/storage/httpRepository';
import type { WorkspaceSnapshot } from '../src/storage/repository';
import { DEFAULT_INDICATORS } from '../src/types/indicator';
import { plotterWorkspacePlugin, serveWorkspace, WorkspaceFiles, workspaceDataDir, workspaceIdAt } from './workspaceApi';
import { WORKSPACE_SCHEMA_VERSION } from '../src/storage/repository';

const SNAPSHOT: WorkspaceSnapshot = {
  workspaceId: 'default',
  schemaVersion: 1,
  drawings: [],
  symbol: 'AAPL',
  timeframe: '1h',
  watchlist: ['SPY'],
  savedAt: 1,
};

const tempDir = () => mkdtemp(join(tmpdir(), 'plotter-'));

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await tempDir();
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe('workspace routes and files', () => {
  it('resolves the data folder from the platform and lets PLOTTER_DATA_DIR override it', () => {
    expect(workspaceDataDir({}, '/home/k', 'linux')).toBe('/home/k/.local/share/plotter/workspaces');
    expect(workspaceDataDir({ XDG_DATA_HOME: '/xdg' }, '/home/k', 'linux')).toBe('/xdg/plotter/workspaces');
    expect(workspaceDataDir({}, '/Users/k', 'darwin')).toBe('/Users/k/Library/Application Support/plotter/workspaces');
    expect(workspaceDataDir({ PLOTTER_DATA_DIR: '/elsewhere' }, '/home/k', 'linux')).toBe('/elsewhere');
  });

  it('addresses a workspace by a plain id only', () => {
    expect(workspaceIdAt('/api/workspaces/default')).toBe('default');
    expect(workspaceIdAt('/api/workspaces/my_list-1')).toBe('my_list-1');
    expect(workspaceIdAt('/api/workspaces')).toBeNull();
    expect(workspaceIdAt('/api/workspaces/')).toBeNull();
    expect(workspaceIdAt('/api/workspaces/a%2Fb')).toBeNull();
    expect(workspaceIdAt('/src/main.tsx')).toBeNull();
    // Dot segments are gone by the time the id is read, so there is nothing to climb out with.
    expect(workspaceIdAt(new URL('/api/workspaces/../secret', 'http://localhost').pathname)).toBeNull();
  });

  it('round-trips a workspace through disk and reports a missing one', async () => {
    await withTempDir(async (dir) => {
      const files = new WorkspaceFiles(dir);
      expect(await files.read('default')).toBeNull();

      await files.write('default', SNAPSHOT);
      expect(await files.read('default')).toEqual(SNAPSHOT);
      expect(JSON.parse(await readFile(join(dir, 'default.json'), 'utf8'))).toEqual(SNAPSHOT);
    });
  });

  it('only stores a snapshot addressed to the workspace it is sent to', async () => {
    await withTempDir(async (dir) => {
      const files = new WorkspaceFiles(dir);
      const put = (body: unknown) => serveWorkspace(files, { method: 'PUT', id: 'default', body });

      expect((await put({ workspaceId: 'other', drawings: [] })).status).toBe(400);
      expect((await put({ workspaceId: 'default' })).status).toBe(400);
      expect((await put('not even an object')).status).toBe(400);
      expect(await files.read('default')).toBeNull();

      expect((await put(SNAPSHOT)).status).toBe(204);
      expect((await serveWorkspace(files, { method: 'GET', id: 'default' })).body).toEqual(SNAPSHOT);
      expect((await serveWorkspace(files, { method: 'GET', id: 'missing' })).status).toBe(404);
      expect((await serveWorkspace(files, { method: 'DELETE', id: 'default' })).status).toBe(405);
    });
  });
});

describe('workspace API on the dev server', () => {
  let dir: string;
  let server: ViteDevServer;
  let url: string;

  beforeAll(async () => {
    dir = await tempDir();
    server = await createServer({
      configFile: false,
      root: dir,
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true },
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
      plugins: [plotterWorkspacePlugin(join(dir, 'data'))],
    });
    await server.listen();
    url = server.resolvedUrls?.local?.[0] ?? '';
  });

  afterAll(async () => {
    await server?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('saves and loads a workspace through the repository the browser uses', async () => {
    const repository = new HttpWorkspaceRepository(`${url}api/workspaces`);
    expect(await repository.load('default')).toBeNull();

    await repository.save(SNAPSHOT, { keepalive: true });
    expect(await repository.load('default')).toEqual({ ...SNAPSHOT, schemaVersion: WORKSPACE_SCHEMA_VERSION, indicators: DEFAULT_INDICATORS });
    expect(JSON.parse(await readFile(join(dir, 'data', 'default.json'), 'utf8'))).toEqual(SNAPSHOT);
    expect(await repository.load('missing')).toBeNull();
  });

  it('accepts a write from its own origin and refuses one from another site', async () => {
    const target = `${url}api/workspaces/default`;
    const headers = { 'Content-Type': 'application/json' };
    const body = JSON.stringify({ ...SNAPSHOT, symbol: 'META' });

    const sameOrigin = await fetch(target, {
      method: 'PUT',
      headers: { ...headers, Origin: url.replace(/\/$/, '') },
      body,
    });
    expect(sameOrigin.status).toBe(204);

    const otherSite = await fetch(target, { method: 'PUT', headers: { ...headers, Origin: 'https://evil.example' }, body });
    expect(otherSite.status).toBe(403);

    const repository = new HttpWorkspaceRepository(`${url}api/workspaces`);
    expect((await repository.load('default'))?.symbol).toBe('META');
  });

  it('rejects a snapshot sent to the wrong workspace and a body that is not JSON', async () => {
    const put = (body: string) =>
      fetch(`${url}api/workspaces/default`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });

    expect((await put(JSON.stringify({ workspaceId: 'other', drawings: [] }))).status).toBe(400);
    expect((await put('{not json')).status).toBe(400);
  });
});

describe('concurrent workspace writes', () => {
  it('survives overlapping saves from multiple windows with no temp-file rename races', async () => {
    await withTempDir(async (dir) => {
      const files = new WorkspaceFiles(dir);
      await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          files.write('default', { ...SNAPSHOT, savedAt: index + 1, symbol: index % 2 === 0 ? 'NVDA' : 'GME' })),
      );
      const stored = (await files.read('default')) as WorkspaceSnapshot;
      expect(stored.workspaceId).toBe('default');
      // Rename order follows OS completion order, so any of the 20 complete snapshots may win.
      expect(Number.isInteger(stored.savedAt)).toBe(true);
      expect(stored.savedAt).toBeGreaterThanOrEqual(1);
      expect(stored.savedAt).toBeLessThanOrEqual(20);
      // Every temp file was renamed cleanly, none orphaned or half-written.
      expect(await readdir(dir)).toEqual(['default.json']);
    });
  });
});
