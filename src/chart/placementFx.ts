/**
 * The lock-in reward: a subtle background gradient breathes across the chart
 * each time the user locks a placement point, cycling its angle so consecutive
 * points feel like progress. The final point of a drawing breathes stronger.
 * Charting software, not a video game — low opacity, short, ease-out, and
 * skipped entirely under prefers-reduced-motion.
 */
export class PlacementFx {
  private readonly overlay: HTMLDivElement;
  private readonly media: MediaQueryList | null;
  private angle = 0;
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

  /** One breath. `final` (last point of a drawing) is stronger and slower, and swings the gradient further. */
  pulse(final: boolean): void {
    if (this.media?.matches === true) return;
    this.angle = (this.angle + (final ? 180 : 60)) % 360;
    this.overlay.style.background = `linear-gradient(${this.angle}deg, transparent 32%, color-mix(in srgb, ${this.accent} 22%, transparent) 50%, transparent 68%)`;
    this.overlay.animate(
      [
        { opacity: 0 },
        { opacity: final ? 0.6 : 0.35 },
        { opacity: 0 },
      ],
      { duration: final ? 900 : 450, easing: 'ease-out' },
    );
  }

  dispose(): void {
    this.overlay.remove();
  }
}

/** The custom event the interaction controller dispatches on each locked point. */
export function dispatchPlacementPulse(target: HTMLElement, final: boolean): void {
  target.dispatchEvent(new CustomEvent('plotter:placement-pulse', { detail: { final }, bubbles: false }));
}
