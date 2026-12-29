/**
 * FLIP helper for DOM A→B position/size moves (DESIGN.md choreography §M / `flip-motion`).
 *
 * Call playFlip() inside useLayoutEffect AFTER the DOM/state mutation and BEFORE
 * the browser paints:
 *   const first = el.getBoundingClientRect(); // before mutation (e.g. click handler)
 *   // ... trigger state update ...
 *   // in useLayoutEffect on the changed dep: playFlip(el, firstRef.current)
 *
 * Why this never flashes Last: measuring Last via getBoundingClientRect() forces
 * layout synchronously, and starting WAAPI in useLayoutEffect installs keyframe 0
 * (the Invert delta) before the browser's single paint for this task. Omitting
 * `fill` returns the element to natural Last styles on finish with zero residual
 * transform override. Never combine with a CSS width/height transition on the
 * same element (one motion, one speed — see `web-motion`).
 */

export interface FlipBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FlipDelta {
  dx: number;
  dy: number;
  sx: number;
  sy: number;
}

/** Inverse delta mapping Last's box back onto First (origin 0 0). */
export function flipDelta(first: FlipBox, last: FlipBox): FlipDelta {
  return {
    dx: first.left - last.left,
    dy: first.top - last.top,
    sx: last.width > 0 ? first.width / last.width : 1,
    sy: last.height > 0 ? first.height / last.height : 1,
  };
}

/** Sub-pixel deltas and tiny size drift (<0.2%) play nothing — avoids 1px jitter tweens. */
export function isFlipIdentity(d: FlipDelta): boolean {
  return Math.abs(d.dx) < 0.5 && Math.abs(d.dy) < 0.5 && Math.abs(d.sx - 1) < 0.002 && Math.abs(d.sy - 1) < 0.002;
}

export interface PlayFlipOptions {
  /** Defaults to token `--d-calm` (264ms). */
  duration?: number;
  /** Defaults to token `--m-calm` (monotonic — never overshoot layout boxes). */
  easing?: string;
  /** Set false for position-only moves where scaling text/icons is unwanted. */
  scale?: boolean;
}

/** Plays Invert → identity on Last's current DOM state, or returns null if no motion is needed. */
export function playFlip(el: HTMLElement, first: FlipBox, options: PlayFlipOptions = {}): Animation | null {
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return null;

  const last = el.getBoundingClientRect();
  const d = flipDelta(first, last);
  if (isFlipIdentity(d)) return null;

  const scale = options.scale !== false;
  const fromTransform = `translate(${d.dx.toFixed(3)}px, ${d.dy.toFixed(3)}px) scale(${scale ? d.sx.toFixed(4) : 1}, ${scale ? d.sy.toFixed(4) : 1})`;
  const toTransform = 'translate(0px, 0px) scale(1, 1)';

  let duration = options.duration;
  let easing = options.easing;
  if (duration === undefined || easing === undefined) {
    const rootStyle = getComputedStyle(document.documentElement);
    if (duration === undefined) {
      const parsed = Number.parseFloat(rootStyle.getPropertyValue('--d-calm'));
      duration = Number.isFinite(parsed) && parsed > 0 ? parsed : 264;
    }
    if (easing === undefined) easing = rootStyle.getPropertyValue('--m-calm').trim() || 'ease-out';
  }

  return el.animate(
    [
      { transform: fromTransform, transformOrigin: '0 0' },
      { transform: toTransform, transformOrigin: '0 0' },
    ],
    { duration, easing },
  );
}
