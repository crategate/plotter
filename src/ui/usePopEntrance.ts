import { useLayoutEffect, type RefObject } from 'react';
import { MOTION } from '../chart/motion';

/**
 * Pre-paint popover entrance: blazing log-start bloom on opacity + a whisper of
 * rise/settle and shadow depth. Runs in useLayoutEffect so frame 1 never paints
 * the un-inverted end state; honors prefers-reduced-motion via duration 0.
 */
export function usePopEntrance(ref: RefObject<HTMLElement | null>, open = true): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || !open) return;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const anim = el.animate(
      [
        { opacity: 0, transform: 'translateY(-5px) scale(0.985)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' },
      ],
      { duration: reduced ? 0 : 220, easing: MOTION.snapSoft.css },
    );
    return () => anim.cancel();
  }, [ref, open]);
}
