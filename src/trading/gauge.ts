/**
 * Gauge-dial math for numeric rings — pure and unit-tested.
 *
 * The ring keeps its radial geometry but becomes one continuous dial instead
 * of divided sectors: the pointer angle maps to a value shown big in the
 * center. Two modes:
 *  - `centered` (limit price): 12 o'clock is the current price; clockwise is
 *    above (bull/green), counterclockwise below (bear/red), ±180° sweep.
 *  - `linear` (size, leverage): 12 o'clock is `min`; one full clockwise turn
 *    reaches `max`.
 */

export type GaugeId = 'price' | 'size' | 'leverage' | 'tp' | 'sl';

export interface GaugeSpec {
  id: GaugeId;
  start: number;
  min: number;
  max: number;
  /** Quantization step from `start` (centered) or `min` (linear). */
  step: number;
  centered: boolean;
  /** Degrees of live sweep on each side of 12 o'clock (centered mode only). */
  sweepDeg: number;
}

/** Live value for a pointer angle, quantized to the spec's step. */
export function gaugeValueAtAngle(spec: GaugeSpec, angleDeg: number): number {
  let value: number;
  if (spec.centered) {
    const clamped = Math.max(-spec.sweepDeg, Math.min(spec.sweepDeg, angleDeg));
    const range = clamped >= 0 ? spec.max - spec.start : spec.start - spec.min;
    value = spec.start + (clamped / spec.sweepDeg) * range;
    const steps = Math.round((value - spec.start) / spec.step);
    return clamp(spec, spec.start + steps * spec.step);
  }
  const normalized = ((angleDeg % 360) + 360) % 360;
  value = spec.min + (normalized / 360) * (spec.max - spec.min);
  const steps = Math.round((value - spec.min) / spec.step);
  return clamp(spec, spec.min + steps * spec.step);
}

/** Marker angle (12 o'clock = 0, clockwise degrees) for a value — the inverse of `gaugeValueAtAngle`. */
export function gaugeAngleOf(spec: GaugeSpec, value: number): number {
  if (spec.centered) {
    const range = value >= spec.start ? spec.max - spec.start : spec.start - spec.min;
    const ratio = range === 0 ? 0 : (value - spec.start) / range;
    // The ratio already carries the sign: negative below the anchor.
    return ratio * spec.sweepDeg;
  }
  return ((value - spec.min) / (spec.max - spec.min || 1)) * 360;
}

/** 'bear' below the anchor, 'bull' above — only meaningful for centered gauges. */
export function gaugeTone(spec: GaugeSpec, value: number): 'bull' | 'bear' | undefined {
  if (!spec.centered || value === spec.start) return undefined;
  return value > spec.start ? 'bull' : 'bear';
}

function clamp(spec: GaugeSpec, value: number): number {
  return Math.max(spec.min, Math.min(spec.max, value));
}

/** Sensible price tick for the dial step: coarser as the price grows. */
export function tickFor(price: number): number {
  if (price >= 10_000) return 1;
  if (price >= 1000) return 0.5;
  if (price >= 100) return 0.05;
  if (price >= 10) return 0.01;
  return 0.001;
}

const FULL_TURN = 360;
const HALF_TURN = 180;

/**
 * Builds the spec for a numeric ring. `markPrice` anchors centered dials
 * (limit price at the venue mid, TP/SL around the entry). Size and leverage
 * start pinned at their minimum.
 */
export function gaugeSpecFor(id: GaugeId, markPrice?: number): GaugeSpec {
  switch (id) {
    case 'price':
    case 'tp':
    case 'sl': {
      const anchor = markPrice !== undefined && markPrice > 0 ? markPrice : 100;
      const step = tickFor(anchor);
      // Limit prices breathe ±10% around the mid; TP/SL swing a wider ±25%.
      const span = anchor * (id === 'price' ? 0.1 : 0.25);
      return {
        id,
        start: anchor,
        min: Math.max(step, Math.round((anchor - span) / step) * step),
        max: Math.round((anchor + span) / step) * step,
        step,
        centered: true,
        sweepDeg: HALF_TURN,
      };
    }
    case 'size':
      return { id, start: 25, min: 25, max: 25_000, step: 25, centered: false, sweepDeg: FULL_TURN };
    case 'leverage':
      return { id, start: 1, min: 1, max: 50, step: 1, centered: false, sweepDeg: FULL_TURN };
  }
}

/** Dial readout formatting: prices keep cents, sizes/leverage are compact. */
export function formatGauge(spec: GaugeSpec, value: number): string {
  if (spec.id === 'price' || spec.id === 'tp' || spec.id === 'sl') return `$${value.toFixed(value >= 1000 ? 1 : 2)}`;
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
