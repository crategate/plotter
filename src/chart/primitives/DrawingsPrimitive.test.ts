import type { UTCTimestamp } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { createAxisLineDrawing, createTwoAnchorDrawing, type AnchorPair, type Drawing } from '../../types/drawing';
import { attachToFakeChart, fakeBars, fakeRenderTarget } from '../../test/chartFakes';
import { DrawingsPrimitive } from './DrawingsPrimitive';

const pair = (t1: number, p1: number, t2: number, p2: number): AnchorPair => [
  { time: t1 as UTCTimestamp, price: p1 },
  { time: t2 as UTCTimestamp, price: p2 },
];
const scope = { symbol: 'BTCUSD', workspaceId: 'default', ownerId: 'local' };

// Pixels: x = time / 6, y = 600 - price.
const trendline = () => createTwoAnchorDrawing('trendline', pair(0, 100, 1800, 300), scope);
/** Its level 0 line lies on y = 300, straight through the trendline's end handle. */
const overlappingFib = () => createTwoAnchorDrawing('fib_retracement', pair(600, 300, 1200, 400), scope);

function armed(): DrawingsPrimitive {
  const primitive = new DrawingsPrimitive();
  attachToFakeChart(primitive);
  return primitive;
}

describe('DrawingsPrimitive', () => {
  it('renders a candle highlight and clears it without affecting hit tests', () => {
    const primitive = armed();
    primitive.setCandleHighlight({ index: 10, bar: fakeBars[10] });
    primitive.draw(fakeRenderTarget(1000, 600));
    expect(primitive.hitTestAt(100, 300)).toBeNull();
    primitive.setCandleHighlight(null);
    primitive.draw(fakeRenderTarget(1000, 600));
    // Setting the same index again is a no-op, not a repaint request loop.
    primitive.setCandleHighlight({ index: 5, bar: fakeBars[5] });
    primitive.setCandleHighlight({ index: 5, bar: fakeBars[5] });
  });

  it('lets an endpoint handle win over another drawing that overlaps it', () => {
    const primitive = armed();
    const line = trendline();
    const fib = overlappingFib();
    primitive.setDrawings([line, fib]);

    expect(primitive.hitTestAt(300, 300)).toEqual({ drawingId: line.id, handle: 'end' });
    // On the fib's level 0 line, away from the handle.
    expect(primitive.hitTestAt(500, 300)).toEqual({ drawingId: fib.id, handle: 'body' });
    expect(primitive.hitTestAt(150, 400)).toEqual({ drawingId: line.id, handle: 'body' });
    expect(primitive.hitTestAt(900, 50)).toBeNull();
  });

  it('prefers the top-most drawing when only bodies overlap', () => {
    const primitive = armed();
    const lower = trendline();
    const upper = createTwoAnchorDrawing('measure', pair(0, 100, 1800, 300), scope);
    primitive.setDrawings([lower, upper]);
    expect(primitive.hitTestAt(150, 500)?.drawingId).toBe(upper.id);
  });

  it('reports hits to the chart with a stable id, a cursor and top z-order', () => {
    const primitive = armed();
    const line = trendline();
    primitive.setDrawings([line]);
    expect(primitive.hitTest(300, 300)).toMatchObject({
      externalId: `${line.id}:end`,
      zOrder: 'top',
      cursorStyle: 'pointer',
      hitTestPriority: 2,
    });
    expect(primitive.hitTest(150, 400)).toMatchObject({ externalId: `${line.id}:body`, cursorStyle: 'move', hitTestPriority: 1 });
    expect(primitive.hitTest(900, 50)).toBeNull();
  });

  it('keeps its pane view array identical across updates, as the library caches by reference', () => {
    const primitive = armed();
    const views = primitive.paneViews();
    primitive.setDrawings([trendline()]);
    primitive.setSelected('x');
    primitive.setPending('measure', pair(0, 100, 600, 200));
    expect(primitive.paneViews()).toBe(views);
  });

  it('renders every drawing kind, a drag override and a placement preview without throwing', () => {
    const primitive = armed();
    const harmonic = {
      ...createTwoAnchorDrawing('measure', pair(0, 0, 0, 0), scope),
      kind: 'harmonic_xabcd' as const,
      anchors: {
        X: { time: 0 as UTCTimestamp, price: 100 },
        A: { time: 600 as UTCTimestamp, price: 200 },
        B: { time: 1200 as UTCTimestamp, price: 138.2 },
        C: { time: 1800 as UTCTimestamp, price: 180 },
        D: { time: 2400 as UTCTimestamp, price: 121.4 },
      },
    };
    const drawings: Drawing[] = [
      trendline(),
      overlappingFib(),
      createTwoAnchorDrawing('fib_timezone', pair(0, 100, 120, 100), scope),
      createTwoAnchorDrawing('measure', pair(600, 200, 1800, 500), scope),
      createAxisLineDrawing('horizontal_line', { time: 600 as UTCTimestamp, price: 250 }, scope),
      createAxisLineDrawing('vertical_line', { time: 1200 as UTCTimestamp, price: 250 }, scope),
      // Anchors past the loaded bars exercise the extrapolation path.
      createTwoAnchorDrawing('trendline', pair(9000, 100, 10800, 300), scope),
      harmonic,
    ];
    primitive.setDrawings(drawings);
    primitive.setSelected(drawings[0].id);
    primitive.setHovered(harmonic.id);
    primitive.setOverride(drawings[2].id, pair(0, 100, 240, 100));
    primitive.setOverride(drawings[4].id, { time: 600 as UTCTimestamp, price: 300 });
    primitive.setOverride(harmonic.id, { ...harmonic.anchors, D: { time: 2460 as UTCTimestamp, price: 125 } });
    primitive.setPending('harmonic_xabcd', { X: harmonic.anchors.X, A: harmonic.anchors.A, B: harmonic.anchors.B });
    expect(() => primitive.draw(fakeRenderTarget(1000, 600))).not.toThrow();

    primitive.setPending('trendline', pair(600, 200, 1200, 400));
    expect(() => primitive.draw(fakeRenderTarget(1000, 600))).not.toThrow();
    // The preview is grabbable like any other drawing while it is on screen.
    expect(primitive.hitTestAt(200, 200)?.handle).toBe('end');

    primitive.setPending('vertical_line', { time: 2400 as UTCTimestamp, price: 100 });
    expect(() => primitive.draw(fakeRenderTarget(1000, 600))).not.toThrow();
    expect(primitive.hitTestAt(400, 50)?.handle).toBe('body');
  });

  it('ignores work and hit tests once detached', () => {
    const primitive = armed();
    primitive.setDrawings([trendline()]);
    expect(primitive.hitTestAt(150, 400)).not.toBeNull();
    primitive.detached();
    expect(primitive.hitTestAt(150, 400)).toBeNull();
    expect(primitive.project).toBeNull();
    expect(() => primitive.draw(fakeRenderTarget(1000, 600))).not.toThrow();
  });
});
