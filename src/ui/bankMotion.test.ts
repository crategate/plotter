import { describe, expect, it } from 'vitest';
import { bankInFrames, bankOutFrames, parseTranslateY } from './bankMotion';
import type { ButtonTuning } from '../devtools/bleedButtonTuning';

const tune: ButtonTuning = { liftPx: 1.75, trackPx: 0.9, inMs: 260, outMs: 200, glowAlpha: 0.5, glowBlurPx: 14, glowColor: '#f0b90b' };

describe('bankMotion keyframe math', () => {
  it('parses 2d/3d matrices and translateY strings to vertical translation', () => {
    expect(parseTranslateY('none')).toBe(0);
    expect(parseTranslateY('')).toBe(0);
    expect(parseTranslateY('matrix(1, 0, 0, 1, 0, -1.75)')).toBe(-1.75);
    expect(parseTranslateY('matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -2.5, 0, 1)')).toBe(-2.5);
    expect(parseTranslateY('translateY(0.55px)')).toBe(0.55);
  });

  it('click-IN starts at exact current Y/tracking and lands on CSS raised target -liftPx / 0px tracking', () => {
    const frames = bankInFrames(0, 0, tune);
    expect(frames[0]).toMatchObject({ transform: 'translateY(0.00px)', letterSpacing: '0.00px', offset: 0 });
    expect(frames.at(-1)).toMatchObject({ transform: 'translateY(-1.75px)', letterSpacing: '0px', offset: 1 });
    expect(String(frames[2]!.transform)).toBe('translateY(-2.40px)'); // rises past detent
    expect(String(frames[2]!.letterSpacing)).toBe('0.90px');
  });

  it('click-OUT starts at exact current Y and ends on exact resting translateY(0px)', () => {
    const midY = parseTranslateY('matrix(1, 0, 0, 1, 0, -0.82)');
    const frames = bankOutFrames(midY, 0.4, tune);
    expect(frames[0]).toMatchObject({ transform: 'translateY(-0.82px)', letterSpacing: '0.40px', offset: 0 });
    expect(frames.at(-1)).toMatchObject({ transform: 'translateY(0px)', letterSpacing: '0px', offset: 1 });
  });
});
