/**
 * Locked-in flatten-transition parameters — dialed in live by Kev on the dev panel
 * and baked in permanently (dev panel for flatten removed). Consumed by ChartCanvas.
 */
export const FLATTEN_TUNING_DEFAULTS = {
  speed: 1.2,
  peakScale: 0.095,
  peakOpacity: 0.83,
  fadePower: 0.9,
  grayscale: 0.8,
  blur: 5.5,
  axisOutPoint: 1,
  axisInStart: 0.55,
  gutterRelax: 0.4,
} as const;

export interface FlattenTuning {
  speed: number;
  peakScale: number;
  peakOpacity: number;
  fadePower: number;
  grayscale: number;
  blur: number;
  axisOutPoint: number;
  axisInStart: number;
  gutterRelax: number;
}
