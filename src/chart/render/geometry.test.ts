import { describe, expect, it } from 'vitest';
import { formatDuration, formatPrice } from './drawDrawing';
import { distanceToSegment, lineEndpoints } from './geometry';

describe('lineEndpoints', () => {
  it('returns the anchors themselves when nothing is extended', () => {
    const [start, end] = lineEndpoints({ x: 10, y: 10 }, { x: 20, y: 20 }, false, false, 100, 50);
    expect([start, end]).toEqual([
      { x: 10, y: 10 },
      { x: 20, y: 20 },
    ]);
  });

  it('extends along the same slope to the viewport edges', () => {
    const [start, end] = lineEndpoints({ x: 10, y: 10 }, { x: 20, y: 20 }, true, true, 100, 50);
    expect(start).toEqual({ x: 0, y: 0 });
    expect(end).toEqual({ x: 100, y: 100 });
  });

  it('spans the full height for a vertical line', () => {
    const [start, end] = lineEndpoints({ x: 5, y: 5 }, { x: 5, y: 20 }, false, true, 100, 50);
    expect([start, end]).toEqual([
      { x: 5, y: 0 },
      { x: 5, y: 50 },
    ]);
  });

  it('leaves a zero-length line alone', () => {
    const [start, end] = lineEndpoints({ x: 5, y: 5 }, { x: 5, y: 5 }, true, true, 100, 50);
    expect([start, end]).toEqual([
      { x: 5, y: 5 },
      { x: 5, y: 5 },
    ]);
  });
});

describe('distanceToSegment', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 10, y: 0 };

  it('measures the distance to the closest point of the segment', () => {
    expect(distanceToSegment({ x: 5, y: 3 }, a, b)).toBe(3);
    expect(distanceToSegment({ x: 15, y: 4 }, a, b)).toBeCloseTo(Math.hypot(5, 4));
  });

  it('falls back to point distance for a zero-length segment', () => {
    expect(distanceToSegment({ x: 5, y: 3 }, a, a)).toBeCloseTo(Math.hypot(5, 3));
  });
});

describe('labels', () => {
  it('formats prices with precision suited to the magnitude', () => {
    expect(formatPrice(64123.456)).toBe('64123.5');
    expect(formatPrice(3421.4321)).toBe('3421.4');
    expect(formatPrice(145.678)).toBe('145.68');
    expect(formatPrice(0.00012345)).toBe('0.00012');
  });

  it('formats durations from whole seconds', () => {
    expect(formatDuration(90060)).toBe('1d 1h 1m');
    expect(formatDuration(3725)).toBe('1h 2m 5s');
    expect(formatDuration(0)).toBe('0s');
  });
});
