import { describe, expect, it } from 'vitest';
import { badgeTextColor, pickEdgeValue, spreadLabels, LEGEND_BADGE_GAP } from './legendLayout';

describe('pickEdgeValue', () => {
  const values: (number | null)[] = [null, null, 10, 20, 30];

  it('picks the value at the leftmost visible bar where the line exists', () => {
    expect(pickEdgeValue(values, 2)).toBe(10);
    expect(pickEdgeValue(values, 3)).toBe(20);
  });

  it('walks past warm-up nulls at the start of the window and falls back before it', () => {
    expect(pickEdgeValue(values, 0)).toBe(10);
    expect(pickEdgeValue(values, -5)).toBe(10);
    expect(pickEdgeValue(values, 99)).toBe(30);
    expect(pickEdgeValue([null, null], 0)).toBeNull();
  });
});

describe('spreadLabels', () => {
  it('separates overlapping labels to the minimum gap without changing non-overlapping order', () => {
    const result = spreadLabels([{ id: 'a', y: 100 }, { id: 'b', y: 104 }, { id: 'c', y: 300 }], 21);
    expect(result.get('a')).toBe(100);
    expect(result.get('b')).toBe(121);
    expect(result.get('c')).toBe(300);
  });

  it('keeps labels within pane bounds while preserving vertical order and spacing', () => {
    const result = spreadLabels([{ id: 'a', y: 5 }, { id: 'b', y: 8 }, { id: 'c', y: 390 }], 21, 10, 190);
    const a = result.get('a')!, b = result.get('b')!, c = result.get('c')!;
    expect(a).toBeGreaterThanOrEqual(10);
    expect(c).toBeLessThanOrEqual(190);
    expect(b - a).toBeGreaterThanOrEqual(21);
    expect(c - b).toBeGreaterThanOrEqual(21);
    expect(LEGEND_BADGE_GAP).toBeGreaterThan(18);
  });

  it('handles an empty list and single label cleanly', () => {
    expect(spreadLabels([]).size).toBe(0);
    expect(spreadLabels([{ id: 'x', y: 50 }]).get('x')).toBe(50);
  });
});

describe('badgeTextColor', () => {
  it('chooses dark text on bright badges and white text on dark badges', () => {
    expect(badgeTextColor('#f6c177')).toBe('#111318');
    expect(badgeTextColor('#2962ff')).toBe('#ffffff');
  });
});
