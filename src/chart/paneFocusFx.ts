import type { IChartApi } from 'lightweight-charts';
import type { ChartPalette } from '../theme/palettes';

/** How heavy the resting tint on the focused pane's price scale sits. */
const TINT_ALPHA = 0.05;
/** Peak of the wave sweep and the tint pulse; deliberately barely-there. */
const WAVE_ALPHA = 0.07;
const PULSE_ALPHA = 0.11;
const PULSE_MS = 320;
const WAVE_MS = 480;

function hexToRgba(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (match === null) return hex;
  const value = Number.parseInt(match[1]!, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function alphaOf(color: string, alpha: number): string {
  return color.replace(/rgba\(([^,]+),([^,]+),([^,]+),\s*[\d.]+\)/, (_all, r, g, b) => `rgba(${r},${g},${b},${alpha})`);
}

interface PaneOverlay {
  tint: HTMLDivElement;
  wave: HTMLDivElement;
}

/**
 * Focus feedback on the chart itself: the focused pane's right price scale
 * carries a faint resting tint (lighter on dark palettes, darker on light
 * ones), and when focus moves a quick accent wave sweeps across the pane
 * right-to-left while the scale pulses once. All DOM, all pointer-events:none,
 * honoring prefers-reduced-motion by skipping the wave.
 */
export class PaneFocusFx {
  private overlays = new Map<HTMLElement, PaneOverlay>();
  private tint = `rgba(255,255,255,${TINT_ALPHA})`;
  private tintPulse = `rgba(255,255,255,${PULSE_ALPHA})`;
  private wave = 'rgba(41,98,255,0)';
  private lastScaleWidth = 0;

  constructor(
    private readonly chart: IChartApi,
    // Kept for future repositioning needs; overlays are children of pane elements today.
    readonly container: HTMLElement,
  ) {}

  setPalette(palette: ChartPalette): void {
    const white = palette.kind === 'dark';
    this.tint = `rgba(${white ? '255,255,255' : '0,0,0'},${TINT_ALPHA})`;
    this.tintPulse = alphaOf(this.tint, PULSE_ALPHA);
    this.wave = hexToRgba(palette.accent, WAVE_ALPHA);
    this.refreshOverlays();
  }

  /** Ensures every live pane element carries its overlay pair; drops overlays of removed panes. */
  sync(): void {
    const panes = this.chart.panes();
    const live = new Set<HTMLElement>();
    for (const pane of panes) {
      const element = typeof pane.getHTMLElement === 'function' ? pane.getHTMLElement() : null;
      if (element === null) continue;
      live.add(element);
      let overlay = this.overlays.get(element);
      if (overlay === undefined) {
        const tint = document.createElement('div');
        Object.assign(tint.style, {
          position: 'absolute',
          top: '0',
          right: '0',
          height: '100%',
          width: `${this.scaleWidth()}px`,
          background: this.tint,
          opacity: '0',
          pointerEvents: 'none',
          zIndex: '5',
          transition: 'opacity 160ms ease',
        } satisfies Partial<CSSStyleDeclaration>);
        const wave = document.createElement('div');
        Object.assign(wave.style, {
          position: 'absolute',
          top: '0',
          bottom: '0',
          left: '100%',
          width: '30%',
          background: `linear-gradient(to left, ${this.wave}, transparent)`,
          opacity: '0',
          pointerEvents: 'none',
          willChange: 'transform, opacity',
          zIndex: '6',
        } satisfies Partial<CSSStyleDeclaration>);
        element.appendChild(tint);
        element.appendChild(wave);
        overlay = { tint, wave };
        this.overlays.set(element, overlay);
      } else {
        overlay.tint.style.width = `${this.scaleWidth()}px`;
      }
    }
    for (const [element, overlay] of this.overlays) {
      if (!live.has(element)) {
        overlay.tint.remove();
        overlay.wave.remove();
        this.overlays.delete(element);
      }
    }
  }

  /** Resting state: the tint fades in on the focused pane's scale, out everywhere else. */
  setActive(paneIndex: number | null): void {
    const panes = this.chart.panes();
    for (const [element, overlay] of this.overlays) {
      const index = panes.findIndex((pane) => (typeof pane.getHTMLElement === 'function' ? pane.getHTMLElement() : null) === element);
      overlay.tint.style.opacity = index === paneIndex ? '1' : '0';
    }
  }

  /** One-shot: a wave sweeps right-to-left across the pane while the scale pulses once. */
  pulse(paneIndex: number): void {
    const pane = this.chart.panes()[paneIndex];
    const element = typeof pane?.getHTMLElement === 'function' ? pane.getHTMLElement() : null;
    const overlay = element === null || element === undefined ? undefined : this.overlays.get(element);
    if (overlay === undefined || element === null) return;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (typeof overlay.wave.animate !== 'function') return;
    const distance = -Math.round(element.clientWidth * 1.3);
    overlay.wave.style.left = '100%';
    overlay.wave.animate(
      [
        { transform: 'translateX(0)', opacity: '1' },
        { transform: `translateX(${distance}px)`, opacity: '0' },
      ],
      { duration: WAVE_MS, easing: 'ease-out' },
    );
    overlay.tint.animate(
      [{ background: this.tint }, { background: this.tintPulse }, { background: this.tint }],
      { duration: PULSE_MS, easing: 'ease-in-out' },
    );
  }

  dispose(): void {
    for (const overlay of this.overlays.values()) {
      overlay.tint.remove();
      overlay.wave.remove();
    }
    this.overlays.clear();
  }

  /** Right price scale width so the tint covers exactly the numbers column. */
  private scaleWidth(): number {
    try {
      const width = this.chart.priceScale('right').width();
      if (width > 0) this.lastScaleWidth = width;
    } catch {
      // Node fakes without priceScale: keep the last known width.
    }
    return this.lastScaleWidth > 0 ? this.lastScaleWidth : 64;
  }

  private refreshOverlays(): void {
    for (const overlay of this.overlays.values()) {
      overlay.tint.style.background = this.tint;
      overlay.wave.style.background = `linear-gradient(to left, ${this.wave}, transparent)`;
    }
  }
}
