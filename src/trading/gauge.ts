/**
 * Gauge-dial math for numeric rings — pure and unit-tested.
 *
 * Geometry (v3): every dial is one CONTINUOUS sweep — min at bottom-left
 * (210° clockwise from the top), max at bottom-right (150°), passing through
 * the anchor at 12 o'clock. No mirrored mapping, so crossing the top never
 * zips the value around; the bottom wedge (150°..210°) is dead and knocked
 * out of the ring visually. Selection is angle-only: near the center or far
 * outside the circle, the angle still picks.
 *
 * Price-family dials (limit, TP, SL) are nonlinear: near the anchor one degree
 * is a fraction of a percent; toward the ends the same degree sweeps a much
 * wider percent span.
 *
 * Tone ladder for price dials: white at the anchor → fades to blue over the
 * first 1% → blue fades to green/red over 1%..2.5% → solid side past 2.5%.
 * The ladder is painted INTO the band as a gradient anchored at the top; the
 * value only controls how much of it the mask reveals (gaugeSpanOf).
 */

export type GaugeId = 'price' | 'size' | 'leverage' | 'tp' | 'sl';

export interface GaugeSpec {
  id: GaugeId;
  /** Anchor value at 12 o'clock: the mark price for price-family dials, min for size/leverage. */
  start: number;
  min: number;
  max: number;
  /** Quantization step for linear dials (unused by nonlinear price dials — they tick the price grid). */
  step: number;
  /** Nonlinear response: dial distance → percent via a power curve around the anchor. */
  nonlinear: boolean;
  /** Percent change at full deflection for nonlinear dials. */
  maxPct: number;
}

/** The bottom wedge of the ring (60°, from 150° to 210° clockwise) is dead. */
export const DEAD_ZONE_DEG = 60;
/** Clockwise-from-top angle where the sweep starts (min value): lower-left. */
export const SWEEP_START_DEG = 180 + DEAD_ZONE_DEG / 2; // 210
/** Total active sweep: 300° from lower-left clockwise around through the top to lower-right. */
export const SWEEP_DEG = 360 - DEAD_ZONE_DEG;
/** Nonlinear response exponent: ±30° ≈ ±1% and half-sweep ≈ 3.7% when maxPct = 10. */
const NONLINEAR_GAMMA = 1.43;

/** Clamps a pointer angle (clockwise from the top) into the active sweep (210..510). */
function sweepClamp(normalized: number): number {
  // Dead wedge (150..210): clamp to whichever end of the active sweep is nearer.
  if (normalized > SWEEP_START_DEG + SWEEP_DEG - 360 && normalized < SWEEP_START_DEG) {
    return normalized <= 180 ? SWEEP_START_DEG + SWEEP_DEG : SWEEP_START_DEG;
  }
  // Upper half (0..150) sits past the top: the sweep continues there past 360.
  return normalized <= SWEEP_START_DEG + SWEEP_DEG - 360 ? normalized + 360 : normalized;
}

/**
 * Live value for a pointer angle (clockwise degrees from the top). Angle-only:
 * the dead wedge clamps to the nearer end; everything else sweeps min → max.
 */
export function gaugeValueAtAngle(spec: GaugeSpec, angleDeg: number): number {
  const normalized = ((angleDeg % 360) + 360) % 360;
  const t = ((sweepClamp(normalized) - SWEEP_START_DEG) % 360) / SWEEP_DEG;
  if (spec.nonlinear) {
    const signed = t * 2 - 1; // -1 at min (lower-left), 0 at the anchor (top), +1 at max (lower-right)
    const pct = spec.maxPct * Math.sign(signed) * Math.pow(Math.abs(signed), NONLINEAR_GAMMA);
    const raw = spec.start * (1 + pct / 100);
    const tick = tickFor(raw);
    return Math.round(raw / tick) * tick;
  }
  const value = spec.min + t * (spec.max - spec.min);
  const steps = Math.round((value - spec.min) / spec.step);
  const quantized = spec.min + steps * spec.step;
  return Math.max(spec.min, Math.min(spec.max, quantized));
}

/** Needle angle (clockwise degrees from the top) for a value — the inverse sweep. */
export function gaugeAngleOf(spec: GaugeSpec, value: number): number {
  if (spec.nonlinear) {
    const pct = spec.start === 0 ? 0 : ((value - spec.start) / spec.start) * 100;
    const signed = Math.sign(pct) * Math.pow(Math.min(1, Math.abs(pct) / spec.maxPct), 1 / NONLINEAR_GAMMA);
    const t = (signed + 1) / 2;
    return (SWEEP_START_DEG + t * SWEEP_DEG) % 360;
  }
  const t = (value - spec.min) / (spec.max - spec.min || 1);
  return (SWEEP_START_DEG + t * SWEEP_DEG) % 360;
}

/**
 * Degrees of arc from the anchor where a signed percent lands on a nonlinear
 * dial (clamped to ±150°). Inverse of the pct-at-angle response curve.
 */
export function degFromPct(spec: GaugeSpec, pct: number): number {
  if (!spec.nonlinear) return 0;
  const t = Math.min(1, Math.abs(pct) / spec.maxPct) ** (1 / NONLINEAR_GAMMA);
  return t * (SWEEP_DEG / 2);
}

export interface DialSpan {
  /** Arc degrees revealed counterclockwise (below-anchor side) from the top. */
  ccw: number;
  /** Arc degrees revealed clockwise (above-anchor side) from the anchor. */
  cw: number;
}

/**
 * Fill extent measured FROM THE ANCHOR, not the sweep start: on the anchor
 * nothing is painted (the white needle IS the anchor line); below extends
 * ccw, above extends cw. Linear dials anchor at min, so cw spans the sweep.
 */
export function gaugeSpanOf(spec: GaugeSpec, value: number): DialSpan {
  if (!spec.nonlinear) {
    const t = Math.max(0, Math.min(1, (value - spec.min) / (spec.max - spec.min || 1)));
    return { ccw: 0, cw: t * SWEEP_DEG };
  }
  const pct = pctOff(spec, value);
  const deg = degFromPct(spec, pct);
  return pct >= 0 ? { ccw: 0, cw: deg } : { ccw: deg, cw: 0 };
}

export interface DialTone {
  /** Ladder end color above / below the anchor (CSS color strings). */
  above: string;
  below: string;
}

/** Ladder end voices per dial family: price reads market direction, TP reads
 * profit per side, SL burns red on both sides. Linear dials never use it. */
export function dialToneFor(kind: GaugeId, side: 'long' | 'short' | 'buy' | 'sell' | undefined): DialTone {
  if (kind === 'price') return { above: 'var(--bull)', below: 'var(--bear)' };
  if (kind === 'sl') return { above: 'var(--bear)', below: 'var(--bear)' };
  if (kind === 'tp') {
    const aboveIsProfit = side !== 'short' && side !== 'sell';
    return {
      above: aboveIsProfit ? 'var(--bull)' : 'var(--bear)',
      below: aboveIsProfit ? 'var(--bear)' : 'var(--bull)',
    };
  }
  return { above: 'var(--accent)', below: 'var(--accent)' };
}

/**
 * Fixed paint for the dial band: a two-sided ladder ANCHORED AT THE TOP —
 * white at 12 o'clock, quickly through blue, solid side color from ±2.5%
 * outward. The paint never changes with the value; dialMaskGradient reveals
 * anchor → value so the white→blue fade stays put at the top.
 */
export function dialPaintGradient(spec: GaugeSpec, tone: DialTone): string {
  const from = `conic-gradient(from ${SWEEP_START_DEG}deg`;
  if (!spec.nonlinear) {
    return `${from}, var(--ring-color, var(--accent)) 0deg ${SWEEP_DEG}deg, transparent ${SWEEP_DEG}deg)`;
  }
  const blue = degFromPct(spec, 1);
  const far = degFromPct(spec, 2.5);
  const f = (deg: number): string => deg.toFixed(2);
  return (
    `${from}, ${tone.below} 0deg ${f(150 - far)}deg, ` +
    `var(--signal-blue) ${f(150 - blue)}deg, var(--ink) 150deg, ` +
    `var(--signal-blue) ${f(150 + blue)}deg, ${tone.above} ${f(150 + far)}deg ${SWEEP_DEG}deg, ` +
    `transparent ${SWEEP_DEG}deg)`
  );
}

/**
 * Mask revealing the painted ladder from the anchor out to the dialed value.
 * Stop positions are calc() over the registered --_fill-ccw/--_fill-cw
 * numbers, so the reveal glides (M6) and crossing the anchor collapses
 * through the white line instead of jumping sides.
 */
export function dialMaskGradient(spec: GaugeSpec): string {
  if (!spec.nonlinear) {
    return `conic-gradient(from ${SWEEP_START_DEG}deg, white 0deg calc(var(--_fill-cw) * 1deg), transparent calc(var(--_fill-cw) * 1deg))`;
  }
  return (
    `conic-gradient(from ${SWEEP_START_DEG}deg, ` +
    `transparent 0deg calc((150 - var(--_fill-ccw)) * 1deg), ` +
    `white calc((150 - var(--_fill-ccw)) * 1deg) calc((150 + var(--_fill-cw)) * 1deg), ` +
    `transparent calc((150 + var(--_fill-cw)) * 1deg))`
  );
}

/**
 * Price-dial tone ladder: white at the anchor, fading to blue over the first
 * 1%, blue to the side color over 1%..2.5%, solid side past 2.5% (blue owns
 * ~1%, fully saturated by 2-3%). `dialLadderColor` takes the side color so
 * TP/SL dials reuse the same ladder with their profit/loss voice.
 */
export function dialLadderColor(pct: number, side: string): string {
  const a = Math.abs(pct);
  const mix = (to: string, t: number): string =>
    `color-mix(in oklab, ${to} ${Math.round(Math.min(1, Math.max(0, t)) * 100)}%, var(--ink))`;
  if (a <= 0.01) return 'var(--ink)';
  if (a < 1) return mix('var(--signal-blue)', a);
  if (a < 2.5) return `color-mix(in oklab, ${side} ${Math.round(((a - 1) / 1.5) * 100)}%, var(--signal-blue))`;
  return side;
}

export function dialColor(pct: number): string {
  return dialLadderColor(pct, pct > 0 ? 'var(--bull)' : 'var(--bear)');
}

/** Signed percent off the anchor for a centered price-family dial. */
export function pctOff(spec: GaugeSpec, value: number): number {
  return spec.start === 0 ? 0 : ((value - spec.start) / spec.start) * 100;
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
 * Builds the spec for a numeric ring. Price-family dials anchor the mark
 * price (nonlinear, min at lower-left / max at lower-right / anchor on top);
 * size/leverage are plain 300° sweeps. `balance` caps the size dial at the
 * user's account value when known.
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
      return { id, start: 25, min: 25, max, step: 25, nonlinear: false, maxPct: 0 };
    }
    case 'leverage':
      return { id, start: 1, min: 1, max: 50, step: 1, nonlinear: false, maxPct: 0 };
  }
}

/** Dial readout formatting: prices keep cents, sizes/leverage are compact. */
export function formatGauge(spec: GaugeSpec, value: number): string {
  if (spec.id === 'price' || spec.id === 'tp' || spec.id === 'sl') {
    return `$${value.toLocaleString('en-US', { minimumFractionDigits: value >= 1000 ? 0 : 2, maximumFractionDigits: 2 })}`;
  }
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
