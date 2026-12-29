import type { ChartPalette } from '../theme/palettes';

/**
 * Pure keyframe/color math for the timeframe "bleed down" label animation.
 * Browser-free so Node tests can verify travel, pop-then-bleed shape, non-zero
 * tail motion, fade-as-moving, and contrasting per-theme colors.
 */

/** Travel distance as a fraction of window height (15%). */
export const BLEED_TRAVEL_RATIO = 0.15;
/** Total bleed duration (ms): ~34% pop out of the button, ~66% bleed down. */
export const BLEED_DURATION_MS = 780;
export const BLEED_POP_SHARE = 0.34;

/** Last press in a burst lingers just slightly (0.85x, not a long stay). */
export const BLEED_LAST_PLAYBACK_RATE = 0.85;
export const BLEED_SUPERSEDED_PLAYBACK_RATE = 1.35;
export const BLEED_BURST_WINDOW_MS = 220;

const POP_TRAVEL_SHARE = 0.06;

export function bleedTravelPx(windowHeightPx: number, travelRatio = BLEED_TRAVEL_RATIO): number {
  return Math.max(0, windowHeightPx) * travelRatio;
}

export interface BleedCurveParams {
  popShare: number;
  popScale: number;
  endScale: number;
  startOpacity: number;
}

export const DEFAULT_BLEED_CURVE: BleedCurveParams = {
  popShare: BLEED_POP_SHARE,
  popScale: 2.35,
  endScale: 2.95,
  startOpacity: 0.95,
};

/**
 * Sampled motion curve. Pop phase: swells out of the button with a sine ease-out
 * while barely moving down. Bleed phase: power ease-out (p≈1.45) that slows
 * gradually but keeps positive velocity all the way into t=1 while opacity
 * fades continuously from view as it moves — it never visibly parks then dies.
 */
export function sampleBleedState(tInput: number, curve: BleedCurveParams = DEFAULT_BLEED_CURVE): { yFraction: number; scale: number; opacity: number } {
  const t = Math.min(1, Math.max(0, tInput));
  const popShare = Math.min(0.9, Math.max(0.05, curve.popShare));
  const popDrop = Math.min(0.07, curve.startOpacity * 0.3);
  const popOpacity = curve.startOpacity - popDrop;
  if (t < popShare) {
    const u = t / popShare;
    return {
      yFraction: POP_TRAVEL_SHARE * u,
      scale: 1 + (curve.popScale - 1) * Math.sin((u * Math.PI) / 2),
      opacity: curve.startOpacity - popDrop * u,
    };
  }
  const v = (t - popShare) / (1 - popShare);
  const rest = 1 - v;
  return {
    yFraction: POP_TRAVEL_SHARE + (1 - POP_TRAVEL_SHARE) * (1 - rest ** 1.45),
    scale: curve.popScale + (curve.endScale - curve.popScale) * (1 - rest ** 1.4),
    opacity: popOpacity * (0.55 * rest + 0.45 * rest ** 2),
  };
}

/** 24 linearly interpolated samples reproduce the curve smoothly without per-segment ease surprises. */
export function bleedKeyframes(
  windowHeightPx: number,
  curve: BleedCurveParams = DEFAULT_BLEED_CURVE,
  travelRatio = BLEED_TRAVEL_RATIO,
  opacityScale = 1,
): Keyframe[] {
  const travel = bleedTravelPx(windowHeightPx, travelRatio);
  const count = 24;
  const frames: Keyframe[] = [];
  for (let i = 0; i <= count; i++) {
    const offset = i / count;
    const s = sampleBleedState(offset, curve);
    frames.push({
      offset,
      transform: `translate(-50%, -50%) translateY(${(s.yFraction * travel).toFixed(2)}px) scale(${s.scale.toFixed(4)})`,
      opacity: Number((s.opacity * opacityScale).toFixed(4)),
      easing: 'linear',
    });
  }
  return frames;
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (m === null) return null;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function rgbToHsl(r8: number, g8: number, b8: number): [number, number, number] {
  const r = r8 / 255, g = g8 / 255, b = b8 / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return [h, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const rgb = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, '0');
  return `#${byte(rgb[0])}${byte(rgb[1])}${byte(rgb[2])}`;
}

/**
 * Contrasting / complementary hue (+180° from the theme accent) tuned for the
 * theme's background polarity so the bleed label sticks out instead of blending
 * into the accent-colored UI. Falls back to cyan/violet if accent is near-gray.
 */
export function bleedColorForPalette(palette: Pick<ChartPalette, 'accent' | 'kind'>): string {
  const rgb = hexToRgb(palette.accent);
  if (rgb === null) return palette.kind === 'dark' ? '#22d3ee' : '#7c3aed';
  const [h, s] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  if (s < 0.08) return palette.kind === 'dark' ? '#22d3ee' : '#7c3aed';
  const hue = (h + 180) % 360;
  const sat = Math.min(0.95, Math.max(0.72, s));
  const light = palette.kind === 'dark' ? 0.66 : 0.4;
  return hslToHex(hue, sat, light);
}
