import { paletteFor } from '../theme/palettes';
import { useWorkspaceStore } from '../store/workspaceStore';
import { bleedColorForPalette } from '../ui/timeframeBleedPlan';
import { readNumber, useDevPanelStore, type DevPanelSpec } from './devPanelStore';

/**
 * Tuning defaults for the timeframe-change experience:
 *  - TimeframeBleed "falling numbers" label (pop + bleed-down, glow shadows, trails, colors)
 *  - Interlock banks (timeframe slots + drawing tool key bank): raised selected state,
 *    click-in / click-out WAAPI motion, letter-spacing bloom, light/glow shadows.
 */

function currentPalette() {
  return paletteFor(useWorkspaceStore.getState().themeId);
}
function defaultBleedColor(): string {
  return bleedColorForPalette(currentPalette());
}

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

export const BUTTON_DEFAULTS: ButtonTuning = {
  liftPx: 1.75,
  activeScale: 0.975,
  trackPx: 0.9,
  inMs: 260,
  outMs: 200,
  glowAlpha: 0.5,
  glowBlurPx: 14,
  glowColor: currentPalette().accent,
};

function colorValue(key: string, fallback: string): string {
  const raw = useDevPanelStore.getState().values[key];
  return typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw : fallback;
}

export function readBleedTuning(): BleedParams {
  const v = useDevPanelStore.getState().values;
  const defColor = defaultBleedColor();
  return {
    durationMs: readNumber(v, 'bleedDurationMs', 780, 100, 3000),
    popShare: readNumber(v, 'bleedPopShare', 0.34, 0.05, 0.85),
    travelRatio: readNumber(v, 'bleedTravelPct', 15, 0, 50) / 100,
    popScale: readNumber(v, 'bleedPopScale', 2.35, 1, 5),
    endScale: readNumber(v, 'bleedEndScale', 2.95, 1, 6),
    startOpacity: readNumber(v, 'bleedStartOpacity', 0.95, 0.05, 1),
    letterSpacingEm: readNumber(v, 'bleedLetterSpacing', 0.02, -0.1, 0.5),
    glowBlurPx: readNumber(v, 'bleedGlowBlur', 18, 0, 80),
    glowStrength: readNumber(v, 'bleedGlowStrength', 0.48, 0, 1),
    shadowOffsetY: readNumber(v, 'bleedShadowOffsetY', 2, -30, 40),
    shadowBlurPx: readNumber(v, 'bleedShadowBlur', 12, 0, 60),
    trailCount: Math.round(readNumber(v, 'bleedTrailCount', 3, 0, 10)),
    trailDelayMs: readNumber(v, 'bleedTrailDelayMs', 38, 0, 150),
    trailOpacity: readNumber(v, 'bleedTrailOpacity', 0.55, 0.05, 1),
    textColor: colorValue('bleedTextColor', defColor),
    glowColor: colorValue('bleedGlowColor', defColor),
  };
}

export function readButtonTuning(): ButtonTuning {
  const v = useDevPanelStore.getState().values;
  const d = BUTTON_DEFAULTS;
  return {
    liftPx: readNumber(v, 'btnLiftPx', d.liftPx, 0, 10),
    activeScale: readNumber(v, 'btnScale', d.activeScale, 0.85, 1),
    trackPx: readNumber(v, 'btnTrackPx', d.trackPx, 0, 8),
    inMs: readNumber(v, 'btnInMs', d.inMs, 40, 1000),
    outMs: readNumber(v, 'btnOutMs', d.outMs, 40, 1000),
    glowAlpha: readNumber(v, 'btnGlowAlpha', d.glowAlpha, 0, 1),
    glowBlurPx: readNumber(v, 'btnGlowBlur', d.glowBlurPx, 0, 64),
    glowColor: colorValue('btnGlowColor', d.glowColor),
  };
}

export const BLEED_BUTTON_SPEC: DevPanelSpec = {
  id: 'tf-bleed-and-banks',
  title: 'Bleed & Buttons',
  subtitle: 'Falling label + bank keys · live',
  actions: [
    { id: 'bleed.replay', label: 'Replay label' },
    { id: 'buttons.replay', label: 'Replay buttons' },
  ],
  fields: [
    { kind: 'slider', key: 'bleedDurationMs', label: 'Fall duration', min: 300, max: 1800, step: 10, default: 780, unit: 'ms', group: 'Label · speed & motion' },
    { kind: 'slider', key: 'bleedTravelPct', label: 'Travel distance', min: 0, max: 40, step: 0.5, default: 15, unit: '%', group: 'Label · speed & motion' },
    { kind: 'slider', key: 'bleedPopShare', label: 'Pop share of duration', min: 0.05, max: 0.8, step: 0.01, default: 0.34, group: 'Label · speed & motion' },
    { kind: 'slider', key: 'bleedPopScale', label: 'Pop-out scale', min: 1, max: 4, step: 0.05, default: 2.35, group: 'Label · pop & type' },
    { kind: 'slider', key: 'bleedEndScale', label: 'End scale', min: 1, max: 5, step: 0.05, default: 2.95, group: 'Label · pop & type' },
    { kind: 'slider', key: 'bleedStartOpacity', label: 'Start opacity', min: 0.1, max: 1, step: 0.01, default: 0.95, group: 'Label · pop & type' },
    { kind: 'slider', key: 'bleedLetterSpacing', label: 'Letter spacing', min: -0.05, max: 0.4, step: 0.01, default: 0.02, unit: 'em', group: 'Label · pop & type' },
    { kind: 'slider', key: 'bleedGlowBlur', label: 'Glow shadow blur', min: 0, max: 60, step: 1, default: 18, unit: 'px', group: 'Label · shadows & glow' },
    { kind: 'slider', key: 'bleedGlowStrength', label: 'Glow strength', min: 0, max: 1, step: 0.02, default: 0.48, group: 'Label · shadows & glow' },
    { kind: 'slider', key: 'bleedShadowOffsetY', label: 'Drop shadow Y offset', min: -20, max: 30, step: 0.5, default: 2, unit: 'px', group: 'Label · shadows & glow' },
    { kind: 'slider', key: 'bleedShadowBlur', label: 'Drop shadow blur', min: 0, max: 40, step: 0.5, default: 12, unit: 'px', group: 'Label · shadows & glow' },
    { kind: 'slider', key: 'bleedTrailCount', label: 'Trail copies', min: 0, max: 8, step: 1, default: 3, group: 'Label · trails' },
    { kind: 'slider', key: 'bleedTrailDelayMs', label: 'Trail spacing (delay)', min: 5, max: 100, step: 1, default: 38, unit: 'ms', group: 'Label · trails' },
    { kind: 'slider', key: 'bleedTrailOpacity', label: 'Trail opacity falloff', min: 0.05, max: 1, step: 0.05, default: 0.55, group: 'Label · trails' },
    { kind: 'color', key: 'bleedTextColor', label: 'Label color', default: defaultBleedColor(), group: 'Label · colors' },
    { kind: 'color', key: 'bleedGlowColor', label: 'Glow / shadow color', default: defaultBleedColor(), group: 'Label · colors' },
    { kind: 'slider', key: 'btnLiftPx', label: 'Selected lift UP', min: 0, max: 6, step: 0.25, default: BUTTON_DEFAULTS.liftPx, unit: 'px', group: 'Buttons · raised selection & tracking' },
    { kind: 'slider', key: 'btnScale', label: 'Active key size (scale)', min: 0.9, max: 1, step: 0.005, default: BUTTON_DEFAULTS.activeScale, group: 'Buttons · raised selection & tracking' },
    { kind: 'slider', key: 'btnTrackPx', label: 'Letter-spacing bloom', min: 0, max: 4, step: 0.05, default: BUTTON_DEFAULTS.trackPx, unit: 'px', group: 'Buttons · raised selection & tracking' },
    { kind: 'slider', key: 'btnInMs', label: 'Click-IN duration', min: 80, max: 600, step: 10, default: BUTTON_DEFAULTS.inMs, unit: 'ms', group: 'Buttons · click in/out & light glow' },
    { kind: 'slider', key: 'btnOutMs', label: 'Click-OUT duration', min: 60, max: 500, step: 10, default: BUTTON_DEFAULTS.outMs, unit: 'ms', group: 'Buttons · click in/out & light glow' },
    { kind: 'slider', key: 'btnGlowAlpha', label: 'Light shadow / glow strength', min: 0, max: 1, step: 0.05, default: BUTTON_DEFAULTS.glowAlpha, group: 'Buttons · click in/out & light glow' },
    { kind: 'slider', key: 'btnGlowBlur', label: 'Glow blur radius', min: 0, max: 32, step: 1, default: BUTTON_DEFAULTS.glowBlurPx, unit: 'px', group: 'Buttons · click in/out & light glow' },
    { kind: 'color', key: 'btnGlowColor', label: 'Button glow color', default: BUTTON_DEFAULTS.glowColor, group: 'Buttons · click in/out & light glow' },
  ],
};
