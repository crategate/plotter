/**
 * Shared motion vocabulary — one curve language across rAF tweens, WAAPI and CSS.
 * Curves have deliberately DIFFERENT personalities (never one ease-in-out applied
 * to everything): logarithmic launch-then-taper, slow wind-up into a surge and a
 * crisp park, composed S-curves for symmetric morphs, and acceleration exits.
 * Every CSS cubic-bezier and its JS solver below are the exact same curve.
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
  /** Logarithmic launch: ~14x initial velocity, long feather-light taper. Hover-ins, instant feedback, pane grow. */
  snap: cubicBezier(0.06, 0.86, 0.16, 1),
  /** Softer log launch: immediate response without the drama of full snap. Drawer open, popover bloom. */
  snapSoft: cubicBezier(0.14, 0.9, 0.24, 1),
  /** Slow peel -> fast surge -> crisp park (end slope ≈ 0). Tab peek slide-down. */
  surge: cubicBezier(0.82, 0, 0.12, 1),
  /** Slower wind-up, hard acceleration, tiny sharp park right on target. Pane collapse. */
  surgePark: cubicBezier(0.78, 0, 0.14, 0.96),
  /** Focus sweep: rushes in from the right edge then coasts into a soft landing. */
  focusSweep: cubicBezier(0.12, 0.88, 0.22, 1),
  /** Placement breath: gathers weight low, swells upward, settles clean. */
  placementBreath: cubicBezier(0.75, 0, 0.22, 1),
  /** Composed S-curve: symmetric on-screen morphs (theme crossfade, unhover settle, tint fade). */
  glide: cubicBezier(0.42, 0, 0.58, 1),
  /** Exit acceleration: gathers weight reluctantly, leaves briskly. Drawer close, exits. */
  drift: cubicBezier(0.5, 0, 0.78, 0),
  /** Tactile micro-response: border/box-shadow color settle. */
  poise: cubicBezier(0.22, 0.72, 0.32, 1),
} as const;

/** Publishes the exact curves as CSS custom properties so CSS and JS never drift apart. */
export function applyMotionVars(target: HTMLElement): void {
  const vars: Record<string, string> = {
    '--m-snap': MOTION.snap.css,
    '--m-snap-soft': MOTION.snapSoft.css,
    '--m-surge': MOTION.surge.css,
    '--m-surge-park': MOTION.surgePark.css,
    '--m-glide': MOTION.glide.css,
    '--m-drift': MOTION.drift.css,
    '--m-poise': MOTION.poise.css,
  };
  for (const [name, value] of Object.entries(vars)) target.style.setProperty(name, value);
}
