import { describe, expect, it, vi } from 'vitest';
import { recaptureGutters, type GutterScale } from './ChartCanvas';

function fakeScale(minimumWidth: number, width = minimumWidth): GutterScale & { apply: ReturnType<typeof vi.fn> } {
  const apply = vi.fn((options: { minimumWidth: number }) => {
    minimumWidth = options.minimumWidth;
  });
  return {
    apply,
    applyOptions: apply,
    options: () => ({ minimumWidth }),
    width: () => width,
  };
}

describe('recaptureGutters', () => {
  it('carries originalMin and startWidth from surviving pre-swap plans', () => {
    const scale0 = fakeScale(42, 60);
    const previous = [{ scale: fakeScale(42), originalMin: 42, startWidth: 60, appliedMin: 60 }];
    const plans = recaptureGutters(previous, [0], () => scale0);
    expect(plans).toHaveLength(1);
    expect(plans[0].originalMin).toBe(42);
    expect(plans[0].startWidth).toBe(60);
    expect(plans[0].appliedMin).toBe(42);
    expect(plans[0].scale).toBe(scale0);
  });

  it('drops plans for panes that no longer exist instead of holding stale handles', () => {
    const scale0 = fakeScale(42);
    const previous = [
      { scale: fakeScale(42), originalMin: 42, startWidth: 60, appliedMin: 60 },
      { scale: fakeScale(30), originalMin: 30, startWidth: 30, appliedMin: 30 },
    ];
    const plans = recaptureGutters(previous, [0], (index) => (index === 0 ? scale0 : undefined));
    expect(plans).toHaveLength(1);
    expect(plans[0].scale).toBe(scale0);
  });

  it('fills a recreated pane from its fresh defaults instead of stale carryover', () => {
    // Pane 1 was pruned and recreated: its minimumWidth is the theme default (30),
    // so there is no prior plan at that position to carry over.
    const recreated = fakeScale(30);
    const previous = [{ scale: fakeScale(42), originalMin: 42, startWidth: 60, appliedMin: 60 }];
    const plans = recaptureGutters(previous, [0, 1], (index) => (index === 0 ? fakeScale(42) : recreated));
    expect(plans).toHaveLength(2);
    expect(plans[1].originalMin).toBe(30);
    expect(plans[1].startWidth).toBe(30);
  });
});
