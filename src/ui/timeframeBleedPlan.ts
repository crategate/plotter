/**
 * Pure keyframe/timeline math for the timeframe "bleed down" label animation.
 * Browser-free so Node tests can verify travel, growth, and fade curves.
 */

/** Travel distance as a fraction of window height. */
export const BLEED_TRAVEL_RATIO = 0.33;
/** Base bleed duration (ms) for a single press or superseded bleed. */
export const BLEED_DURATION_MS = 950;
/** Quiet window (ms) after a press with no newer press to crown the last one. */
export const BLEED_BURST_WINDOW_MS = 320;
/** Playback rate multiplier for the last press in a burst (slower = lingers visible). */
export const BLEED_LAST_PLAYBACK_RATE = 0.55;
/** Playback rate multiplier for superseded bleeds (clears room for the last pick). */
export const BLEED_SUPERSEDED_PLAYBACK_RATE = 1.25;

/** Fast initial bleed with real deceleration (not an over-sharp expo curve). */
export const BLEED_TRANSFORM_EASING = 'cubic-bezier(0.2, 0.85, 0.3, 1)';
export const BLEED_POP_EASING = 'cubic-bezier(0.25, 0.9, 0.35, 1)';

export function bleedTravelPx(windowHeightPx: number): number {
  return Math.max(0, windowHeightPx) * BLEED_TRAVEL_RATIO;
}

/**
 * Inner layer transform: pops from button scale 1 to 2.5 early while covering
 * 25% of the downward travel, then eases into 33% window height and grows
 * slightly further to 3.3. Paired with translate(-50%, -50%) center lock.
 */
export function bleedTransformKeyframes(windowHeightPx: number): Keyframe[] {
  const travel = bleedTravelPx(windowHeightPx);
  return [
    {
      offset: 0,
      transform: 'translate(-50%, -50%) scale(1)',
      easing: BLEED_POP_EASING,
    },
    {
      offset: 0.2,
      transform: `translate(-50%, -50%) translateY(${(travel * 0.25).toFixed(2)}px) scale(2.5)`,
      easing: BLEED_TRANSFORM_EASING,
    },
    {
      offset: 1,
      transform: `translate(-50%, -50%) translateY(${travel.toFixed(2)}px) scale(3.3)`,
    },
  ];
}

/**
 * Outer layer opacity: holds strong (~0.95 -> 0.88) through the first ~45% of
 * the bleed so the label is clearly readable while moving, then fades to 0.
 * Runs as a separate WAAPI animation from transform so its curve is independent.
 */
export function bleedOpacityKeyframes(): Keyframe[] {
  return [
    { offset: 0, opacity: 0.95 },
    { offset: 0.45, opacity: 0.88 },
    { offset: 0.8, opacity: 0.42 },
    { offset: 1, opacity: 0 },
  ];
}
