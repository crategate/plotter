import { useLayoutEffect, type RefObject } from 'react';

/**
 * Pre-paint popover entrance using the DESIGN.md token pairing: transform rides
 * the spring `--m-soft` (subtle 1.5% overshoot) while opacity rides monotonic
 * `--m-feather` so alpha never exceeds 1 (no clamp-flash). Runs in useLayoutEffect
 * so frame 1 never paints the un-inverted end state. Reduced motion uses duration
 * 0 (WAAPI still resolves `finished`, per the web-motion skill).
 */
export function usePopEntrance(ref: RefObject<HTMLElement | null>, open = true): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || !open) return;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const rootStyle = getComputedStyle(document.documentElement);
    const softEase = rootStyle.getPropertyValue('--m-soft').trim() || 'ease-out';
    const featherEase = rootStyle.getPropertyValue('--m-feather').trim() || 'ease-out';
    const parsedDur = Number.parseFloat(rootStyle.getPropertyValue('--d-soft'));
    const duration = reduced ? 0 : Number.isFinite(parsedDur) && parsedDur > 0 ? parsedDur : 293;

    const lift = el.animate(
      [
        { transform: 'translateY(-5px) scale(0.985)' },
        { transform: 'translateY(0) scale(1)' },
      ],
      { duration, easing: softEase },
    );
    const fade = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduced ? 0 : 160, easing: featherEase });
    return () => {
      lift.cancel();
      fade.cancel();
    };
  }, [ref, open]);
}
