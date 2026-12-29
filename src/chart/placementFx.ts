/**
 * The lock-in reward: a soft band of light, parallel to and centered on the leg
 * just locked, breathes across the chart. The final point of a drawing is
 * stronger and slower. Charting software, not a video game — low opacity,
 * ease-out, one direction, and skipped entirely under prefers-reduced-motion.
 */
export interface PlacementPulse {
  final: boolean;
  /** Band center, in pixels relative to the element the controller dispatches from. */
  x: number;
  y: number;
  /** Leg direction in degrees (screen coords, y down). */
  angle: number;
}

export class PlacementFx {
  private readonly overlay: HTMLDivElement;
  private readonly media: MediaQueryList | null;
  private accent = 'var(--pl-accent)';

  constructor(container: HTMLElement) {
    this.overlay = document.createElement('div');
    this.overlay.style.position = 'absolute';
    this.overlay.style.inset = '0';
    this.overlay.style.pointerEvents = 'none';
    this.overlay.style.opacity = '0';
    this.overlay.setAttribute('aria-hidden', 'true');
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    container.appendChild(this.overlay);
    this.media = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  }

  /** Keeps the gradient in the active theme's accent. */
  setAccent(accent: string): void {
    this.accent = accent;
  }

  /**
   * One breath: a light band parallel to `angle`, centered on (x, y) — the leg
   * just locked. Single fade up, single fade down, no oscillation.
   */
  pulse({ final, x, y, angle }: PlacementPulse): void {
    if (this.media?.matches === true) return;
    // Enlarged background so the band's center can sit on the leg midpoint.
    // position% formula: image 300% -> p = (150 - midpoint%) / 2.
    // `angle` is the leg's screen angle; a CSS gradient at that exact angle runs
    // perpendicular to it, which makes the bright band parallel to the leg.
    const mx = (x / this.overlay.clientWidth) * 100;
    const my = (y / this.overlay.clientHeight) * 100;
    this.overlay.style.backgroundImage = `linear-gradient(${angle}deg, transparent 40%, color-mix(in srgb, ${this.accent} 26%, transparent) 50%, transparent 60%)`;
    this.overlay.style.backgroundSize = '300% 300%';
    this.overlay.style.backgroundPosition = `${(150 - mx) / 2}% ${(150 - my) / 2}%`;
    this.overlay.animate(
      [{ opacity: 0 }, { opacity: final ? 0.28 : 0.16 }, { opacity: 0 }],
      { duration: final ? 700 : 400, easing: 'ease-out' },
    );
  }

  dispose(): void {
    this.overlay.remove();
  }
}

/** The custom event the interaction controller dispatches on each locked point (not the first). */
export function dispatchPlacementPulse(target: HTMLElement, pulse: PlacementPulse): void {
  target.dispatchEvent(new CustomEvent('plotter:placement-pulse', { detail: pulse, bubbles: false }));
}
