import type { UTCTimestamp } from 'lightweight-charts';
import { describe, expect, it } from 'vitest';
import { createAxisLineDrawing, createTwoAnchorDrawing, type AnchorPair, type Drawing, type HarmonicDrawing, type TrendlineDrawing } from '../../types/drawing';
import { hitTestDrawing, HIT_TOLERANCE_PX, timezoneXs } from './hitTest';
import type { Projector } from './projector';

/** Maps time straight to x and price to an inverted y (price 100 sits on the top edge). */
const project: Projector = {
  anchor: (anchor) => ({ x: Number(anchor.time), y: 100 - anchor.price }),
  xOf: (time) => Number(time),
  xOfLogical: (logical) => logical * 10,
  yOf: (price) => 100 - price,
  barWidth: () => 10,
  barSeconds: () => 60,
};
const viewport = { width: 100, height: 100 };
const scope = { symbol: 'BTCUSD', workspaceId: 'default', ownerId: 'local' };

const pair = (t1: number, p1: number, t2: number, p2: number): AnchorPair => [
  { time: t1 as UTCTimestamp, price: p1 },
  { time: t2 as UTCTimestamp, price: p2 },
];

const hitAt = (drawing: Drawing, x: number, y: number) => hitTestDrawing(drawing, project, { x, y }, viewport)?.handle ?? null;

// From (10, 50) to (30, 30) in pixel space: a line of slope -1, i.e. y = 60 - x.
const line = (): TrendlineDrawing =>
  createTwoAnchorDrawing('trendline', pair(10, 50, 30, 70), scope) as TrendlineDrawing;

describe('hitTestDrawing', () => {
  it('gives endpoint handles a larger grab radius than the line', () => {
    expect(hitAt(line(), 11, 49)).toBe('start');
    expect(hitAt(line(), 30, 33)).toBe('end');
    // 13px from the start handle and about 9px off the line: outside both.
    expect(hitAt(line(), 10, 63)).toBeNull();
  });

  it('hits the body along the segment, within tolerance of the line', () => {
    expect(hitAt(line(), 20, 40)).toBe('body');
    // About 5.7px off the line.
    expect(hitAt(line(), 25.5, 42.5)).toBe('body');
    // About 7.8px off the line and more than 12px from both handles.
    expect(hitAt(line(), 25.5, 45.5)).toBeNull();
  });

  it('follows a trendline into extended space', () => {
    const extended: Drawing = { ...line(), extendLeft: true };
    // On the line's slope but left of the start anchor.
    expect(hitAt(line(), 0, 60)).toBeNull();
    expect(hitAt(extended, 0, 60)).toBe('body');
  });

  it('hits fib retracement levels from the left anchor rightward, with handles taking priority', () => {
    const fib = createTwoAnchorDrawing('fib_retracement', pair(10, 50, 30, 70), scope);
    // The 0.5 level sits at y = 40.
    expect(hitAt(fib, 20, 40)).toBe('body');
    // On a level too, but within the end handle's radius.
    expect(hitAt(fib, 25, 40)).toBe('end');
    // Below every level (the 0 level is at y = 50, 8px away).
    expect(hitAt(fib, 20, 58)).toBeNull();
    // Left of the left anchor.
    expect(hitAt(fib, 2, 40)).toBeNull();
  });

  it('hits fib time zone lines from step 0 onward, hits the baseline, and supports leftward projection', () => {
    const timezone = createTwoAnchorDrawing('fib_timezone', pair(0, 50, 120, 70), scope);
    expect(timezoneXs(timezone.anchors, project).slice(0, 6)).toEqual([0, 20, 40, 60, 100, 160]);
    expect(hitAt(timezone, 60, 77)).toBe('body');
    expect(hitAt(timezone, 70, 77)).toBeNull();
    // Baseline connecting anchor 0 (0, 50) and anchor 1 (120, 30) passes through (60, 40).
    expect(hitAt(timezone, 60, 40)).toBe('body');

    const leftward = createTwoAnchorDrawing('fib_timezone', pair(120, 50, 60, 70), scope);
    expect(timezoneXs(leftward.anchors, project).slice(0, 4)).toEqual([120, 110, 100, 90]);
  });

  it('hits a measure box anywhere inside it', () => {
    const measure = createTwoAnchorDrawing('measure', pair(10, 50, 30, 70), scope);
    expect(hitAt(measure, 20, 40)).toBe('body');
    expect(hitAt(measure, 40, 45)).toBeNull();
  });

  it('hits viewport-wide axis lines and their single anchor handle', () => {
    const horizontal = createAxisLineDrawing('horizontal_line', { time: 20 as UTCTimestamp, price: 60 }, scope);
    expect(hitAt(horizontal, 20, 40)).toBe('anchor');
    expect(hitAt(horizontal, 90, 40)).toBe('body');
    expect(hitAt(horizontal, 90, 47)).toBeNull();
    expect(hitTestDrawing(horizontal, project, { x: 90, y: 40 }, viewport, { parts: 'handle' })).toBeNull();

    const vertical = createAxisLineDrawing('vertical_line', { time: 40 as UTCTimestamp, price: 20 }, scope);
    expect(hitAt(vertical, 40, 80)).toBe('anchor');
    expect(hitAt(vertical, 40, 10)).toBe('body');
    expect(hitAt(vertical, 47, 10)).toBeNull();

    // A missing hidden coordinate does not hide the viewport-wide body.
    const noHiddenTime: Projector = { ...project, anchor: (anchor) => ({ x: null, y: 100 - anchor.price }) };
    expect(hitTestDrawing(horizontal, noHiddenTime, { x: 90, y: 40 }, viewport)?.handle).toBe('body');
    const noHiddenPrice: Projector = { ...project, anchor: (anchor) => ({ x: Number(anchor.time), y: null }) };
    expect(hitTestDrawing(vertical, noHiddenPrice, { x: 40, y: 10 }, viewport)?.handle).toBe('body');
  });

  it('hits harmonic vertex handles only — lines and triangles pass through to the chart', () => {
    const harmonic: HarmonicDrawing = {
      ...createTwoAnchorDrawing('measure', pair(0, 0, 0, 0), scope),
      kind: 'harmonic_xabcd',
      anchors: {
        X: { time: 10 as UTCTimestamp, price: 20 },
        A: { time: 30 as UTCTimestamp, price: 80 },
        B: { time: 50 as UTCTimestamp, price: 45 },
        C: { time: 70 as UTCTimestamp, price: 75 },
        D: { time: 90 as UTCTimestamp, price: 30 },
      },
    };
    // Vertex handles grab within their bonus radius.
    expect(hitAt(harmonic, 12, 78)).toBe('X');
    expect(hitAt(harmonic, 90, 70)).toBe('D');
    // Inside the shaded XAB triangle: geometry never grabs — the click pans the chart.
    expect(hitAt(harmonic, 30, 52)).toBeNull();
    // On the XB leg itself (1px off at (22, 71.5)), also a pass-through.
    expect(hitAt(harmonic, 22, 71.5)).toBeNull();
    // Far outside the pattern.
    expect(hitAt(harmonic, 5, 10)).toBeNull();
  });

  it('ignores drawings the chart cannot place', () => {
    const lost: Projector = { ...project, anchor: () => ({ x: null, y: null }) };
    expect(hitTestDrawing(line(), lost, { x: 20, y: 40 }, viewport)).toBeNull();
  });

  it('honours a custom tolerance', () => {
    // 5.7px off the line: a hit at the default tolerance, a miss at half of it.
    expect(hitAt(line(), 25.5, 42.5)).toBe('body');
    const tight = hitTestDrawing(line(), project, { x: 25.5, y: 42.5 }, viewport, { tolerance: HIT_TOLERANCE_PX / 2 });
    expect(tight).toBeNull();
  });

  it('can restrict a hit test to handles or to the body', () => {
    // 9px off the end of the line, measured along its perpendicular: inside the handle's grab radius, outside the line's tolerance.
    expect(hitTestDrawing(line(), project, { x: 36.5, y: 36.5 }, viewport, { parts: 'handle' })?.handle).toBe('end');
    expect(hitTestDrawing(line(), project, { x: 36.5, y: 36.5 }, viewport, { parts: 'body' })).toBeNull();
    // On the line body, nowhere near a handle.
    expect(hitTestDrawing(line(), project, { x: 20, y: 40 }, viewport, { parts: 'handle' })).toBeNull();
    expect(hitTestDrawing(line(), project, { x: 20, y: 40 }, viewport, { parts: 'body' })?.handle).toBe('body');
  });
});
