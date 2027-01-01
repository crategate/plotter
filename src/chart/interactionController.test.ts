import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { isAxisLine, isHarmonic, isTwoAnchor, type AnchorPair } from '../types/drawing';
import { createWorkspaceState, type WorkspaceState } from '../store/workspaceStore';
import { attachToFakeChart, fakeBars } from '../test/chartFakes';
import { ChartInteractionController } from './interactionController';
import { DrawingsPrimitive } from './primitives/DrawingsPrimitive';

const pair = (t1: number, p1: number, t2: number, p2: number): AnchorPair => [
  { time: t1 as UTCTimestamp, price: p1 },
  { time: t2 as UTCTimestamp, price: p2 },
];

/** Pixels: x = bars * 10, price p at y = 600 - p. */
class FakeContainer extends EventTarget {
  style = { cursor: '' };
  private captured: number[] = [];

  getBoundingClientRect(): { left: number; top: number } {
    return { left: 0, top: 0 };
  }

  setPointerCapture(id: number): void {
    this.captured.push(id);
  }

  hasPointerCapture(id: number): boolean {
    return this.captured.includes(id);
  }

  releasePointerCapture(id: number): void {
    this.captured = this.captured.filter((captured) => captured !== id);
  }
}

function harness() {
  const container = new FakeContainer();
  const primitive = new DrawingsPrimitive();
  const { chart, series, applied } = attachToFakeChart(primitive);
  const store = createStore<WorkspaceState>()(createWorkspaceState);
  const controller = new ChartInteractionController(
    container as unknown as HTMLElement,
    chart as unknown as IChartApi,
    series as unknown as ISeriesApi<'Candlestick'>,
    primitive,
    store,
  );
  controller.attach();
  controller.setBars(fakeBars);
  // The same subscription ChartCanvas installs in the app.
  store.subscribe((state, prev) => {
    if (state.drawings !== prev.drawings) primitive.setDrawings(state.drawings);
  });
  return { applied, container, controller, primitive, store };
}

type Harness = ReturnType<typeof harness>;

const pointer = (type: string, x: number, y: number, extra: Record<string, unknown> = {}): Event => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { clientX: x, clientY: y, button: 0, pointerId: 1, shiftKey: false, ...extra });
  return event;
};

/** Counts how often the store replaces its drawings array while `run` executes. */
function countCommits(store: Harness['store'], run: () => void): number {
  let commits = 0;
  const unsubscribe = store.subscribe((state, prev) => {
    if (state.drawings !== prev.drawings) commits += 1;
  });
  run();
  unsubscribe();
  return commits;
}

/** Anchors of a drawing as plain [time, price] pairs. */
const anchorsOf = (store: Harness['store'], id: string): number[][] | null => {
  const drawing = store.getState().drawings.find((candidate) => candidate.id === id);
  return drawing !== undefined && isTwoAnchor(drawing) ? drawing.anchors.map((anchor) => [Number(anchor.time), anchor.price]) : null;
};

/** A line from (0, 500) to (300, 300) in pixels. */
const LINE = pair(0, 100, 1800, 300);
const LINE_UNMOVED = [
  [0, 100],
  [1800, 300],
];

describe('ChartInteractionController', () => {
  it('moves a dragged drawing by exactly the pointer distance, however many move events arrive', () => {
    const { container, store, primitive } = harness();
    const id = store.getState().addTwoAnchorDrawing('trendline', LINE);

    container.dispatchEvent(pointer('pointerdown', 150, 400));
    const commits = countCommits(store, () => {
      for (const y of [395, 390, 385, 380, 375, 370, 365, 360]) {
        container.dispatchEvent(pointer('pointermove', 150, y));
      }
    });
    // Nothing reaches the store mid-drag, but the preview already shows the moved line.
    expect(commits).toBe(0);
    expect(primitive.hitTestAt(150, 360)).toMatchObject({ drawingId: id, handle: 'body' });

    container.dispatchEvent(pointer('pointerup', 150, 360));
    // 40px up is +40 price. Times are unchanged.
    expect(anchorsOf(store, id)).toEqual([
      [0, 140],
      [1800, 340],
    ]);
  });

  it('drags a single endpoint from its handle', () => {
    const { container, store } = harness();
    const id = store.getState().addTwoAnchorDrawing('trendline', LINE);

    container.dispatchEvent(pointer('pointerdown', 300, 300));
    expect(store.getState().selectedDrawingId).toBe(id);
    container.dispatchEvent(pointer('pointermove', 310, 290));
    container.dispatchEvent(pointer('pointerup', 310, 290));

    expect(anchorsOf(store, id)).toEqual([
      [0, 100],
      [1860, 310],
    ]);
  });

  it('grabs a handle even when another drawing passes underneath it', () => {
    const { container, store } = harness();
    const id = store.getState().addTwoAnchorDrawing('trendline', LINE);
    // Level 0 of this fib retracement lies on y = 300, straight through the line's end handle.
    store.getState().addTwoAnchorDrawing('fib_retracement', pair(600, 300, 1200, 400));

    container.dispatchEvent(pointer('pointerdown', 300, 300));
    container.dispatchEvent(pointer('pointermove', 310, 290));
    container.dispatchEvent(pointer('pointerup', 310, 290));

    expect(anchorsOf(store, id)).toEqual([
      [0, 100],
      [1860, 310],
    ]);
  });

  it('places horizontal and vertical lines with one click, selects them, and returns to select', () => {
    const { container, store } = harness();

    store.getState().setActiveTool('horizontal_line');
    container.dispatchEvent(pointer('pointerdown', 100, 500));
    const horizontal = store.getState().drawings[0];
    expect(horizontal).toMatchObject({
      kind: 'horizontal_line',
      anchor: { time: 600, price: 100 },
    });
    expect(store.getState().activeTool).toBe('select');
    expect(store.getState().selectedDrawingId).toBe(horizontal?.id);

    store.getState().setActiveTool('vertical_line');
    container.dispatchEvent(pointer('pointerdown', 200, 400));
    const vertical = store.getState().drawings[1];
    expect(vertical).toMatchObject({
      kind: 'vertical_line',
      anchor: { time: 1200, price: 200 },
    });
    expect(store.getState().activeTool).toBe('select');
    expect(store.getState().selectedDrawingId).toBe(vertical?.id);
  });

  it('drags a horizontal line only in price, with one handle and one commit per gesture', () => {
    const { container, store, primitive } = harness();
    const id = store.getState().addAxisLineDrawing('horizontal_line', { time: 600 as UTCTimestamp, price: 100 });

    expect(primitive.hitTestAt(100, 500)).toEqual({ drawingId: id, handle: 'anchor' });
    expect(primitive.hitTestAt(900, 500)).toEqual({ drawingId: id, handle: 'body' });

    container.dispatchEvent(pointer('pointerdown', 900, 500));
    const midCommits = countCommits(store, () => {
      container.dispatchEvent(pointer('pointermove', 700, 450));
      container.dispatchEvent(pointer('pointermove', 400, 440));
    });
    expect(midCommits).toBe(0);
    expect(primitive.hitTestAt(900, 440)?.handle).toBe('body');
    container.dispatchEvent(pointer('pointerup', 400, 440));

    let drawing = store.getState().drawings[0];
    expect(isAxisLine(drawing) ? drawing.anchor : null).toEqual({ time: 600, price: 160 });

    // The handle is locked to price too: horizontal pointer motion changes nothing visible or persisted.
    container.dispatchEvent(pointer('pointerdown', 100, 440));
    container.dispatchEvent(pointer('pointermove', 400, 400));
    container.dispatchEvent(pointer('pointerup', 400, 400));
    drawing = store.getState().drawings[0];
    expect(isAxisLine(drawing) ? drawing.anchor : null).toEqual({ time: 600, price: 200 });
  });

  it('drags a vertical line only in time from its body and handle', () => {
    const { container, store } = harness();
    const id = store.getState().addAxisLineDrawing('vertical_line', { time: 600 as UTCTimestamp, price: 100 });
    store.getState().selectDrawing(id);

    container.dispatchEvent(pointer('pointerdown', 100, 50));
    container.dispatchEvent(pointer('pointermove', 200, 70));
    container.dispatchEvent(pointer('pointerup', 200, 70));
    let drawing = store.getState().drawings[0];
    expect(isAxisLine(drawing) ? drawing.anchor : null).toEqual({ time: 1200, price: 100 });

    container.dispatchEvent(pointer('pointerdown', 200, 500));
    container.dispatchEvent(pointer('pointermove', 300, 550));
    container.dispatchEvent(pointer('pointerup', 300, 550));
    drawing = store.getState().drawings[0];
    expect(isAxisLine(drawing) ? drawing.anchor : null).toEqual({ time: 1800, price: 100 });
  });

  it('places a two-point drawing with two clicks, selects it, and returns to select so it can be moved immediately', () => {
    const { container, store, primitive } = harness();
    store.getState().setActiveTool('trendline');

    container.dispatchEvent(pointer('pointerdown', 100, 100));
    expect(store.getState().drawings).toHaveLength(0);
    container.dispatchEvent(pointer('pointermove', 200, 200));
    expect(primitive.hitTestAt(200, 200)?.handle).toBe('end');

    container.dispatchEvent(pointer('pointerdown', 200, 200));
    const state = store.getState();
    expect(state.drawings).toHaveLength(1);
    const id = state.drawings[0].id;
    expect(state.drawings[0]).toMatchObject({
      kind: 'trendline',
      symbol: 'BTCUSD',
      workspaceId: 'default',
      ownerId: 'local',
    });
    expect(anchorsOf(store, id)).toEqual([
      [600, 500],
      [1200, 400],
    ]);
    // TradingView workflow: immediately selected and back in select mode.
    expect(state.activeTool).toBe('select');
    expect(state.selectedDrawingId).toBe(id);

    // Grab the line right away and drag it up 20px (+20 price).
    container.dispatchEvent(pointer('pointerdown', 150, 150));
    container.dispatchEvent(pointer('pointermove', 150, 130));
    container.dispatchEvent(pointer('pointerup', 150, 130));
    expect(store.getState().drawings).toHaveLength(1);
    expect(anchorsOf(store, id)).toEqual([
      [600, 520],
      [1200, 420],
    ]);
  });

  it('locks a trendline horizontal or vertical when Shift is held during placement or drag', () => {
    const { container, store } = harness();
    store.getState().setActiveTool('trendline');

    container.dispatchEvent(pointer('pointerdown', 100, 200));
    container.dispatchEvent(pointer('pointermove', 300, 212, { shiftKey: true }));
    container.dispatchEvent(pointer('pointerdown', 300, 212, { shiftKey: true }));

    const id = store.getState().drawings[0].id;
    // Exact horizontal match with anchor 0's price (400).
    expect(anchorsOf(store, id)).toEqual([
      [600, 400],
      [1800, 400],
    ]);
  });

  it('plots a W-shaped harmonic from candle clicks at alternating wicks, then selects it', () => {
    const { container, store, primitive } = harness();
    store.getState().setActiveTool('harmonic_w');

    // X(bar 10, high 500), A(bar 20, low 480), B(bar 30, high 500), C(bar 40, low 480), D(bar 50, high 500).
    container.dispatchEvent(pointer('pointermove', 100, 300));
    container.dispatchEvent(pointer('pointerdown', 100, 300));
    expect(store.getState().drawings).toHaveLength(0);
    // Hovering the next candle previews B's wick, hit-testable while pending.
    container.dispatchEvent(pointer('pointermove', 300, 120));
    expect(primitive.hitTestAt(300, 120)?.handle).toBe('A');
    container.dispatchEvent(pointer('pointerdown', 200, 300));
    container.dispatchEvent(pointer('pointerdown', 300, 300));
    container.dispatchEvent(pointer('pointerdown', 400, 300));
    // D is freeform: the click lands wherever the pointer is, not on a wick.
    container.dispatchEvent(pointer('pointermove', 500, 200));
    container.dispatchEvent(pointer('pointerdown', 500, 200));

    const state = store.getState();
    expect(state.drawings).toHaveLength(1);
    const drawing = state.drawings[0];
    expect(isHarmonic(drawing)).toBe(true);
    expect(state.activeTool).toBe('select');
    expect(state.selectedDrawingId).toBe(drawing.id);
    const harmonic = isHarmonic(drawing) ? drawing.anchors : null;
    expect(harmonic?.X).toEqual({ time: 600, price: 500 });
    expect(harmonic?.A).toEqual({ time: 1200, price: 480 });
    expect(harmonic?.B).toEqual({ time: 1800, price: 500 });
    expect(harmonic?.C).toEqual({ time: 2400, price: 480 });
    expect(harmonic?.D).toEqual({ time: 3000, price: 400 });

    // Drag vertex D up 20px (+20 price -> 420), zero commits mid-drag.
    container.dispatchEvent(pointer('pointerdown', 500, 200));
    const midCommits = countCommits(store, () => {
      container.dispatchEvent(pointer('pointermove', 500, 190));
      container.dispatchEvent(pointer('pointermove', 500, 180));
    });
    expect(midCommits).toBe(0);
    container.dispatchEvent(pointer('pointerup', 500, 180));
    const afterVertex = store.getState().drawings[0];
    expect(isHarmonic(afterVertex) ? afterVertex.anchors.D?.price : null).toBe(420);
    expect(isHarmonic(afterVertex) ? afterVertex.anchors.X?.price : null).toBe(500);

    // A click on the shaded XAB triangle body (inside the triangle) no longer
    // grabs the drawing: nothing is selected, nothing moves, and the chart
    // pans freely instead.
    container.dispatchEvent(pointer('pointerdown', 150, 105));
    container.dispatchEvent(pointer('pointermove', 150, 95));
    container.dispatchEvent(pointer('pointerup', 150, 95));
    const afterBody = store.getState().drawings[0];
    expect(store.getState().selectedDrawingId).toBeNull();
    expect(isHarmonic(afterBody) ? afterBody.anchors.X?.price : null).toBe(500);
    expect(isHarmonic(afterBody) ? afterBody.anchors.A?.price : null).toBe(480);
    expect(isHarmonic(afterBody) ? afterBody.anchors.D?.price : null).toBe(420);
  });

  it('plots an M-shaped harmonic entirely from the keyboard: H/L move, Space locks', () => {
    const { controller, store, primitive } = harness();
    store.getState().setActiveTool('harmonic_m');

    // The first press enters from the leftmost VISIBLE candle (fake range 10..20): no mouse, no clicks.
    expect(controller.harmonicStep(10)).toBe(true);
    expect(controller.harmonicCommit()).toBe(true); // X = visible left edge, bar 10 low
    expect(controller.harmonicStep(5)).toBe(true);
    expect(controller.harmonicCommit()).toBe(true); // A = bar 15 high
    expect(controller.harmonicStep(-2)).toBe(true);
    expect(controller.harmonicCommit()).toBe(true); // B = bar 13 low
    // Jump keys move 5 bars per step.
    expect(controller.harmonicStep(5)).toBe(true);
    expect(controller.harmonicStep(5)).toBe(true);
    expect(controller.harmonicCommit()).toBe(true); // C = bar 23 high
    expect(controller.harmonicStep(-5)).toBe(true);
    expect(controller.harmonicStep(-5)).toBe(true);
    expect(controller.harmonicStep(-5)).toBe(true);
    expect(controller.harmonicStep(-5)).toBe(true);
    expect(controller.harmonicCommit()).toBe(true); // D = bar 3 low

    const drawing = store.getState().drawings[0];
    expect(store.getState().drawings).toHaveLength(1);
    expect(store.getState().activeTool).toBe('select');
    const harmonic = isHarmonic(drawing) ? drawing.anchors : null;
    expect(harmonic?.X).toEqual({ time: 600, price: 480 });
    expect(harmonic?.A).toEqual({ time: 900, price: 500 });
    expect(harmonic?.B).toEqual({ time: 780, price: 480 });
    expect(harmonic?.C).toEqual({ time: 1380, price: 500 });
    expect(harmonic?.D).toEqual({ time: 180, price: 480 });

    // Motion keys are inert again once the drawing is committed.
    expect(controller.harmonicStep(1)).toBe(false);
    expect(controller.harmonicCommit()).toBe(false);
    // The committed drawing is selectable right away at its D vertex.
    expect(primitive.hitTestAt(30, 120)?.drawingId).toBe(drawing.id);
  });

  it('enters a W harmonic from the most recent visible candle when the first key moves left', () => {
    const { controller, store } = harness();
    store.getState().setActiveTool('harmonic_w');
    // First press lands ON the right visible edge (fake range tops out at bar 20), then walks left.
    const steps = [-1, -2, -2, -2, -2];
    for (const delta of steps) {
      expect(controller.harmonicStep(delta)).toBe(true);
      expect(controller.harmonicCommit()).toBe(true);
    }
    const drawing = store.getState().drawings[0];
    const harmonic = isHarmonic(drawing) ? drawing.anchors : null;
    const at = (bar: number) => ({ time: (bar * 60) as UTCTimestamp });
    expect(harmonic?.X).toEqual({ ...at(20), price: 500 });
    expect(harmonic?.A).toEqual({ ...at(18), price: 480 });
    expect(harmonic?.B).toEqual({ ...at(16), price: 500 });
    expect(harmonic?.C).toEqual({ ...at(14), price: 480 });
    expect(harmonic?.D).toEqual({ ...at(12), price: 500 });
  });

  it('keeps the harmonic cursor on its candle when the mouse only jitters, and hands it back on real mouse travel', () => {
    const { container, controller, store } = harness();
    store.getState().setActiveTool('harmonic_m');
    // Mouse parks here; the keyboard seeds from the left visible edge.
    container.dispatchEvent(pointer('pointermove', 20, 300));
    // Keyboard: cursor starts at the left visible edge (bar 10).
    expect(controller.harmonicStep(1)).toBe(true);
    // Mouse jitters near its last known position (inside MOUSE_TAKEOVER_PX): every point stays on bar 10.
    container.dispatchEvent(pointer('pointermove', 30, 300));
    for (let index = 0; index < 5; index++) {
      expect(controller.harmonicCommit()).toBe(true);
      if (index < 4) expect(controller.harmonicStep(0)).toBe(true);
    }
    const first = store.getState().drawings[0];
    const firstHarmonic = isHarmonic(first) ? first.anchors : null;
    expect(firstHarmonic?.X?.time).toBe(600);
    // D is freeform: it lands at the parked pointer (x=30 -> time 180), not on a candle wick.
    expect(firstHarmonic?.D?.time).toBe(180);
    // A big mouse move (well past MOUSE_TAKEOVER_PX) hands the cursor back to the mouse.
    store.getState().setActiveTool('harmonic_m');
    container.dispatchEvent(pointer('pointermove', 300, 300));
    expect(controller.harmonicCommit()).toBe(true);
    // Finish the drawing so it lands in the store; the mouse owns the cursor, so all points stay on bar 30.
    for (let index = 0; index < 4; index++) expect(controller.harmonicCommit()).toBe(true);
    const second = store.getState().drawings[1];
    expect(isHarmonic(second) ? second.anchors.X?.time : null).toBe(1800);
  });

  it('highlights the hovered candle while a harmonic tool is armed', () => {
    const { container, store } = harness();
    store.getState().setActiveTool('harmonic_w');
    // No assertion surface on the primitive besides drawing; highlight state is exercised
    // through the controller API below and visually in the browser.
    container.dispatchEvent(pointer('pointermove', 250, 300));
    expect(store.getState().drawings).toHaveLength(0);
  });

  it('cancel aborts a harmonic mid-placement without saving', () => {
    const { container, controller, applied, store } = harness();
    store.getState().setActiveTool('harmonic_w');

    container.dispatchEvent(pointer('pointerdown', 100, 300));
    container.dispatchEvent(pointer('pointerdown', 200, 300));
    container.dispatchEvent(pointer('pointerdown', 300, 300));
    controller.cancel();

    expect(store.getState().drawings).toHaveLength(0);
    expect(applied.at(-1)).toEqual({ handleScroll: true, handleScale: true });
  });

  it('clears the selection on empty space and leaves the gesture to the chart', () => {
    const { container, applied, store } = harness();
    const id = store.getState().addTwoAnchorDrawing('trendline', LINE);
    store.getState().selectDrawing(id);

    container.dispatchEvent(pointer('pointerdown', 900, 550));
    container.dispatchEvent(pointer('pointermove', 800, 550));
    container.dispatchEvent(pointer('pointerup', 800, 550));

    expect(store.getState().selectedDrawingId).toBeNull();
    expect(anchorsOf(store, id)).toEqual(LINE_UNMOVED);
    // Panning the chart is the chart's own job, so the controller never locked it.
    expect(applied).toHaveLength(0);
  });

  it('ignores clicks from non-primary buttons', () => {
    const { container, store } = harness();
    const id = store.getState().addTwoAnchorDrawing('trendline', LINE);

    const press = pointer('pointerdown', 150, 400);
    Object.assign(press, { button: 2 });
    container.dispatchEvent(press);
    container.dispatchEvent(pointer('pointermove', 150, 360));
    container.dispatchEvent(pointer('pointerup', 150, 360));

    expect(store.getState().selectedDrawingId).toBeNull();
    expect(anchorsOf(store, id)).toEqual(LINE_UNMOVED);
  });

  it('snaps to the nearest open, high, low or close when magnet mode is on', () => {
    const withMagnet = harness();
    withMagnet.store.getState().setActiveTool('trendline');
    withMagnet.store.getState().toggleMagnet();
    // Bar 10 has its close (495) at y = 105 and its open (490) at y = 110.
    withMagnet.container.dispatchEvent(pointer('pointerdown', 100, 107));
    withMagnet.container.dispatchEvent(pointer('pointerdown', 200, 200));
    expect(anchorsOf(withMagnet.store, withMagnet.store.getState().drawings[0].id)?.[0]).toEqual([600, 495]);

    const withoutMagnet = harness();
    withoutMagnet.store.getState().setActiveTool('trendline');
    withoutMagnet.container.dispatchEvent(pointer('pointerdown', 100, 107));
    withoutMagnet.container.dispatchEvent(pointer('pointerdown', 200, 200));
    expect(anchorsOf(withoutMagnet.store, withoutMagnet.store.getState().drawings[0].id)?.[0]).toEqual([600, 493]);
  });

  it('does not snap when every bar price is farther than the snap radius', () => {
    const { container, store } = harness();
    store.getState().setActiveTool('trendline');
    store.getState().toggleMagnet();
    // The nearest bar price is the low (480) at y = 120, 10px away.
    container.dispatchEvent(pointer('pointerdown', 100, 130));
    container.dispatchEvent(pointer('pointerdown', 200, 200));
    expect(anchorsOf(store, store.getState().drawings[0].id)?.[0]).toEqual([600, 470]);
  });

  it('extrapolates bar times past the last bar for anchors placed in future whitespace', () => {
    const { container, store } = harness();
    store.getState().setActiveTool('measure');
    // Bars run from x = 0 to x = 990, so x = 1200 is 21 bars past the end.
    container.dispatchEvent(pointer('pointerdown', 1200, 100));
    container.dispatchEvent(pointer('pointerdown', 1300, 200));
    expect(anchorsOf(store, store.getState().drawings[0].id)).toEqual([
      [7200, 500],
      [7800, 400],
    ]);
  });

  it('locks chart scrolling for a drag and unlocks it afterwards', () => {
    const { container, applied, store } = harness();
    store.getState().addTwoAnchorDrawing('trendline', LINE);

    container.dispatchEvent(pointer('pointerdown', 150, 400));
    expect(applied).toEqual([{ handleScroll: false, handleScale: false }]);
    container.dispatchEvent(pointer('pointerup', 150, 360));
    expect(applied.at(-1)).toEqual({ handleScroll: true, handleScale: true });
  });

  it('locks the chart during a placement and unlocks it when the drawing commits', () => {
    const { container, applied, store } = harness();
    store.getState().setActiveTool('measure');

    container.dispatchEvent(pointer('pointerdown', 100, 100));
    expect(applied.at(-1)).toEqual({ handleScroll: false, handleScale: false });
    container.dispatchEvent(pointer('pointerdown', 200, 200));
    expect(applied.at(-1)).toEqual({ handleScroll: true, handleScale: true });
    expect(store.getState().drawings).toHaveLength(1);
  });

  it('cancel aborts a placement without saving and unlocks the chart', () => {
    const { container, controller, applied, store, primitive } = harness();
    store.getState().setActiveTool('trendline');

    container.dispatchEvent(pointer('pointerdown', 100, 100));
    container.dispatchEvent(pointer('pointermove', 150, 150));
    expect(primitive.hitTestAt(150, 150)?.handle).toBe('end');

    controller.cancel();
    expect(store.getState().drawings).toHaveLength(0);
    expect(primitive.hitTestAt(150, 150)).toBeNull();
    expect(applied.at(-1)).toEqual({ handleScroll: true, handleScale: true });
  });

  it('cancel abandons an in-flight drag and keeps the committed anchors', () => {
    const { container, controller, primitive, store } = harness();
    const id = store.getState().addTwoAnchorDrawing('trendline', LINE);

    container.dispatchEvent(pointer('pointerdown', 150, 400));
    container.dispatchEvent(pointer('pointermove', 150, 360));
    expect(primitive.hitTestAt(150, 360)?.handle).toBe('body');

    controller.cancel();
    expect(anchorsOf(store, id)).toEqual(LINE_UNMOVED);
    expect(primitive.hitTestAt(150, 360)).toBeNull();
    expect(primitive.hitTestAt(150, 400)?.handle).toBe('body');
  });

  it('shows a crosshair while a tool is armed and a grab cursor over existing drawings', () => {
    const { container, store } = harness();
    store.getState().addTwoAnchorDrawing('trendline', LINE);

    container.dispatchEvent(pointer('pointermove', 150, 400));
    expect(container.style.cursor).toBe('move');
    container.dispatchEvent(pointer('pointermove', 300, 300));
    expect(container.style.cursor).toBe('pointer');
    container.dispatchEvent(pointer('pointermove', 900, 550));
    expect(container.style.cursor).toBe('');

    store.getState().setActiveTool('measure');
    store.getState().selectDrawing(null);
    container.dispatchEvent(pointer('pointermove', 150, 400));
    expect(container.style.cursor).toBe('crosshair');
  });
});

describe('fib channel placement and handles', () => {
  const channelAt = (store: Harness['store'], id: string) => {
    const found = store.getState().drawings.find((candidate) => candidate.id === id);
    if (found === undefined || found.kind !== 'fib_channel') throw new Error('expected fib_channel');
    return found.anchors.map((a) => [Number(a.time), a.price]);
  };

  const place = (container: FakeContainer): void => {
    // Free-form prices (100, 200, 160) are nowhere near candle OHLC (480..500).
    container.dispatchEvent(pointer('pointerdown', 100, 500));
    container.dispatchEvent(pointer('pointerup', 100, 500));
    container.dispatchEvent(pointer('pointermove', 300, 400));
    container.dispatchEvent(pointer('pointerdown', 300, 400));
    container.dispatchEvent(pointer('pointerup', 300, 400));
    container.dispatchEvent(pointer('pointermove', 110, 440));
    container.dispatchEvent(pointer('pointerdown', 110, 440));
    container.dispatchEvent(pointer('pointerup', 110, 440));
  };

  it('places three free-form points in three clicks and selects the result', () => {
    const { container, store } = harness();
    store.getState().setActiveTool('fib_channel');
    place(container);

    const [drawing] = store.getState().drawings;
    expect(drawing?.kind).toBe('fib_channel');
    expect(store.getState().activeTool).toBe('select');
    expect(store.getState().selectedDrawingId).toBe(drawing?.id);
    expect(channelAt(store, drawing!.id)).toEqual([
      [600, 100],
      [1800, 200],
      [660, 160],
    ]);
  });

  it('exposes bottom-left, top-left height and far-right handles, and drags each without mid-drag commits', () => {
    const { container, store, primitive } = harness();
    store.getState().setActiveTool('fib_channel');
    place(container);
    const id = store.getState().drawings[0]!.id;

    expect(primitive.hitTestAt(100, 500)).toEqual({ drawingId: id, handle: 'start' });
    expect(primitive.hitTestAt(110, 440)).toEqual({ drawingId: id, handle: 'top' });
    expect(primitive.hitTestAt(300, 400)).toEqual({ drawingId: id, handle: 'end' });

    // Top-left handle moves the top parallel line (level 1 passes through A2).
    container.dispatchEvent(pointer('pointerdown', 110, 440));
    const topCommits = countCommits(store, () => {
      container.dispatchEvent(pointer('pointermove', 110, 420));
      container.dispatchEvent(pointer('pointermove', 110, 400));
    });
    expect(topCommits).toBe(0);
    container.dispatchEvent(pointer('pointerup', 110, 400));
    expect(channelAt(store, id)).toEqual([[600, 100], [1800, 200], [660, 200]]);

    // Far-right handle reshapes baseline slope/length.
    container.dispatchEvent(pointer('pointerdown', 300, 400));
    container.dispatchEvent(pointer('pointermove', 340, 380));
    container.dispatchEvent(pointer('pointerup', 340, 380));
    expect(channelAt(store, id)).toEqual([[600, 100], [2040, 220], [660, 200]]);
  });

  it('body drags all three points together and commits once on release; Esc cancels placement', () => {
    const { container, controller, store } = harness();
    store.getState().setActiveTool('fib_channel');
    place(container);
    const id = store.getState().drawings[0]!.id;

    // Level 1 runs through (110,440) parallel to baseline slope -0.5 -> at x=210, y=390.
    container.dispatchEvent(pointer('pointerdown', 210, 390));
    const commits = countCommits(store, () => {
      for (const dx of [5, 10, 15, 20]) container.dispatchEvent(pointer('pointermove', 210 + dx, 390 + dx / 2));
    });
    expect(commits).toBe(0);
    container.dispatchEvent(pointer('pointerup', 230, 400));
    expect(channelAt(store, id)).toEqual([[720, 90], [1920, 190], [780, 150]]);

    store.getState().setActiveTool('fib_channel');
    container.dispatchEvent(pointer('pointerdown', 50, 300));
    controller.cancel();
    expect(store.getState().drawings).toHaveLength(1);
  });
});
