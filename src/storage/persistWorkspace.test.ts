import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UTCTimestamp } from 'lightweight-charts';
import { createStore } from 'zustand/vanilla';
import { createWorkspaceState, type WorkspaceState } from '../store/workspaceStore';
import { createAxisLineDrawing, createTwoAnchorDrawing, DRAWING_SCHEMA_VERSION, type AnchorPair } from '../types/drawing';
import { DEFAULT_INDICATORS } from '../types/indicator';
import { DevWorkspaceRepository } from './index';
import { LocalStorageWorkspaceRepository } from './localStorageRepository';
import { bindWorkspacePersistence, type PageLifecycle, type WorkspaceSyncChannel } from './persistWorkspace';
import { parseSnapshot, WORKSPACE_SCHEMA_VERSION, type SaveOptions, type WorkspaceRepository, type WorkspaceSnapshot } from './repository';

const pair: AnchorPair = [
  { time: 1700000000 as UTCTimestamp, price: 100 },
  { time: 1700003600 as UTCTimestamp, price: 110 },
];
const scope = { symbol: 'BTCUSD', workspaceId: 'default', ownerId: 'local' };

class InMemoryRepository implements WorkspaceRepository {
  saved: { snapshot: WorkspaceSnapshot; options?: SaveOptions }[] = [];
  failSave = false;
  failLoad = false;

  constructor(public loaded: WorkspaceSnapshot | null = null) {}

  async load(): Promise<WorkspaceSnapshot | null> {
    if (this.failLoad) throw new Error('load boom');
    return this.loaded;
  }

  async save(snapshot: WorkspaceSnapshot, options?: SaveOptions): Promise<void> {
    if (this.failSave) throw new Error('save boom');
    this.saved.push({ snapshot, options });
  }
}

class FakePage implements PageLifecycle {
  private listeners = new Set<() => void>();

  addEventListener(_type: 'pagehide', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'pagehide', listener: () => void): void {
    this.listeners.delete(listener);
  }

  hide(): void {
    for (const listener of this.listeners) listener();
  }
}

const newStore = () => createStore<WorkspaceState>()(createWorkspaceState);

describe('workspace persistence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('debounces saves and flushes the last change on dispose', async () => {
    const repository = new InMemoryRepository();
    const store = newStore();
    const dispose = bindWorkspacePersistence(store, repository, 400, null);
    await vi.advanceTimersByTimeAsync(0);

    store.getState().addTwoAnchorDrawing('trendline', pair);
    const measureId = store.getState().addTwoAnchorDrawing('measure', pair);

    await vi.advanceTimersByTimeAsync(399);
    expect(repository.saved).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(repository.saved).toHaveLength(1);
    expect(repository.saved[0]?.snapshot).toMatchObject({ workspaceId: 'default', schemaVersion: WORKSPACE_SCHEMA_VERSION });
    expect(repository.saved[0]?.snapshot.drawings.map((drawing) => drawing.kind)).toEqual(['trendline', 'measure']);
    expect(store.getState().persistenceStatus).toBe('saved');

    store.getState().removeDrawing(measureId);
    expect(repository.saved).toHaveLength(1);

    dispose();
    expect(repository.saved).toHaveLength(2);
    expect(repository.saved[1]?.snapshot.drawings.map((drawing) => drawing.kind)).toEqual(['trendline']);
  });

  it('hydrates drawings, symbol, timeframe and watchlist without saving them straight back', async () => {
    const drawing = createTwoAnchorDrawing('trendline', pair, scope);
    const repository = new InMemoryRepository({
      workspaceId: 'default',
      schemaVersion: DRAWING_SCHEMA_VERSION,
      drawings: [drawing],
      symbol: 'AAPL',
      timeframe: '4h',
      watchlist: ['SPY', 'AAPL'],
      customWatchlist: ['TLT'],
      savedAt: 0,
    });
    const store = newStore();

    bindWorkspacePersistence(store, repository, 400, null);
    await vi.advanceTimersByTimeAsync(1000);

    expect(store.getState()).toMatchObject({
      drawings: [drawing],
      symbol: 'AAPL',
      timeframe: '4h',
      watchlist: ['SPY', 'AAPL'],
      customWatchlist: ['TLT'],
    });
    expect(repository.saved).toHaveLength(0);
  });

  it('saves when symbol, timeframe or watchlist change', async () => {
    const repository = new InMemoryRepository();
    const store = newStore();
    bindWorkspacePersistence(store, repository, 100, null);
    await vi.advanceTimersByTimeAsync(0);

    store.getState().setSymbol('NVDA');
    store.getState().setTimeframe('1D');
    store.getState().addToWatchlist('ORCL');
    // RSI starts enabled by default; the toggle turns it off and the save reflects it.
    store.getState().toggleIndicator('rsi-14');
    await vi.advanceTimersByTimeAsync(100);

    expect(repository.saved).toHaveLength(1);
    expect(repository.saved[0]?.snapshot).toMatchObject({ symbol: 'NVDA', timeframe: '1D' });
    expect(repository.saved[0]?.snapshot.watchlist).toContain('ORCL');
    expect(repository.saved[0]?.snapshot.indicators?.find((indicator) => indicator.id === 'rsi-14')).toMatchObject({ enabled: false });
  });

  it('saves and hydrates the theme choice and rotation flag', async () => {
    const repository = new InMemoryRepository({
      workspaceId: 'default',
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      drawings: [],
      themeId: 'dracula',
      themeRotation: true,
      savedAt: 0,
    });
    const store = newStore();
    bindWorkspacePersistence(store, repository, 400, null);
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getState()).toMatchObject({ themeId: 'dracula', themeRotation: true });

    store.getState().cycleTheme();
    await vi.advanceTimersByTimeAsync(400);
    expect(repository.saved).toHaveLength(1);
    expect(repository.saved[0]?.snapshot.themeId).toBe(store.getState().themeId);
    expect(repository.saved[0]?.snapshot.themeRotation).toBe(false);
  });

  it('runs onHydrated once the initial load settles, with or without stored data', async () => {
    const repository = new InMemoryRepository(null);
    const store = newStore();
    let hydrated = 0;
    const dispose = bindWorkspacePersistence(store, repository, 400, null, () => {
      hydrated += 1;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(hydrated).toBe(1);
    dispose();
  });

  it('waits for initial load before saving, so defaults never overwrite stored data', async () => {
    let resolveLoad!: (snapshot: WorkspaceSnapshot | null) => void;
    const saved: WorkspaceSnapshot[] = [];
    const repository: WorkspaceRepository = {
      load: () => new Promise((resolve) => (resolveLoad = resolve)),
      save: async (snapshot) => {
        saved.push(snapshot);
      },
    };
    const store = newStore();
    bindWorkspacePersistence(store, repository, 50, null);

    store.getState().setSymbol('ETHUSD');
    await vi.advanceTimersByTimeAsync(500);
    expect(saved).toHaveLength(0);

    resolveLoad(null);
    await vi.advanceTimersByTimeAsync(50);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.symbol).toBe('ETHUSD');
  });

  it('flushes a pending save with keepalive when the page hides', async () => {
    const repository = new InMemoryRepository();
    const page = new FakePage();
    const store = newStore();
    bindWorkspacePersistence(store, repository, 400, page);
    await vi.advanceTimersByTimeAsync(0);

    store.getState().addTwoAnchorDrawing('trendline', pair);
    expect(repository.saved).toHaveLength(0);

    page.hide();
    expect(repository.saved).toHaveLength(1);
    expect(repository.saved[0]?.options).toEqual({ keepalive: true });
  });

  it('reports save and load failures through persistenceStatus', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const repository = new InMemoryRepository();
    repository.failSave = true;
    const store = newStore();
    bindWorkspacePersistence(store, repository, 50, null);
    await vi.advanceTimersByTimeAsync(0);

    store.getState().addTwoAnchorDrawing('trendline', pair);
    await vi.advanceTimersByTimeAsync(50);
    expect(store.getState().persistenceStatus).toBe('error');

    repository.failSave = false;
    store.getState().setSymbol('AAPL');
    await vi.advanceTimersByTimeAsync(50);
    expect(store.getState().persistenceStatus).toBe('saved');
    expect(errorSpy).toHaveBeenCalled();
  });

  it('does not save for unrelated state changes', async () => {
    const repository = new InMemoryRepository();
    const store = newStore();
    bindWorkspacePersistence(store, repository, 400, null);
    await vi.advanceTimersByTimeAsync(0);

    store.getState().toggleMagnet();
    store.getState().setActiveTool('trendline');
    store.getState().selectDrawing('missing');
    store.getState().toggleWatchlist();
    await vi.advanceTimersByTimeAsync(1000);

    expect(repository.saved).toHaveLength(0);
  });

  it('stops saving once disposed', async () => {
    const repository = new InMemoryRepository();
    const store = newStore();
    const dispose = bindWorkspacePersistence(store, repository, 400, null);
    await vi.advanceTimersByTimeAsync(0);
    dispose();

    store.getState().addTwoAnchorDrawing('trendline', pair);
    await vi.advanceTimersByTimeAsync(1000);

    expect(repository.saved).toHaveLength(0);
  });
});

describe('DevWorkspaceRepository and snapshot parsing', () => {
  it('imports once from browser storage when the file store is empty', async () => {
    const drawing = createTwoAnchorDrawing('trendline', pair, scope);
    const browserSnapshot: WorkspaceSnapshot = {
      workspaceId: 'default',
      schemaVersion: DRAWING_SCHEMA_VERSION,
      drawings: [drawing],
      savedAt: 1,
    };
    const files = new InMemoryRepository(null);
    const browser = new InMemoryRepository(browserSnapshot);
    const repository = new DevWorkspaceRepository(files, browser);

    expect(await repository.load('default')).toEqual(browserSnapshot);
    expect(files.saved).toHaveLength(1);
    expect(files.saved[0]?.snapshot).toEqual(browserSnapshot);

    // Once files have data, browser storage is ignored.
    const fileSnapshot: WorkspaceSnapshot = { ...browserSnapshot, symbol: 'NVDA' };
    files.loaded = fileSnapshot;
    expect(await repository.load('default')).toEqual(fileSnapshot);
    expect(files.saved).toHaveLength(1);
  });

  it('parses v1 snapshots, preserves drawings, and supplies default indicators', async () => {
    expect(parseSnapshot({ workspaceId: 'default', schemaVersion: DRAWING_SCHEMA_VERSION, drawings: [] })).toEqual({
      workspaceId: 'default',
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      drawings: [],
      savedAt: 0,
      indicators: DEFAULT_INDICATORS,
    });
    expect(parseSnapshot({ workspaceId: 'default', schemaVersion: 999, drawings: [] })).toBeNull();

    const backing = new Map<string, string>();
    const fakeStorage = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => {
        backing.set(key, value);
      },
    } as Storage;
    const local = new LocalStorageWorkspaceRepository(fakeStorage);
    backing.set('plotter:workspace:default', '{corrupt');
    expect(await local.load('default')).toBeNull();

    const snapshot: WorkspaceSnapshot = {
      workspaceId: 'default',
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      drawings: [],
      symbol: 'SPY',
      timeframe: '1D',
      watchlist: ['SPY'],
      indicators: DEFAULT_INDICATORS.map((indicator) => ({ ...indicator })),
      savedAt: 42,
    };
    await local.save(snapshot);
    expect(await local.load('default')).toEqual(snapshot);
  });

  it('round-trips axis-locked drawings through the current snapshot parser', () => {
    const horizontal = createAxisLineDrawing('horizontal_line', pair[0], scope);
    const vertical = createAxisLineDrawing('vertical_line', pair[1], scope);
    const parsed = parseSnapshot({ workspaceId: 'default', schemaVersion: WORKSPACE_SCHEMA_VERSION, drawings: [horizontal, vertical] });
    expect(parsed?.drawings).toEqual([horizontal, vertical]);
    expect(parsed?.drawings[0]).toHaveProperty('anchor');
    expect(parseSnapshot({
      workspaceId: 'default',
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      drawings: [{ ...horizontal, anchor: { ...horizontal.anchor, time: 1.5 as UTCTimestamp } }],
    })?.drawings).toEqual([]);
  });

  it('passes theme fields through parsing and drops junk theme values', () => {
    const themed = parseSnapshot({ workspaceId: 'default', schemaVersion: 2, drawings: [], themeId: 'dracula', themeRotation: true });
    expect(themed).toMatchObject({ schemaVersion: WORKSPACE_SCHEMA_VERSION, themeId: 'dracula', themeRotation: true });
    expect(parseSnapshot({ workspaceId: 'default', schemaVersion: 2, drawings: [], themeId: 42 })?.themeId).toBeUndefined();
    expect(parseSnapshot({ workspaceId: 'default', schemaVersion: 2, drawings: [], themeRotation: 'yes' })?.themeRotation).toBeUndefined();
  });

  it('re-validates drawing styles, keeping overrides and stripping junk keys', () => {
    const styled = { ...createTwoAnchorDrawing('trendline', pair, scope), style: { line: '#ff0000', lineWidth: 3, junk: 'nope' } };
    const parsed = parseSnapshot({ workspaceId: 'default', schemaVersion: WORKSPACE_SCHEMA_VERSION, drawings: [styled] });
    expect(parsed?.drawings[0]?.style).toEqual({ line: '#ff0000', lineWidth: 3 });

    const invalid = { ...styled, style: { lineWidth: 99 } };
    expect(
      parseSnapshot({ workspaceId: 'default', schemaVersion: WORKSPACE_SCHEMA_VERSION, drawings: [invalid] })?.drawings[0]?.style,
    ).toBeUndefined();
    expect(
      parseSnapshot({ workspaceId: 'default', schemaVersion: WORKSPACE_SCHEMA_VERSION, drawings: [{ ...styled, style: 'red' }] })?.drawings[0]
        ?.style,
    ).toBeUndefined();
  });
});

/** In-memory stand-in for one BroadcastChannel topic; delivers to every other open channel. */
class FakeChannelBus {
  private endpoints = new Set<(data: unknown) => void>();

  connect(): WorkspaceSyncChannel {
    let listener: ((data: unknown) => void) | null = null;
    const deliver = (data: unknown) => listener?.(data);
    this.endpoints.add(deliver);
    return {
      postMessage: (message) => {
        for (const endpoint of this.endpoints) if (endpoint !== deliver) endpoint(message);
      },
      onMessage: (next) => { listener = next; },
      close: () => { this.endpoints.delete(deliver); },
    };
  }
}

describe('multi-window workspace sync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('merges drawings across windows while keeping each window symbol, timeframe, and undo stack separate', async () => {
    const bus = new FakeChannelBus();
    const sharedDisk = new InMemoryRepository();
    const storeA = newStore();
    const storeB = newStore();
    const disposeA = bindWorkspacePersistence(storeA, sharedDisk, 400, null, undefined, () => bus.connect());
    const disposeB = bindWorkspacePersistence(storeB, sharedDisk, 400, null, undefined, () => bus.connect());
    await vi.advanceTimersByTimeAsync(0);

    storeA.getState().setSymbol('NVDA');
    storeB.getState().setSymbol('GME');
    await vi.advanceTimersByTimeAsync(400);

    const trendId = storeA.getState().addTwoAnchorDrawing('trendline', pair);
    expect(storeB.getState().drawings.map((drawing) => drawing.id)).toEqual([trendId]);
    expect(storeB.getState().past).toHaveLength(0);
    expect(storeB.getState().symbol).toBe('GME');

    const measureId = storeB.getState().addTwoAnchorDrawing('measure', pair);
    expect(storeA.getState().drawings).toHaveLength(2);

    // Both windows close with pending timers: each flushes its last snapshot, and
    // BOTH flushes must contain the merged drawings rather than clobbering the peer.
    disposeB();
    expect(sharedDisk.saved.at(-1)?.snapshot.drawings.map((drawing) => drawing.id).sort()).toEqual([trendId, measureId].sort());
    disposeA();
    expect(sharedDisk.saved.at(-1)?.snapshot.drawings.map((drawing) => drawing.id).sort()).toEqual([trendId, measureId].sort());
  });

  it('propagates deletes to other windows and never writes remote-applied state back as a new save', async () => {
    const bus = new FakeChannelBus();
    const sharedDisk = new InMemoryRepository();
    const storeA = newStore();
    const storeB = newStore();
    const disposeA = bindWorkspacePersistence(storeA, sharedDisk, 400, null, undefined, () => bus.connect());
    const disposeB = bindWorkspacePersistence(storeB, sharedDisk, 400, null, undefined, () => bus.connect());
    await vi.advanceTimersByTimeAsync(0);

    const id = storeA.getState().addTwoAnchorDrawing('trendline', pair);
    await vi.advanceTimersByTimeAsync(400);
    storeB.getState().removeDrawing(id);
    expect(storeA.getState().drawings).toHaveLength(0);

    // One save from B's delete lands on disk; A applies the remote patch without echoing a second save.
    await vi.advanceTimersByTimeAsync(1000);
    expect(sharedDisk.saved).toHaveLength(2);
    expect(sharedDisk.saved.at(-1)?.snapshot.drawings).toHaveLength(0);
    disposeA();
    disposeB();
    expect(sharedDisk.saved).toHaveLength(2);
  });

  it('hands a newly opened window live unsaved drawings from an already-open window without stealing its symbol', async () => {
    const bus = new FakeChannelBus();
    const storeA = newStore();
    const disposeA = bindWorkspacePersistence(storeA, new InMemoryRepository(), 400, null, undefined, () => bus.connect());
    await vi.advanceTimersByTimeAsync(0);

    storeA.getState().setSymbol('NVDA');
    const trendId = storeA.getState().addTwoAnchorDrawing('trendline', pair);
    const storeB = newStore();
    const disposeB = bindWorkspacePersistence(storeB, new InMemoryRepository(), 400, null, undefined, () => bus.connect());
    await vi.advanceTimersByTimeAsync(0);

    expect(storeB.getState().drawings.map((drawing) => drawing.id)).toEqual([trendId]);
    expect(storeA.getState().symbol).toBe('NVDA');
    disposeA();
    disposeB();
  });
});
