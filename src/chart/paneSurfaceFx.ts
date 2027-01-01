import type { IChartApi } from 'lightweight-charts';
import { paletteFor, type ChartPalette } from '../theme/palettes';
import { MOTION } from './motion';

/**
 * Every pane is its OWN surface — never one shared canvas backdrop.
 *
 * `IPaneApi.getHTMLElement()` returns the `<tr>` table row; mounting children
 * into a `<tr>` corrupts table layout. Instead we mount inside that row's pane
 * body wrapper (`position: relative; overflow: hidden` — the parent of the
 * pane's own `<canvas>` elements, never an axis cell):
 *  - `surface` (zIndex 0, BELOW the canvases at zIndex 1/2): the pane's own
 *    vertical gradient that fades UP from that pane's bottom edge. Colors come
 *    from tweened palette hexes so theme changes glide without snapping.
 *  - `clip` (zIndex 5, `overflow: hidden`, pointer-events: none): strictly clips
 *    every focus and placement animation to THIS pane's rectangle, so a wave or
 *    breath can never bleed into a sibling pane or the price axis.
 */

/** Resting tint alpha on the focused pane's right scale — clearly reads as "this pane is focused". */
const TINT_ALPHA = 0.09;

/**
 * Bottom-to-top resting wash: a theme-accent phosphor floor rising behind the
 * grid and candles (grid/candles draw on canvas ABOVE this layer), easing into
 * clean base by 88%. Deliberately bottom-up — never top-down milky haze (Nord
 * taught us top-lit haze reads as fog over candles).
 */
export function paneSurfaceGradient(palette: ChartPalette): string {
  // `mix` ratio = weight of `bg` (accent weight = 1 - ratio) — getting this
  // backwards once made every floor an 80%-accent neon pool. Kev: the floor is
  // ALMOST the bg color, a hint of accent only, so the ramp reads as gradual,
  // not a flip at the halfway point (hence the eased mid stop).
  const accentWeight = palette.kind === 'dark' ? 0.08 : 0.04;
  const floor = mix(palette.bg, palette.accent, 1 - accentWeight);
  const mid = mix(palette.bg, palette.accent, 1 - accentWeight / 2);
  const crown = mix(palette.bg, palette.panel, 0.65);
  return `linear-gradient(0deg, ${floor} 0%, ${mid} 45%, ${palette.bg} 88%, ${crown} 100%)`;
}

function mix(a: string, b: string, ratio: number): string {
  const hex = (s: string): number => Number.parseInt(s.replace('#', ''), 16);
  const pa = hex(a);
  const pb = hex(b);
  const ch = (shift: number) => {
    const ca = (pa >> shift) & 255;
    const cb = (pb >> shift) & 255;
    return Math.round(ca * ratio + cb * (1 - ratio));
  };
  const byte = (n: number) => n.toString(16).padStart(2, '0');
  return `#${byte(ch(16))}${byte(ch(8))}${byte(ch(0))}`;
}

interface SurfaceLayers {
  surface: HTMLDivElement;
  clip: HTMLDivElement;
  /** Lives over the right price-axis cell, so the tint covers exactly the numbers. */
  tintHost: HTMLElement;
  tint: HTMLDivElement;
  wave: HTMLDivElement;
  glow: HTMLDivElement;
}

export class PaneSurfaceFx {
  private readonly layers = new Map<HTMLElement, SurfaceLayers>();
  private palette: ChartPalette = paletteFor(undefined);
  private activePane: number | null = null;

  constructor(private readonly chart: IChartApi) {}

  /** Re-tints resting gradients and scale tints (called with mixed palettes during theme tweens). */
  setPalette(palette: ChartPalette): void {
    this.palette = palette;
    const backgroundImage = paneSurfaceGradient(palette);
    for (const entry of this.layers.values()) {
      entry.surface.style.backgroundImage = backgroundImage;
      entry.tint.style.backgroundColor = this.tintRgba(TINT_ALPHA);
      const waveAlpha = 0.036;
      entry.wave.style.background = `linear-gradient(to left, transparent 22%, ${this.accentRgba(waveAlpha * 0.55)} 56%, ${this.accentRgba(waveAlpha)} 64%, transparent 96%)`;
      entry.glow.style.background = `linear-gradient(0deg, ${this.accentRgba(0.13)} 0%, ${this.accentRgba(0.05)} 34%, transparent 72%)`;
    }
  }

  /** Ensures every live pane carries its surface pair and removes dead panes' layers. */
  sync(): void {
    const panes = this.chart.panes();
    const live = new Set<HTMLElement>();
    for (const pane of panes) {
      const host = this.hostForPane(pane);
      if (host === null) continue;
      live.add(host);
      if (!this.layers.has(host)) this.createLayers(pane, host);
    }
    for (const [element, entry] of this.layers) {
      if (!live.has(element)) {
        entry.surface.remove();
        entry.clip.remove();
        entry.tint.remove();
        this.layers.delete(element);
      }
    }
    this.setActive(this.activePane);
  }

  /** Resting scale tint follows the focused pane; everything else fades out. */
  setActive(paneIndex: number | null): void {
    this.activePane = paneIndex;
    const panes = this.chart.panes();
    const activeHost = paneIndex !== null ? this.hostForPane(panes[paneIndex]) : null;
    for (const [host, entry] of this.layers) {
      entry.tint.dataset.on = host === activeHost ? 'true' : 'false';
    }
  }

  /**
   * Subtle right-to-left sweep confined to `paneIndex` ONLY. The ribbon starts
   * off the right edge and exits off the left, fading in and out inside a
   * single ease-in-out cubic-bezier curve. No-op under reduced motion.
   */
  focusPulse(paneIndex: number): void {
    const element = this.paneElement(paneIndex);
    const entry = element === null ? undefined : this.layers.get(element);
    if (entry === undefined || this.reduceMotion()) return;
    // Rapid focus hops or held-key locks must replace the running WAAPI animation, not stack on it.
    entry.wave.getAnimations().forEach((anim) => anim.cancel());
    entry.wave.animate(
      [
        { transform: 'translateX(100%)', opacity: '0' },
        { transform: 'translateX(68%)', opacity: '1', offset: 0.18 },
        { transform: 'translateX(-8%)', opacity: '1', offset: 0.8 },
        { transform: 'translateX(-100%)', opacity: '0' },
      ],
      { duration: 600, easing: MOTION.focusSweep.css },
    );
    // Never pulse the scale tint opacity (1 -> 0.55 -> 1 blinked twice on focus entry).
    // The tint's resting CSS opacity transition alone glides the background lighter.
  }

  /** Background breath scoped to ONE pane, rising from its bottom edge upward. */
  placementBreath(paneIndex: number, final: boolean): void {
    const element = this.paneElement(paneIndex);
    const entry = element === null ? undefined : this.layers.get(element);
    if (entry === undefined || this.reduceMotion()) return;
    entry.glow.getAnimations().forEach((anim) => anim.cancel());
    entry.glow.animate(
      [
        { opacity: '0', transform: 'scaleY(0.98)' },
        { opacity: final ? '0.62' : '0.42', transform: 'scaleY(1)', offset: 0.38, easing: MOTION.glide.css },
        { opacity: '0', transform: 'scaleY(1)' },
      ],
      { duration: final ? 860 : 620, easing: MOTION.placementBreath.css },
    );
  }

  dispose(): void {
    for (const entry of this.layers.values()) {
      entry.surface.remove();
      entry.clip.remove();
    }
    this.layers.clear();
  }

  private createLayers(pane: unknown, host: HTMLElement): SurfaceLayers {
    const surface = document.createElement('div');
    Object.assign(surface.style, {
      position: 'absolute',
      inset: '0',
      zIndex: '0',
      pointerEvents: 'none',
      backgroundColor: this.palette.bg,
      backgroundImage: paneSurfaceGradient(this.palette),
    } satisfies Partial<CSSStyleDeclaration>);

    // The tint goes over the price-axis cell, not the plot body — it must sit
    // on the numbers, never bleed into the chart area.
    const tintHost = this.axisHostForPane(pane);
    const tint = document.createElement('div');
    tint.className = 'pl-focus-tint';
    tint.dataset.on = 'false';
    Object.assign(tint.style, {
      position: 'absolute',
      inset: '0',
      backgroundColor: this.tintRgba(TINT_ALPHA),
      pointerEvents: 'none',
    } satisfies Partial<CSSStyleDeclaration>);
    if (tintHost !== null) {
      if (getComputedStyle(tintHost).position === 'static') tintHost.style.position = 'relative';
      tintHost.appendChild(tint);
    }

    const wave = document.createElement('div');
    Object.assign(wave.style, {
      position: 'absolute',
      top: '0',
      bottom: '0',
      left: '0',
      width: '100%',
      opacity: '0',
      willChange: 'transform, opacity',
      pointerEvents: 'none',
    } satisfies Partial<CSSStyleDeclaration>);

    const glow = document.createElement('div');
    Object.assign(glow.style, {
      position: 'absolute',
      inset: '0',
      opacity: '0',
      background: `linear-gradient(0deg, ${this.accentRgba(0.13)} 0%, ${this.accentRgba(0.05)} 34%, transparent 72%)`,
      willChange: 'opacity, transform',
      transformOrigin: '50% 100%',
      pointerEvents: 'none',
    } satisfies Partial<CSSStyleDeclaration>);

    const clip = document.createElement('div');
    Object.assign(clip.style, {
      position: 'absolute',
      inset: '0',
      overflow: 'hidden',
      zIndex: '5',
      pointerEvents: 'none',
    } satisfies Partial<CSSStyleDeclaration>);
    clip.appendChild(wave);
    clip.appendChild(glow);

    // Background sits directly on the pane element at zIndex 0 (under canvases);
    // clip wrapper rides above at zIndex 5 with overflow hidden.
    host.prepend(surface);
    host.appendChild(clip);
    const entry = { surface, clip, tintHost: tintHost ?? host, tint, wave, glow };
    this.layers.set(host, entry);
    this.setPalette(this.palette);
    return entry;
  }

  /** The right price-axis cell's canvas host — where the numbers live. */
  private axisHostForPane(pane: unknown): HTMLElement | null {
    if (pane === undefined || pane === null || typeof (pane as { getHTMLElement?: unknown }).getHTMLElement !== 'function') return null;
    const row = (pane as { getHTMLElement(): HTMLElement | null }).getHTMLElement();
    if (row === null) return null;
    const cells = Array.from(row.children).filter(
      (cell): cell is HTMLElement => cell instanceof HTMLElement && cell.tagName === 'TD',
    );
    const axisCell = cells.at(-1) ?? null;
    if (axisCell === null) return null;
    for (const child of Array.from(axisCell.children)) {
      if (child instanceof HTMLElement && child.querySelector('canvas') !== null) return child;
    }
    return axisCell;
  }

  private paneElement(paneIndex: number): HTMLElement | null {
    return this.hostForPane(this.chart.panes()[paneIndex]);
  }

  /** Finds the pane-body wrapper holding the plot canvases (widest td child with canvases — never an axis). */
  private hostForPane(pane: unknown): HTMLElement | null {
    if (pane === undefined || pane === null || typeof (pane as { getHTMLElement?: unknown }).getHTMLElement !== 'function') return null;
    const row = (pane as { getHTMLElement(): HTMLElement | null }).getHTMLElement();
    if (row === null) return null;
    // Only the plot pane's <td> carries inline position: relative; the left/right
    // price-axis <td>s carry only padding:0. Its single child div is the canvas host.
    for (const cell of Array.from(row.children)) {
      if (cell instanceof HTMLElement && cell.tagName === 'TD' && cell.style.position === 'relative') {
        for (const child of Array.from(cell.children)) {
          if (child instanceof HTMLElement && child.querySelector('canvas') !== null) return child;
        }
      }
    }
    return null;
  }

  private accentRgba(alpha: number): string {
    return rgbaFromHex(this.palette.accent, alpha);
  }

  private tintRgba(alpha: number): string {
    const white = this.palette.kind === 'dark';
    return `rgba(${white ? '255,255,255' : '0,0,0'},${alpha})`;
  }

  private reduceMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
}

function rgbaFromHex(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (match === null) return hex;
  const n = Number.parseInt(match[1]!, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
