import { afterEach, describe, expect, it, vi } from 'vitest';
import { recoilBank, recoilPlan } from './interlock';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('recoilPlan (cam-bar distance decay)', () => {
  it('excludes the source key, decays amplitude and grows delay with distance', () => {
    const plan = recoilPlan(5, 2);
    expect(plan.map((s) => s.index)).toEqual([0, 1, 3, 4]);
    expect(plan.find((s) => s.index === 1)!.amplitudePx).toBeGreaterThan(plan.find((s) => s.index === 0)!.amplitudePx);
    expect(plan.find((s) => s.index === 3)!.delayMs).toBe(0);
    expect(plan.find((s) => s.index === 4)!.delayMs).toBe(8);
  });

  it('clamps distant keys to a gentle whisper floor rather than zero or huge motion', () => {
    const plan = recoilPlan(10, 0, 1.15);
    expect(plan.at(-1)!.amplitudePx).toBeCloseTo(1.15 * 0.22, 2);
    for (const step of plan) expect(step.amplitudePx).toBeLessThanOrEqual(1.15);
  });
});

describe('recoilBank', () => {
  it('does nothing under prefers-reduced-motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const bank = { querySelectorAll: vi.fn() } as unknown as HTMLElement;
    expect(recoilBank(bank, null)).toEqual([]);
    expect(bank.querySelectorAll).not.toHaveBeenCalled();
  });

  it('cancels in-flight recoil on re-press so kicks never stack, and uses transform-only frames', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('document', { documentElement: {} });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
    const cancels: number[] = [];
    const anims: { cancel: ReturnType<typeof vi.fn>; finished: Promise<void> }[] = [];
    const makeKey = () => {
      const key = {
        animate: vi.fn((frames, opts) => {
          const a = {
            cancel: vi.fn(() => cancels.push(1)),
            finished: new Promise<void>(() => {}),
            frames,
            opts,
          };
          anims.push(a);
          return a;
        }),
      };
      return key;
    };
    const keys = [makeKey(), makeKey(), makeKey(), makeKey()];
    const bank = {
      querySelectorAll: () => keys,
    } as unknown as HTMLElement;
    const source = keys[1] as unknown as HTMLElement;

    const first = recoilBank(bank, source);
    expect(first.length).toBe(3); // keys 0, 2, 3 — source excluded
    expect(cancels.length).toBe(0);

    // Second press while first kicks are still mid-flight cancels all 3 old ones.
    recoilBank(bank, source);
    expect(cancels.length).toBe(3);

    const sample = anims[0] as unknown as { frames: { transform: string }[]; opts: Record<string, unknown> };
    expect(sample.frames[0].transform).toContain('translateY(');
    expect(sample.frames[1].transform).toBe('translateY(0px)');
    expect(JSON.stringify(sample.frames)).not.toContain('opacity');
  });
});
