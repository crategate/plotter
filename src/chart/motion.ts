/**
 * Shared motion vocabulary — one curve language across canvas rAF tweens, WAAPI
 * and CSS transitions. Every curve eases IN and eases OUT (nonzero start/end
 * acceleration, no overshoot snap): tailored cubic-beziers, never keyword eases.
 *
 * Tone: quiet precision. Surfaces move like weighted paper, not game sprites.
 */

export interface MotionCurve {
  readonly css: string;
  readonly ease: (t: number) => number;
}

function bezierAt(t: number, a1: number, a2: number): number {
  return 3 * a1 * (1 - t) ** 2 * t + 3 * a2 * (1 - t) * t * t + t * t * t;
}

function bezierSlope(t: number, a1: number, a2: number): number {
  return 3 * a1 * (1 - t) ** 2 + 6 * (a2 - a1) * (1 - t) * t + 3 * (1 - a2) * t * t;
}

/** Exact CSS cubic-bezier(x1, y1, x2, y2) solver (Newton-Raphson with bisection fallback). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): MotionCurve {
  const ease = (x: number): number => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = bezierAt(t, x1, x2) - x;
      if (Math.abs(err) < 1e-6) return bezierAt(t, y1, y2);
      const slope = bezierSlope(t, x1, x2);
      if (Math.abs(slope) < 1e-6) break;
      t -= err / slope;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 20; i++) {
      const val = bezierAt(t, x1, x2);
      if (Math.abs(val - x) < 1e-6) break;
      if (val < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return bezierAt(t, y1, y2);
  };
  return { css: `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`, ease };
}

export const MOTION = {
  /** Focus sweep: deliberate travel — gathers from rest, glides right-to-left, lands softly. */
  focusWave: cubicBezier(0.45, 0.02, 0.32, 0.98),
  /** Focus tint: a calm breath of light rather than a switch flipping. */
  focusTint: cubicBezier(0.4, 0, 0.28, 1),
  /** Placement breath: rises from the pane's floor, holds a heartbeat, recedes. */
  placementBreath: cubicBezier(0.42, 0, 0.24, 1),
  /** Pane resize: smooth sliver-to-surface expansion with zero end-twitch. */
  paneResize: cubicBezier(0.45, 0, 0.3, 1),
  /** Theme glide: measured cross-fade across the whole surface. */
  themeGlide: cubicBezier(0.4, 0, 0.2, 1),
  /** Drawer (watchlist): unhurried entry, settled stop. */
  drawer: cubicBezier(0.4, 0, 0.24, 1),
} as const;
