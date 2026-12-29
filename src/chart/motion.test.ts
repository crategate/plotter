import { describe, expect, it } from 'vitest';
import { cubicBezier, MOTION } from './motion';

describe('motion curves', () => {
  it('pins 0 and 1 and increases monotonically for every curve', () => {
    for (const curve of Object.values(MOTION)) {
      expect(curve.css.startsWith('cubic-bezier(')).toBe(true);
      expect(curve.ease(0)).toBe(0);
      expect(curve.ease(1)).toBe(1);
      let prev = 0;
      for (let i = 1; i <= 100; i++) {
        const v = curve.ease(i / 100);
        expect(v).toBeGreaterThanOrEqual(prev - 1e-6);
        prev = v;
      }
    }
  });

  it('gives snap a logarithmic blazing start and gentle taper', () => {
    expect(MOTION.snap.ease(0.1)).toBeGreaterThan(0.45); // blazing off the line
    expect(MOTION.snap.ease(0.85)).toBeGreaterThan(0.98); // feathers the last few percent
  });

  it('gives surge/surgePark a slow wind-up, steep middle rush and a crisp park', () => {
    for (const curve of [MOTION.surge, MOTION.surgePark]) {
      expect(curve.ease(0.25)).toBeLessThan(0.08); // starts slow
      expect(curve.ease(0.7) - curve.ease(0.25)).toBeGreaterThan(0.55); // big rush
      expect(curve.ease(0.96)).toBeGreaterThan(0.85); // nearly parked at 96%
    }
  });

  it('gives drift an ease-in exit and glide a balanced S-curve', () => {
    expect(MOTION.drift.ease(0.25)).toBeLessThan(0.08);
    expect(MOTION.drift.ease(0.5)).toBeLessThan(0.1); // slow inhale...
    expect(MOTION.drift.ease(0.95)).toBeGreaterThan(0.78); // ...then a hard late rush off-stage
    expect(MOTION.glide.ease(0.5)).toBeCloseTo(0.5, 2);
    expect(cubicBezier(0, 0, 1, 1).ease(0.3)).toBeCloseTo(0.3, 5);
  });
});
