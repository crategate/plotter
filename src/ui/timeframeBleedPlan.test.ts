import { describe, expect, it } from 'vitest';
import {
  bleedOpacityKeyframes,
  bleedTransformKeyframes,
  bleedTravelPx,
  BLEED_BURST_WINDOW_MS,
  BLEED_DURATION_MS,
  BLEED_LAST_PLAYBACK_RATE,
  BLEED_TRAVEL_RATIO,
} from './timeframeBleedPlan';

describe('timeframe bleed plan', () => {
  const frames = bleedTransformKeyframes(1000);
  const opacities = bleedOpacityKeyframes();

  it('travels 33% of window height over a sub-second-ish visible bleed', () => {
    expect(bleedTravelPx(1000)).toBeCloseTo(330);
    expect(BLEED_TRAVEL_RATIO).toBe(0.33);
    expect(BLEED_DURATION_MS).toBeGreaterThanOrEqual(700);
    expect(BLEED_BURST_WINDOW_MS).toBeGreaterThan(0);
    expect(BLEED_LAST_PLAYBACK_RATE).toBeLessThan(1);
  });

  it('moves down monotonically and grows from pop to gentle end growth', () => {
    const translateY = frames.map((f) => {
      const m = /translateY\((-?[0-9.]+)px\)/.exec(f.transform as string);
      return m === null ? 0 : Number(m[1]);
    });
    const scale = frames.map((f) => {
      const m = /scale\(([0-9.]+)\)/.exec(f.transform as string);
      return m === null ? 1 : Number(m[1]);
    });
    for (let i = 1; i < frames.length; i++) {
      expect(translateY[i]).toBeGreaterThan(translateY[i - 1]);
      expect(scale[i]).toBeGreaterThan(scale[i - 1]);
    }
    expect(translateY.at(-1)).toBeCloseTo(330);
    expect(frames[0].offset).toBe(0);
    expect(frames.at(-1)?.offset).toBe(1);
  });

  it('keeps opacity clearly visible through the first 45% and fades to zero at the end', () => {
    const values = opacities.map((f) => Number(f.opacity));
    expect(values[1]).toBeGreaterThan(0.8);
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeLessThan(values[i - 1]);
    expect(values.at(-1)).toBe(0);
  });
});
