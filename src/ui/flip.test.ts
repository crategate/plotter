import { afterEach, describe, expect, it, vi } from 'vitest';
import { flipDelta, isFlipIdentity, playFlip } from './flip';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('FLIP inverse math', () => {
  it('maps Last back onto exact First position and size with origin 0 0', () => {
    const first = { left: 10, top: 40, width: 200, height: 100 };
    const last = { left: 110, top: 10, width: 400, height: 50 };
    const d = flipDelta(first, last);
    // With transform-origin 0 0 and translate(dx, dy) scale(sx, sy):
    // mapped left = last.left + dx, mapped width = last.width * sx.
    expect(last.left + d.dx).toBeCloseTo(first.left, 6);
    expect(last.top + d.dy).toBeCloseTo(first.top, 6);
    expect(last.width * d.sx).toBeCloseTo(first.width, 6);
    expect(last.height * d.sy).toBeCloseTo(first.height, 6);
  });

  it('treats sub-pixel drift and zero-size Last as no-op safe', () => {
    expect(isFlipIdentity(flipDelta({ left: 0, top: 0, width: 100, height: 20 }, { left: 0.2, top: 0, width: 100.1, height: 20 }))).toBe(true);
    const collapsed = flipDelta({ left: 0, top: 0, width: 80, height: 20 }, { left: 0, top: 0, width: 0, height: 0 });
    expect(collapsed.sx).toBe(1);
    expect(Number.isFinite(collapsed.sy)).toBe(true);
  });
});

describe('playFlip', () => {
  it('starts WAAPI from the Invert delta to identity without residual fill and reads real Last rect', () => {
    const animate = vi.fn().mockReturnValue({ cancel: vi.fn() });
    const el = {
      getBoundingClientRect: () => ({ left: 100, top: 50, width: 200, height: 100 }),
      animate,
    } as unknown as HTMLElement;
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));

    playFlip(el, { left: 40, top: 20, width: 100, height: 50 }, { duration: 264, easing: 'linear(0, 1)' });
    expect(animate).toHaveBeenCalledTimes(1);
    const [frames, opts] = animate.mock.calls[0]!;
    expect(frames[0].transform).toContain('translate(-60.000px, -30.000px)');
    expect(frames[0].transform).toContain('scale(0.5000, 0.5000)');
    expect(frames[1].transform).toBe('translate(0px, 0px) scale(1, 1)');
    expect(opts.fill).toBeUndefined(); // natural Last styles win on finish
    expect(opts.easing).toBe('linear(0, 1)');
  });

  it('skips animation under prefers-reduced-motion and never touches DOM rects', () => {
    const animate = vi.fn();
    const getRect = vi.fn();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const el = { getBoundingClientRect: getRect, animate } as unknown as HTMLElement;
    expect(playFlip(el, { left: 0, top: 0, width: 10, height: 10 })).toBeNull();
    expect(animate).not.toHaveBeenCalled();
    expect(getRect).not.toHaveBeenCalled();
  });
});
