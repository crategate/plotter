/**
 * Locked-in parameters for the timeframe-change experience — dialed live by Kev
 * on the dev panel and baked in permanently (panel removed).
 * Label/glow colors are derived per theme from the theme accent so falling labels
 * stay subtle and theme-matched rather than fixed poppy complementary hues.
 */
import type { ChartPalette } from '../theme/palettes';
export interface BleedParams {
  durationMs: number;
  popShare: number;
  travelRatio: number;
  popScale: number;
  endScale: number;
  startOpacity: number;
  letterSpacingEm: number;
  glowBlurPx: number;
  glowStrength: number;
  shadowOffsetY: number;
  shadowBlurPx: number;
  trailCount: number;
  trailDelayMs: number;
  trailOpacity: number;
  textColor: string;
  glowColor: string;
}

export const LOCKED_BLEED_PARAMS: Omit<BleedParams, 'textColor' | 'glowColor'> = {
  durationMs: 600,
  popShare: 0.36,
  travelRatio: 0.05,
  popScale: 1.7,
  endScale: 2.3,
  startOpacity: 0.49,
  letterSpacingEm: 0.02,
  glowBlurPx: 18,
  glowStrength: 0.48,
  shadowOffsetY: 2,
  shadowBlurPx: 12,
  trailCount: 3,
  trailDelayMs: 38,
  trailOpacity: 0.55,
};

export interface ButtonTuning {
  liftPx: number;
  activeScale: number;
  trackPx: number;
  inMs: number;
  outMs: number;
  glowAlpha: number;
  glowBlurPx: number;
  glowColor: string;
}

export const LOCKED_BUTTON_PARAMS: ButtonTuning = {
  liftPx: 1.75,
  activeScale: 0.9,
  trackPx: 2.75,
  inMs: 400,
  outMs: 480,
  glowAlpha: 1,
  glowBlurPx: 29,
  glowColor: '#f8e45c',
};

/** Mix two #rrggbb colors by ratio (0 = a, 1 = b). */
export function mixHexColor(a: string, b: string, ratio: number): string {
  const pa = Number.parseInt(a.slice(1), 16);
  const pb = Number.parseInt(b.slice(1), 16);
  const ch = (shift: number) => {
    const va = (pa >> shift) & 255;
    const vb = (pb >> shift) & 255;
    return Math.round(va * (1 - ratio) + vb * ratio).toString(16).padStart(2, '0');
  };
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

/**
 * Theme-matched falling label colors: label hue follows `palette.accent` (the
 * hue the theme's button glow uses) softened 26% toward theme text so it reads
 * gently instead of poppy; glow shadow uses pure theme accent.
 */
export function bleedThemeColors(palette: Pick<ChartPalette, 'accent' | 'text'>): { textColor: string; glowColor: string } {
  return {
    textColor: mixHexColor(palette.accent, palette.text, 0.26),
    glowColor: palette.accent,
  };
}

export function lockedBleedParams(palette: Pick<ChartPalette, 'accent' | 'text'>): BleedParams {
  const colors = bleedThemeColors(palette);
  return { ...LOCKED_BLEED_PARAMS, textColor: colors.textColor, glowColor: colors.glowColor };
}
