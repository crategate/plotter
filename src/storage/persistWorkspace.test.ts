import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UTCTimestamp } from 'lightweight-charts';
import { createWorkspaceState, type WorkspaceState } from '../store/workspaceStore';
import { createTwoAnchorDrawing, DRAWING_SCHEMA_VERSION, type AnchorPair } from '../types/drawing';
import { createStore } from 'zustand/vanilla';
import { bindWorkspacePersistence } from './persistWorkspace';
import type { WorkspaceRepository, WorkspaceSnapshot } from './repository';

const pair: AnchorPair = [
  { time: 1700000000 as UTCTimestamp, price: 100 },
  { time: 1700003600 as UTCTimestamp, price: 110 },
];
const scope = { symbol: 'BTCUSD', workspaceId: 'default', ownerId: 'local' };

class InMemoryRepository implements WorkspaceRepository {
  saved: WorkspaceSnapshot[] = [];

  constructor(public readonly loaded: WorkspaceSnapshot | null = null) {}

  async load(): Promise<WorkspaceSnapshot | null> {
    return this.loaded;
  }

  async save(snapshot: WorkspaceSnapshot): Promise<void> {
    this.saved.push(snapshot);
  }
}

const newStore = () => createStore<WorkspaceState>()(createWorkspaceState);

describe('workspace persistence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('debounces saves and flushes the last change on dispose', async () => {
    const repository = new InMemoryRepository();
    const store = newStore();
    const dispose = bindWorkspacePersistence(store, repository, 400);

    store.getState().addTwoAnchorDrawing('trendline', pair);
    const measureId = store.getState().addTwoAnchorDrawing('measure', pair);

    await vi.advanceTimersByTimeAsync(399);
    expect(repository.saved).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(repository.saved).toHaveLength(1);
    expect(repository.saved[0]).toMatchObject({ workspaceId: 'default', schemaVersion: DRAWING_SCHEMA_VERSION });
    expect(repository.saved[0].drawings.map((drawing) => drawing.kind)).toEqual(['trendline', 'measure']);

    store.getState().removeDrawing(measureId);
    expect(repository.saved).toHaveLength(1);

    dispose();
    expect(repository.saved).toHaveLength(2);
    expect(repository.saved[1].drawings.map((drawing) => drawing.kind)).toEqual(['trendline']);
  });

  it('hydrates drawings from the repository when bound', async () => {
    const drawing = createTwoAnchorDrawing('trendline', pair, scope);
    const repository = new InMemoryRepository({
      workspaceId: 'default',
      schemaVersion: DRAWING_SCHEMA_VERSION,
      drawings: [drawing],
      savedAt: 0,
    });
    const store = newStore();

    bindWorkspacePersistence(store, repository);
    await vi.advanceTimersByTimeAsync(0);

    expect(store.getState().drawings).toEqual([drawing]);
  });

  it('does not save for unrelated state changes', async () => {
    const repository = new InMemoryRepository();
    const store = newStore();
    bindWorkspacePersistence(store, repository, 400);

    store.getState().toggleMagnet();
    store.getState().setActiveTool('trendline');
    store.getState().selectDrawing('missing');
    await vi.advanceTimersByTimeAsync(1000);

    expect(repository.saved).toHaveLength(0);
  });

  it('stops saving once disposed', async () => {
    const repository = new InMemoryRepository();
    const store = newStore();
    bindWorkspacePersistence(store, repository, 400)();

    store.getState().addTwoAnchorDrawing('trendline', pair);
    await vi.advanceTimersByTimeAsync(1000);

    expect(repository.saved).toHaveLength(0);
  });
});
