import { describe, expect, it } from 'vitest';
import type { UTCTimestamp } from 'lightweight-charts';
import { createStore } from 'zustand/vanilla';
import { DEFAULT_WATCHLIST } from '../data/instruments';
import { isAxisLine, isHarmonic, isTwoAnchor, type AnchorPair, type Drawing, type HarmonicAnchors } from '../types/drawing';
import { TIMEFRAME_SECONDS } from '../types/market';
import { DEFAULT_THEME_ID, harmonicPopColorForSlot, paletteFor } from '../theme/palettes';
import { HISTORY_LIMIT, PASTE_OFFSET_BARS, createWorkspaceState, type WorkspaceState } from './workspaceStore';

const START = 1700000000;

const pair = (start = START): AnchorPair => [
  { time: start as UTCTimestamp, price: 100 },
  { time: (start + 3600) as UTCTimestamp, price: 110 },
];

const newStore = () => createStore<WorkspaceState>()(createWorkspaceState);
const ids = (store: WorkspaceState): (string | undefined)[] => store.drawings.map((drawing) => drawing.id);
const startTimeOf = (store: WorkspaceState, id: string | null | undefined): number | undefined => {
  const drawing = store.drawings.find((candidate) => candidate.id === id);
  if (drawing === undefined) return undefined;
  if (isAxisLine(drawing)) return Number(drawing.anchor.time);
  return isTwoAnchor(drawing) ? Number(drawing.anchors[0].time) : undefined;
};

describe('workspace store history', () => {
  it('keeps committed drawings cloneable — no store actions leak into them', () => {
    // A drawing that carries functions breaks BroadcastChannel structuredClone,
    // which throws inside set() and aborts the rest of every commit (the
    // "harmonics get stuck with the tool still armed" bug).
    const store = newStore();
    const harmonicAnchors: HarmonicAnchors = {
      X: { time: START as UTCTimestamp, price: 100 },
      A: { time: (START + 3600) as UTCTimestamp, price: 110 },
      B: { time: (START + 7200) as UTCTimestamp, price: 95 },
      C: { time: (START + 10800) as UTCTimestamp, price: 105 },
      D: { time: (START + 14400) as UTCTimestamp, price: 90 },
    };
    const harmonicId = store.getState().addHarmonicDrawing(harmonicAnchors);
    const trendlineId = store.getState().addTwoAnchorDrawing('trendline', pair());
    for (const id of [harmonicId, trendlineId]) {
      const drawing = store.getState().drawings.find((candidate) => candidate.id === id);
      expect(drawing).toBeDefined();
      if (drawing === undefined) throw new Error(`drawing ${id} missing`);
      expect(Object.values(drawing).some((value) => typeof value === 'function')).toBe(false);
      expect(() => structuredClone(drawing)).not.toThrow();
    }
  });

  it('walks back and forward through adds, drags and deletes', () => {
    const store = newStore();
    const first = store.getState().addTwoAnchorDrawing('trendline', pair());
    const second = store.getState().addTwoAnchorDrawing('measure', pair());
    store.getState().updateDrawingAnchors(first, pair(START + 100));
    store.getState().removeDrawing(second);
    expect(ids(store.getState())).toEqual([first]);

    store.getState().undo();
    expect(ids(store.getState())).toEqual([first, second]);
    store.getState().undo();
    expect(startTimeOf(store.getState(), first)).toBe(START);
    store.getState().undo();
    expect(ids(store.getState())).toEqual([first]);
    store.getState().undo();
    expect(ids(store.getState())).toEqual([]);
    expect(store.getState().past).toHaveLength(0);

    store.getState().redo();
    expect(ids(store.getState())).toEqual([first]);
    store.getState().redo();
    expect(ids(store.getState())).toEqual([first, second]);
    store.getState().redo();
    expect(startTimeOf(store.getState(), first)).toBe(START + 100);
    store.getState().redo();
    expect(ids(store.getState())).toEqual([first]);
    expect(store.getState().future).toHaveLength(0);
  });

  it('stops at both ends of the history', () => {
    const store = newStore();
    const before = store.getState();
    store.getState().undo();
    store.getState().redo();
    expect(store.getState()).toBe(before);

    const id = store.getState().addTwoAnchorDrawing('trendline', pair());
    store.getState().redo();
    expect(ids(store.getState())).toEqual([id]);
  });

  it('does not record a click that leaves the anchors where they were', () => {
    const store = newStore();
    const id = store.getState().addTwoAnchorDrawing('trendline', pair());
    const before = store.getState();

    // Same values in fresh objects, which is what the controller hands over on pointer up.
    store.getState().updateDrawingAnchors(id, [
      { time: START as UTCTimestamp, price: 100 },
      { time: (START + 3600) as UTCTimestamp, price: 110 },
    ]);
    expect(store.getState()).toBe(before);

    store.getState().updateDrawingAnchors('missing', pair(START + 100));
    expect(store.getState()).toBe(before);
  });

  it('drops the redo branch when a new change is made', () => {
    const store = newStore();
    store.getState().addTwoAnchorDrawing('trendline', pair());
    store.getState().undo();
    expect(store.getState().future).toHaveLength(1);

    const id = store.getState().addTwoAnchorDrawing('measure', pair());
    expect(store.getState().future).toHaveLength(0);
    store.getState().redo();
    expect(ids(store.getState())).toEqual([id]);
  });

  it('keeps a selection only while the drawing exists', () => {
    const store = newStore();
    const id = store.getState().addTwoAnchorDrawing('trendline', pair());
    store.getState().selectDrawing(id);
    store.getState().removeDrawing(id);
    expect(store.getState().selectedDrawingId).toBeNull();

    store.getState().undo();
    // The selection is not resurrected; the user sees it return unselected.
    expect(store.getState().selectedDrawingId).toBeNull();

    store.getState().selectDrawing(id);
    store.getState().undo();
    expect(store.getState().selectedDrawingId).toBeNull();
    store.getState().redo();
    expect(store.getState().selectedDrawingId).toBeNull();
  });

  it('forgets the oldest changes beyond the history limit', () => {
    const store = newStore();
    for (let index = 0; index < HISTORY_LIMIT + 10; index += 1) store.getState().addTwoAnchorDrawing('trendline', pair());

    expect(store.getState().past).toHaveLength(HISTORY_LIMIT);
    for (let index = 0; index < HISTORY_LIMIT; index += 1) store.getState().undo();
    expect(store.getState().drawings).toHaveLength(10);
  });

  it('supports undoable axis-line anchor updates without changing their kind', () => {
    const store = newStore();
    const id = store.getState().addAxisLineDrawing('horizontal_line', { time: START as UTCTimestamp, price: 100 });
    store.getState().updateAxisLineAnchor(id, { time: START as UTCTimestamp, price: 120 });
    expect(store.getState().drawings[0]).toMatchObject({ kind: 'horizontal_line', anchor: { time: START, price: 120 } });

    store.getState().undo();
    expect(store.getState().drawings[0]).toMatchObject({ kind: 'horizontal_line', anchor: { time: START, price: 100 } });
    store.getState().redo();
    expect(store.getState().drawings[0]).toMatchObject({ kind: 'horizontal_line', anchor: { time: START, price: 120 } });
  });

  it('seeds the next drawing of a kind with the last style overrides for that kind', () => {
    const store = newStore();
    const id = store.getState().addTwoAnchorDrawing('fib_retracement', pair());
    store.getState().updateDrawingStyle(id, { lineWidth: 3, fillOpacity: 0.2 });

    const nextId = store.getState().addTwoAnchorDrawing('fib_retracement', pair());
    expect(store.getState().drawings.find((d) => d.id === nextId)?.style).toMatchObject({ lineWidth: 3, fillOpacity: 0.2 });

    // A different kind does not inherit the retracement's picks.
    const trendId = store.getState().addTwoAnchorDrawing('trendline', pair());
    expect(store.getState().drawings.find((d) => d.id === trendId)?.style).toBeUndefined();

    // Reset clears the sticky defaults for that kind.
    store.getState().updateDrawingStyle(nextId, null);
    const afterResetId = store.getState().addTwoAnchorDrawing('fib_retracement', pair());
    expect(store.getState().drawings.find((d) => d.id === afterResetId)?.style).toBeUndefined();
  });

  it('supports harmonic creation, anchor updates, and undoable trendline extensions', () => {
    const store = newStore();
    const lineId = store.getState().addTwoAnchorDrawing('trendline', pair());
    store.getState().updateTrendline(lineId, { extendRight: true });
    expect(store.getState().drawings[0]).toMatchObject({ kind: 'trendline', extendLeft: false, extendRight: true });
    store.getState().undo();
    expect(store.getState().drawings[0]).toMatchObject({ kind: 'trendline', extendLeft: false, extendRight: false });

    const harmonicId = store.getState().addHarmonicDrawing({
      X: { time: START as UTCTimestamp, price: 100 },
      A: { time: (START + 3600) as UTCTimestamp, price: 200 },
    });
    const before = store.getState();
    // Unchanged update is a no-op.
    store.getState().updateHarmonicAnchors(harmonicId, {
      X: { time: START as UTCTimestamp, price: 100 },
      A: { time: (START + 3600) as UTCTimestamp, price: 200 },
    });
    expect(store.getState()).toBe(before);

    store.getState().updateHarmonicAnchors(harmonicId, {
      X: { time: START as UTCTimestamp, price: 105 },
      A: { time: (START + 3600) as UTCTimestamp, price: 200 },
    });
    expect(store.getState().drawings[1]).toMatchObject({ kind: 'harmonic_xabcd' });
    store.getState().undo();
    expect(store.getState().drawings[1]).toMatchObject({
      anchors: { X: { price: 100 }, A: { price: 200 } },
    });
  });
});

describe('workspace store clipboard', () => {
  it('gives a harmonic stacked on another the next pop-color slot so the two stay tellable apart', () => {
    const store = newStore();
    const byId = (id: string): Drawing => {
      const drawing = store.getState().drawings.find((candidate) => candidate.id === id);
      if (!drawing) throw new Error(`missing drawing ${id}`);
      return drawing;
    };
    const palette = paletteFor(DEFAULT_THEME_ID);
    const anchors = (offset: number): HarmonicAnchors => ({
      X: { time: (START + offset) as UTCTimestamp, price: 100 },
      A: { time: (START + offset + 3600) as UTCTimestamp, price: 200 },
      B: { time: (START + offset + 7200) as UTCTimestamp, price: 110 },
      C: { time: (START + offset + 10800) as UTCTimestamp, price: 210 },
      D: { time: (START + offset + 14400) as UTCTimestamp, price: 120 },
    });
    const first = store.getState().addHarmonicDrawing(anchors(0));
    expect(isHarmonic(store.getState().drawings[0]) ? store.getState().drawings[0].style?.line : null).toBeUndefined();
    // Overlapping in both time and price: second harmonic takes slot 1's alternate hue.
    const second = store.getState().addHarmonicDrawing(anchors(600));
    const secondDrawing = byId(second);
    expect(isHarmonic(secondDrawing) ? secondDrawing.style?.line : null).toBe(harmonicPopColorForSlot(palette, 1));
    // A third stacked harmonic takes slot 2.
    const third = store.getState().addHarmonicDrawing(anchors(1200));
    const thirdDrawing = byId(third);
    expect(isHarmonic(thirdDrawing) ? thirdDrawing.style?.line : null).toBe(harmonicPopColorForSlot(palette, 2));
    // Non-overlapping harmonic keeps the theme pop color (no style override).
    const far = store.getState().addHarmonicDrawing({
      X: { time: (START + 1000000) as UTCTimestamp, price: 100 },
      A: { time: (START + 1003600) as UTCTimestamp, price: 200 },
      B: { time: (START + 1007200) as UTCTimestamp, price: 110 },
      C: { time: (START + 1010800) as UTCTimestamp, price: 210 },
      D: { time: (START + 1014400) as UTCTimestamp, price: 120 },
    });
    const farDrawing = byId(far);
    expect(isHarmonic(farDrawing) ? farDrawing.style?.line : null).toBeUndefined();
    expect(first).toBeTruthy();
  });

  it('pastes onto the current symbol with a new identity, offset by ten bars of the current timeframe', () => {
    const store = newStore();
    const source = store.getState().addTwoAnchorDrawing('fib_retracement', pair());
    store.getState().selectDrawing(source);
    expect(store.getState().copySelected()).toBe(true);

    store.getState().setSymbol('AAPL');
    store.getState().setTimeframe('15m');
    const pasted = store.getState().paste();
    const { drawings } = store.getState();
    const copy = drawings[1];

    expect(drawings).toHaveLength(2);
    expect(pasted).toBe(copy?.id);
    expect(store.getState().selectedDrawingId).toBe(pasted);
    expect(copy).toMatchObject({ kind: 'fib_retracement', symbol: 'AAPL', workspaceId: 'default', ownerId: 'local' });
    expect(startTimeOf(store.getState(), pasted)).toBe(START + PASTE_OFFSET_BARS * TIMEFRAME_SECONDS['15m']);
    expect(copy !== undefined && isTwoAnchor(copy) ? copy.anchors[1].price : undefined).toBe(110);
    expect(drawings[0]).toMatchObject({ id: source, symbol: 'BTCUSD' });

    // The second copy steps one offset further, so pastes never land on top of each other.
    store.getState().paste();
    expect(startTimeOf(store.getState(), store.getState().drawings[2]?.id)).toBe(START + 2 * PASTE_OFFSET_BARS * TIMEFRAME_SECONDS['15m']);

    // Copying again starts the staircase over.
    store.getState().selectDrawing(source);
    store.getState().copySelected();
    store.getState().paste();
    const fourth = store.getState().drawings[3]?.id;
    expect(startTimeOf(store.getState(), fourth)).toBe(START + PASTE_OFFSET_BARS * TIMEFRAME_SECONDS['15m']);
  });

  it('copies, pastes and duplicates a horizontal line at the same visible price', () => {
    const store = newStore();
    const source = store.getState().addAxisLineDrawing('horizontal_line', { time: START as UTCTimestamp, price: 100 });
    store.getState().selectDrawing(source);
    expect(store.getState().copySelected()).toBe(true);

    const pasted = store.getState().paste();
    const duplicate = store.getState().duplicateSelected();
    const copies = store.getState().drawings.slice(1);
    expect(copies).toHaveLength(2);
    expect(copies.every((drawing) => isAxisLine(drawing) && drawing.anchor.price === 100)).toBe(true);
    expect(startTimeOf(store.getState(), pasted)).toBe(START + PASTE_OFFSET_BARS * TIMEFRAME_SECONDS['1h']);
    expect(startTimeOf(store.getState(), duplicate)).toBe(START + 2 * PASTE_OFFSET_BARS * TIMEFRAME_SECONDS['1h']);
    expect(new Set(store.getState().drawings.map((drawing) => drawing.id)).size).toBe(3);

    store.getState().removeDrawing(duplicate ?? '');
    expect(store.getState().drawings).toHaveLength(2);
    store.getState().undo();
    expect(store.getState().drawings).toHaveLength(3);
    store.getState().redo();
    expect(store.getState().drawings).toHaveLength(2);
  });

  it('cuts the selected drawing and keeps it on the clipboard', () => {
    const store = newStore();
    const id = store.getState().addTwoAnchorDrawing('trendline', pair());
    store.getState().selectDrawing(id);

    expect(store.getState().cutSelected()).toBe(true);
    expect(store.getState().drawings).toHaveLength(0);
    expect(store.getState().selectedDrawingId).toBeNull();
    expect(store.getState().paste()).not.toBeNull();
    expect(store.getState().drawings).toHaveLength(1);
    // Cut is one undo step, so undoing right after puts the original back.
    store.getState().undo();
    store.getState().undo();
    expect(ids(store.getState())).toEqual([id]);
  });

  it('has nothing to copy, cut or paste', () => {
    const store = newStore();
    expect(store.getState().copySelected()).toBe(false);
    expect(store.getState().cutSelected()).toBe(false);
    expect(store.getState().paste()).toBeNull();

    store.getState().addTwoAnchorDrawing('trendline', pair());
    expect(store.getState().copySelected()).toBe(false);
  });
});

describe('workspace store hydration and watchlist', () => {
  it('replaces the persisted state and clears the history', () => {
    const store = newStore();
    store.getState().addTwoAnchorDrawing('trendline', pair());
    store.getState().undo();
    const drawing = store.getState().addTwoAnchorDrawing('measure', pair());
    store.getState().selectDrawing(drawing);

    store.getState().hydrateWorkspace({ drawings: [], symbol: 'AAPL', timeframe: '1D', watchlist: ['SPY', 'BTCUSD'] });
    const state = store.getState();
    expect(state).toMatchObject({
      drawings: [],
      symbol: 'AAPL',
      timeframe: '1D',
      watchlist: ['SPY', 'BTCUSD'],
      selectedDrawingId: null,
      past: [],
      future: [],
    });
    store.getState().undo();
    expect(store.getState().drawings).toHaveLength(0);
  });

  it('keeps the current values where a snapshot has nothing, and rejects an unknown timeframe', () => {
    const store = newStore();
    store.getState().setSymbol('ETHUSD');
    store.getState().setTimeframe('4h');
    store.getState().addToWatchlist('ORCL');

    store.getState().hydrateWorkspace({ drawings: [] });
    expect(store.getState()).toMatchObject({ symbol: 'ETHUSD', timeframe: '4h', watchlist: [...DEFAULT_WATCHLIST, 'ORCL'] });

    store.getState().hydrateWorkspace({ drawings: [], timeframe: '2h' as never });
    expect(store.getState().timeframe).toBe('4h');
  });

  it('keeps My List separate from the shared list, deduplicated, and hydrates it', () => {
    const store = newStore();
    expect(store.getState().customWatchlist).toEqual([]);

    store.getState().addToCustomWatchlist('TLT');
    store.getState().addToCustomWatchlist('TLT');
    store.getState().addToCustomWatchlist('DOGEUSD');
    expect(store.getState().customWatchlist).toEqual(['TLT', 'DOGEUSD']);
    expect(store.getState().watchlist).toEqual([...DEFAULT_WATCHLIST]);

    store.getState().removeFromCustomWatchlist('TLT');
    store.getState().removeFromCustomWatchlist('NOT_THERE');
    expect(store.getState().customWatchlist).toEqual(['DOGEUSD']);

    store.getState().hydrateWorkspace({ drawings: [], customWatchlist: ['GLD'] });
    expect(store.getState().customWatchlist).toEqual(['GLD']);
  });

  it('starts with the default watchlist and lists each symbol once', () => {
    const store = newStore();
    expect(store.getState().watchlist).toEqual([...DEFAULT_WATCHLIST]);

    store.getState().addToWatchlist('DOTUSD');
    store.getState().addToWatchlist('DOTUSD');
    expect(store.getState().watchlist.filter((symbol) => symbol === 'DOTUSD')).toHaveLength(1);

    store.getState().removeFromWatchlist('DOTUSD');
    store.getState().removeFromWatchlist('NOT_THERE');
    expect(store.getState().watchlist).toEqual([...DEFAULT_WATCHLIST]);
    expect(store.getState().watchlistOpen).toBe(false);
    store.getState().toggleWatchlist();
    expect(store.getState().watchlistOpen).toBe(true);
  });

  it('hydrates, updates, adds and removes typed indicator settings', () => {
    const store = newStore();
    const custom = [{ id: 'custom-rsi', kind: 'rsi', period: 7, color: '#fff', enabled: false }] as const;
    store.getState().hydrateWorkspace({ drawings: [], indicators: [...custom] });
    expect(store.getState().indicators).toEqual(custom);

    store.getState().toggleIndicator('custom-rsi');
    expect(store.getState().indicators[0]).toMatchObject({ enabled: true });
    store.getState().updateIndicator({ ...custom[0], period: 21, enabled: true });
    expect(store.getState().indicators[0]).toMatchObject({ period: 21 });

    store.getState().addIndicator('ema');
    expect(store.getState().indicators.at(-1)).toMatchObject({ kind: 'ema', period: 20, enabled: true });
    store.getState().removeIndicator('custom-rsi');
    expect(store.getState().indicators.some((indicator) => indicator.id === 'custom-rsi')).toBe(false);
  });

  it('toggles numbered pane indicators by kind, re-creating the default when removed', () => {
    const store = newStore();

    store.getState().togglePaneIndicator('rsi');
    // RSI is enabled by default, so the first toggle turns it off.
    expect(store.getState().indicators.find((indicator) => indicator.kind === 'rsi')).toMatchObject({ enabled: false });
    store.getState().togglePaneIndicator('rsi');
    expect(store.getState().indicators.find((indicator) => indicator.kind === 'rsi')).toMatchObject({ enabled: true });

    store.getState().removeIndicator('macd-12-26-9');
    store.getState().togglePaneIndicator('macd');
    expect(store.getState().indicators.find((indicator) => indicator.kind === 'macd')).toMatchObject({ enabled: true, fastPeriod: 12 });
  });

  it('resets indicators to defaults on a ticker switch, and keeps custom benchmarks within one ticker', () => {
    const store = newStore();
    store.getState().toggleIndicator('rs-spy');
    expect(store.getState().indicators.find((indicator) => indicator.kind === 'relative_strength')).toMatchObject({ benchmark: 'BTCUSD' });

    // Switching tickers starts the chart on the default panes (RSI + ADX, RS off).
    store.getState().setSymbol('AAPL');
    expect(store.getState().indicators.find((indicator) => indicator.kind === 'relative_strength')).toMatchObject({ benchmark: 'SPY', enabled: false });
    expect(store.getState().indicators.find((indicator) => indicator.kind === 'rsi')).toMatchObject({ enabled: true });
    expect(store.getState().indicators.find((indicator) => indicator.kind === 'dmi')).toMatchObject({ enabled: true });

    // Within one ticker, a custom benchmark survives enable/disable toggles.
    const rs = store.getState().indicators.find((indicator) => indicator.kind === 'relative_strength');
    if (rs?.kind !== 'relative_strength') throw new Error('Missing RS config');
    store.getState().updateIndicator({ ...rs, benchmark: 'QQQ' });
    store.getState().toggleIndicator('rs-spy');
    store.getState().toggleIndicator('rs-spy');
    expect(store.getState().indicators.find((indicator) => indicator.kind === 'relative_strength')).toMatchObject({ benchmark: 'QQQ' });
    // Switching again resets back to the asset-class default benchmark.
    store.getState().setSymbol('BTCUSD');
    expect(store.getState().indicators.find((indicator) => indicator.kind === 'relative_strength')).toMatchObject({ benchmark: 'BTCUSD', enabled: false });
  });

  it('locks Treasury-yield charts to daily data, including hydrated workspaces', () => {
    const store = newStore();
    store.getState().setTimeframe('1h');
    store.getState().setSymbol('US5Y');
    expect(store.getState().timeframe).toBe('1D');
    store.getState().setTimeframe('15m');
    expect(store.getState().timeframe).toBe('1D');

    store.getState().hydrateWorkspace({ drawings: [], symbol: 'US10Y', timeframe: '1h' });
    expect(store.getState()).toMatchObject({ symbol: 'US10Y', timeframe: '1D' });
    store.getState().setSymbol('AAPL');
    store.getState().setTimeframe('15m');
    expect(store.getState().timeframe).toBe('15m');
  });
});

describe('drawing opacity defaults', () => {
  it('carries opacity (never color overrides) into the next drawing and resets cleanly', async () => {
    const { parseDrawingStyle } = await import('../types/drawing');
    expect(parseDrawingStyle({ opacity: 0.5, line: '#2962ff' })).toEqual({ opacity: 0.5, line: '#2962ff' });
    expect(parseDrawingStyle({ opacity: -0.1 })?.opacity).toBeUndefined();
    expect(parseDrawingStyle({ opacity: 1.4 })?.opacity).toBeUndefined();

    const store = newStore();
    const first = store.getState().addTwoAnchorDrawing('trendline', pair());
    store.getState().updateDrawingStyle(first, { line: '#2962ff', opacity: 0.4 });
    expect(store.getState().defaultDrawingOpacity).toBe(0.4);

    const second = store.getState().addFibChannelDrawing([
      { time: START as UTCTimestamp, price: 100 },
      { time: (START + 3600) as UTCTimestamp, price: 120 },
      { time: (START + 600) as UTCTimestamp, price: 130 },
    ]);
    const next = store.getState().drawings.find((d) => d.id === second);
    expect(next?.style).toEqual({ opacity: 0.4 });

    store.getState().updateDrawingStyle(second, null);
    expect(store.getState().defaultDrawingOpacity).toBe(1);
  });
});
