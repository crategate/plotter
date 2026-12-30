import { describe, expect, it } from 'vitest';
import {
  bleedColorForPalette,
  bleedKeyframes,
  bleedTravelPx,
  sampleBleedState,
  BLEED_DURATION_MS,
  BLEED_LAST_PLAYBACK_RATE,
  BLEED_TRAVEL_RATIO,
} from './timeframeBleedPlan';
import { PALETTES } from '../theme/palettes';
import { lockedBleedParams, LOCKED_BLEED_PARAMS, LOCKED_BUTTON_PARAMS } from '../devtools/bleedButtonTuning';

describe('timeframe bleed plan', () => {
  it('travels 15% of window height and has a human-visible pop duration', () => {
    expect(bleedTravelPx(1000)).toBeCloseTo(150);
    expect(BLEED_TRAVEL_RATIO).toBe(0.15);
    expect(BLEED_DURATION_MS).toBeGreaterThanOrEqual(650);
    // Pop segment gets a real chunk of time (not a 40ms flicker).
    expect(sampleBleedState(0.34).scale).toBeCloseTo(2.35, 5);
    expect(sampleBleedState(0.15).yFraction).toBeLessThan(0.04);
    expect(BLEED_LAST_PLAYBACK_RATE).toBeGreaterThanOrEqual(0.8);
  });

  it('grows and moves down monotonically, keeps fading as it moves, and is still moving at the end', () => {
    const states = Array.from({ length: 101 }, (_, i) => sampleBleedState(i / 100));
    for (let i = 1; i < states.length; i++) {
      expect(states[i].yFraction).toBeGreaterThan(states[i - 1].yFraction);
      expect(states[i].scale).toBeGreaterThan(states[i - 1].scale);
      expect(states[i].opacity).toBeLessThanOrEqual(states[i - 1].opacity + 1e-9);
    }
    expect(states.at(-1)?.yFraction).toBeCloseTo(1, 10);
    expect(states.at(-1)?.opacity).toBe(0);
    // Non-zero tail motion: still moves during final 4% of time (never parks before fading out).
    expect(sampleBleedState(1).yFraction - sampleBleedState(0.96).yFraction).toBeGreaterThan(0.004);
    expect(sampleBleedState(0.96).opacity).toBeGreaterThan(0.01);
  });

  it('emits 25 valid keyframes ending at 15% travel and opacity 0', () => {
    const frames = bleedKeyframes(1000);
    expect(frames).toHaveLength(25);
    expect(frames[0].offset).toBe(0);
    expect(frames.at(-1)?.offset).toBe(1);
    expect(frames.at(-1)?.opacity).toBe(0);
    expect(String(frames.at(-1)?.transform)).toContain('translateY(150.00px)');
  });

  it('produces complementary, contrasting bleed colors for every theme accent', () => {
    for (const palette of PALETTES) {
      const color = bleedColorForPalette(palette);
      expect(color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(color.toLowerCase()).not.toBe(palette.accent.toLowerCase());
    }
    // Known blue (#2962ff, hue ~224°) complements to a warm yellow/orange hue (~44°).
    const comp = bleedColorForPalette({ accent: '#2962ff', kind: 'dark' });
    const rgb = [parseInt(comp.slice(1, 3), 16), parseInt(comp.slice(3, 5), 16), parseInt(comp.slice(5, 7), 16)];
    expect(rgb[0]).toBeGreaterThan(rgb[2]);
    // Light-theme bleed is darker than dark-theme bleed of same hue for contrast on light bg.
    const onLight = bleedColorForPalette({ accent: '#2962ff', kind: 'light' });
    const lRgb = [parseInt(onLight.slice(1, 3), 16), parseInt(onLight.slice(3, 5), 16), parseInt(onLight.slice(5, 7), 16)];
    expect(lRgb[0]).toBeLessThan(rgb[0]);
  });
});

describe('parameterized bleed curve & trails tuning', () => {
  it('respects custom popScale, endScale, startOpacity and travelRatio while keeping default curves intact', () => {
    const curve = { popShare: 0.3, popScale: 3, endScale: 3.5, startOpacity: 0.8 };
    expect(sampleBleedState(0.3, curve).scale).toBeCloseTo(3, 5);
    expect(sampleBleedState(0, curve).opacity).toBeCloseTo(0.8, 5);
    expect(sampleBleedState(1, curve).opacity).toBe(0);
    const frames = bleedKeyframes(1000, curve, 0.2, 0.5);
    expect(String(frames.at(-1)?.transform)).toContain('translateY(200.00px)');
    expect(frames[0]?.opacity).toBeCloseTo(0.4, 5);
  });
});

describe('locked bleed params & theme-matched label colors', () => {
  it('label color stays in the theme accent hue family (not complementary pop) and changes per theme', () => {
    const blue = lockedBleedParams({ accent: '#2962ff', text: '#d1d4dc' });
    const gold = lockedBleedParams({ accent: '#f0b90b', text: '#e0e0e0' });
    const blueRgb = [1, 3, 5].map((i) => parseInt(blue.textColor.slice(i, i + 2), 16));
    expect(blueRgb[2]).toBeGreaterThan(blueRgb[0]); // blue accent -> blue-dominant, not yellow complement
    const goldRgb = [1, 3, 5].map((i) => parseInt(gold.textColor.slice(i, i + 2), 16));
    expect(goldRgb[0]).toBeGreaterThan(goldRgb[2]); // gold accent -> warm, not blue complement
    expect(blue.textColor).not.toBe(gold.textColor);
    expect(blue.glowColor).toBe('#2962ff');
  });

  it('locks Kev dialed numeric values for subtle label pop and bank timing', () => {
    expect(LOCKED_BLEED_PARAMS).toMatchObject({ durationMs: 600, travelRatio: 0.05, popScale: 1.7, endScale: 2.3, startOpacity: 0.49, trailCount: 3 });
    expect(LOCKED_BUTTON_PARAMS).toMatchObject({ liftPx: 1.75, activeScale: 0.9, trackPx: 2.75, inMs: 400, outMs: 480, glowAlpha: 1, glowBlurPx: 29 });
  });
});
