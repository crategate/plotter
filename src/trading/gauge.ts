/**
 * Gauge-dial math for numeric rings — pure and unit-tested.
 *
 * Geometry (v2, per Kev's feedback): the dial is a speedometer, not a full
 * circle — the bottom sixth of the ring is an obvious dead zone. Centered
 * dials (limit price, TP, SL) keep the venue mark price at 12 o'clock and
 * sweep ±150°; linear dials (size, leverage) run one 300° clockwise turn from
 * the lower-left around through the top to the lower-right.
 *
 * Price-family dials are NONLINEAR: near the anchor one degree is a fraction
 * of a percent (granular control at the money price); toward the ends the
 * same degree sweeps a much wider percent span.
 *
 * The tone ladder for price dials: white at the anchor → fades to blue over
 * the first 1% → blue fades to green/red over 1%..5% → solid green/red past
 * 5%. Direction decides which of green/red applies.
 */

export type GaugeId = 'price' | 'size' | 'leverage' | 'tp' | 'sl';

export interface GaugeSpec {
  id: GaugeId;
  /** Centered: anchor (mark price) at the top, ±150° sweep. Linear: one 300° turn from lower-left. */
  mode: 'centered' | 'linear';
  /** Anchor value for centered dials; min for linear. */
  start: number;
  min: number;
  max: number;
  /** Quantization step for linear dials (unused by nonlinear price dials — they tick the price grid). */
  step: number;
  /** Nonlinear response: dial distance maps to percent via a power curve. */
  nonlinear: boolean;
  /** Percent change at full deflection for nonlinear dials. */
  maxPct: number;
}

/** The bottom sixth of the ring (60°) is always dead: the dead wedge spans 150°..210° clockwise from the top. */
export const DEAD_ZONE_DEG = 60;
export const CENTERED_SWEEP_DEG = (360 - DEAD_ZONE_DEG) / 2; // ±150° around the top
export const LINEAR_SWEEP_DEG = 360 - DEAD_ZONE_DEG; // 300° active turn
/** Where the linear dial starts (min): lower-left, just past the dead wedge. */
export const LINEAR_START_DEG = 180 + DEAD_ZONE_DEG / 2; // 210
/** Nonlinear response exponent: ±30° ≈ ±1% and half-sweep ≈ 3.7% when maxPct = 10. */
const NONLINEAR_GAMMA = 1.43;

/** Live value for a pointer angle (clockwise degrees from the top; dead zone clamps). */
export function gaugeValueAtAngle(spec: GaugeSpec, angleDeg: number): number {
  if (spec.mode === 'centered') {
    const clamped = Math.max(-CENTERED_SWEEP_DEG, Math.min(CENTERED_SWEEP_DEG, angleDeg));
    if (spec.nonlinear) {
      const f = Math.abs(clamped) / CENTERED_SWEEP_DEG;
      const pct = spec.maxPct * Math.pow(f, NONLINEAR_GAMMA);
      const raw = spec.start * (1 + (clamped >= 0 ? pct : -pct) / 100);
      const tick = tickFor(raw);
      return Math.round(raw / tick) * tick;
    }
    const range = clamped >= 0 ? spec.max - spec.start : spec.start - spec.min;
    const value = spec.start + (clamped / CENTERED_SWEEP_DEG) * range;
    const steps = Math.round((value - spec.start) / spec.step);
    return clamp(spec, spec.start + steps * spec.step);
  }
  const normalized = ((angleDeg % 360) + 360) % 360;
  // Dead wedge (150..210) clamps to whichever end of the active arc is closer.
  const active = normalized <= 180 ? Math.min(normalized, CENTERED_SWEEP_DEG) : Math.max(normalized, LINEAR_START_DEG);
  const t = (((active - LINEAR_START_DEG + 360) % 360) || 0) / LINEAR_SWEEP_DEG;
  const value = spec.min + t * (spec.max - spec.min);
  const steps = Math.round((value - spec.min) / spec.step);
  return clamp(spec, spec.min + steps * spec.step);
}

/** Needle angle (clockwise degrees from the top) for a value — the inverse of `gaugeValueAtAngle`. */
export function gaugeAngleOf(spec: GaugeSpec, value: number): number {
  if (spec.mode === 'centered') {
    if (spec.nonlinear) {
      const pct = ((value - spec.start) / spec.start) * 100;
      const f = Math.sign(pct) * Math.pow(Math.min(1, Math.abs(pct) / spec.maxPct), 1 / NONLINEAR_GAMMA);
      return f * CENTERED_SWEEP_DEG;
    }
    const range = value >= spec.start ? spec.max - spec.start : spec.start - spec.min;
    const ratio = range === 0 ? 0 : (value - spec.start) / range;
    return ratio * CENTERED_SWEEP_DEG;
  }
  const t = (value - spec.min) / (spec.max - spec.min || 1);
  return (LINEAR_START_DEG + t * LINEAR_SWEEP_DEG) % 360;
}

/** Arc the fill layer sweeps from the anchor: degrees, anchored per mode (see RadialTradeMenu CSS). */
export function gaugeFillOf(spec: GaugeSpec, value: number): number {
  if (spec.mode === 'centered') return gaugeAngleOf(spec, value);
  const t = (value - spec.min) / (spec.max - spec.min || 1);
  return t * LINEAR_SWEEP_DEG;
}

/**
 * Price-dial tone ladder: white at the anchor, fading to blue over the first
 * 1%, blue to green/red over 1%..5% (side decides), solid green/red past 5%.
 * Returns a CSS color built from theme tokens so every palette keeps contrast.
 */
export function dialColor(pct: number): string {
  const a = Math.abs(pct);
  const side = pct > 0 ? 'var(--bull)' : 'var(--bear)';
  const mix = (to: string, t: number): string =>
    `color-mix(in oklab, ${to} ${Math.round(Math.min(1, Math.max(0, t)) * 100)}%, var(--ink))`;
  if (a <= 0.01) return 'var(--ink)';
  if (a < 1) return mix('var(--signal-blue)', a);
  if (a < 5) return `color-mix(in oklab, ${side} ${Math.round(((a - 1) / 4) * 100)}%, var(--signal-blue))`;
  return side;
}

/** Signed percent off the anchor for a centered price-family dial. */
export function pctOff(spec: GaugeSpec, value: number): number {
  return spec.start === 0 ? 0 : ((value - spec.start) / spec.start) * 100;
}

function clamp(spec: GaugeSpec, value: number): number {
  return Math.max(spec.min, Math.min(spec.max, value));
}

/** Sensible price tick for the dial grid: coarser as the price grows. */
export function tickFor(price: number): number {
  if (price >= 10_000) return 1;
  if (price >= 1000) return 0.5;
  if (price >= 100) return 0.05;
  if (price >= 10) return 0.01;
  return 0.001;
}

/**
 * Builds the spec for a numeric ring. Price-family dials are centered on the
 * mark price (nonlinear); size/leverage are linear 300° turns. `balance`
 * caps the size dial at the user's account value when known.
 */
export function gaugeSpecFor(id: GaugeId, markPrice?: number, balance?: number): GaugeSpec {
  switch (id) {
    case 'price':
    case 'tp':
    case 'sl': {
      const anchor = markPrice !== undefined && markPrice > 0 ? markPrice : 100;
      const maxPct = id === 'price' ? 10 : 25;
      const span = anchor * (maxPct / 100);
      const tick = tickFor(anchor);
      return {
        id,
        mode: 'centered',
        start: anchor,
        min: Math.max(tick, Math.round((anchor - span) / tick) * tick),
        max: Math.round((anchor + span) / tick) * tick,
        step: tick,
        nonlinear: true,
        maxPct,
      };
    }
    case 'size': {
      // The dial tops out at the account value when we know it.
      const max = balance !== undefined && balance > 25 ? Math.ceil(balance / 25) * 25 : 25_000;
      return { id, mode: 'linear', start: 25, min: 25, max, step: 25, nonlinear: false, maxPct: 0 };
    }
    case 'leverage':
      return { id, mode: 'linear', start: 1, min: 1, max: 50, step: 1, nonlinear: false, maxPct: 0 };
  }
}

/** Dial readout formatting: prices keep cents, sizes/leverage are compact. */
export function formatGauge(spec: GaugeSpec, value: number): string {
  if (spec.id === 'price' || spec.id === 'tp' || spec.id === 'sl') return `$${value.toLocaleString('en-US', { minimumFractionDigits: value >= 1000 ? 0 : 2, maximumFractionDigits: 2 })}`;
  if (spec.id === 'leverage') return `${Math.round(value)}x`;
  return value >= 1000 ? `$${Number.parseFloat((value / 1000).toFixed(1))}k` : `$${Math.round(value)}`;
}

/**
 * Profit/loss tone for bracket dials. The take-profit dial glows green on the
 * PROFIT side of entry for the chosen direction (a short's TP sits below entry
 * and still glows green) and red on the nonsense side. A stop loss is always
 * the red loss-exit readout, wherever it is dialed.
 */
export function tpslTone(kind: 'tp' | 'sl', side: 'long' | 'short' | 'buy' | 'sell' | undefined, value: number, start: number): 'bull' | 'bear' {
  if (kind === 'sl') return 'bear';
  const aboveIsProfit = side !== 'short' && side !== 'sell';
  const dialedAbove = value >= start;
  return dialedAbove === aboveIsProfit ? 'bull' : 'bear';
}
