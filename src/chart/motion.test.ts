import { describe, expect, it } from 'vitest';
import { cubicBezier, MOTION } from './motion';

describe('motion curves', () => {
  it('pins endpoints and eases in AND out on every named curve', () => {
    for (const curve of Object.values(MOTION)) {
      expect(curve.css.startsWith('cubic-bezier(')).toBe(true);
      expect(curve.ease(0)).toBe(0);
      expect(curve.ease(1)).toBe(1);
      // Symmetric-ish ease-in-out: first quarter slower than linear, last quarter
      // closing the remaining distance without overshoot.
      expect(curve.ease(0.15)).toBeLessThan(0.15);
      expect(curve.ease(0.85)).toBeGreaterThan(0.85);
      expect(curve.ease(0.5)).toBeGreaterThan(0.2);
      expect(curve.ease(0.5)).toBeLessThan(0.8);
    }
  });

  it('evaluates exact bezier values monotonically', () => {
    const curve = cubicBezier(0.4, 0, 0.2, 1);
    let prev = 0;
    for (let i = 1; i <= 100; i++) {
      const value = curve.ease(i / 100);
      expect(value).toBeGreaterThanOrEqual(prev);
      prev = value;
    }
    expect(cubicBezier(0, 0, 1, 1).ease(0.3)).toBeCloseTo(0.3, 5);
  });
});
