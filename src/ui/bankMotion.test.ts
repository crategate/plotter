import { describe, expect, it } from 'vitest';
import { bankInFrames, bankOutFrames, parseScale, parseTranslateY } from './bankMotion';
import type { ButtonTuning } from '../devtools/bleedButtonTuning';

const tune: ButtonTuning = { liftPx: 1.75, activeScale: 0.975, trackPx: 0.9, inMs: 260, outMs: 200, glowAlpha: 0.5, glowBlurPx: 14, glowColor: '#f0b90b' };

describe('bankMotion keyframe math', () => {
  it('parses 2d/3d matrices and translateY strings to vertical translation and scale', () => {
    expect(parseTranslateY('none')).toBe(0);
    expect(parseTranslateY('matrix(0.975, 0, 0, 0.975, 0, -1.75)')).toBe(-1.75);
    expect(parseScale('matrix(0.975, 0, 0, 0.975, 0, -1.75)')).toBe(0.975);
    expect(parseScale('matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -2.5, 0, 1)')).toBe(1);
    expect(parseScale('none')).toBe(1);
  });

  it('click-IN presses slightly smaller then lands on exact raised+scaled CSS target', () => {
    const frames = bankInFrames(0, 1, 0, tune);
    expect(frames[0]).toMatchObject({ transform: 'translateY(0.00px) scale(1.0000)', offset: 0 });
    expect(String(frames[1]!.transform)).toContain('scale(0.9600)'); // pressed further from eye
    expect(frames.at(-1)).toMatchObject({ transform: 'translateY(-1.75px) scale(0.9750)', letterSpacing: '0px', offset: 1 });
  });

  it('click-OUT starts at exact current Y/scale and lands on identity scale(1)', () => {
    const frames = bankOutFrames(-0.82, 0.985, 0.4, tune);
    expect(frames[0]).toMatchObject({ transform: 'translateY(-0.82px) scale(0.9850)', offset: 0 });
    expect(frames.at(-1)).toMatchObject({ transform: 'translateY(0px) scale(1)', letterSpacing: '0px', offset: 1 });
  });
});
