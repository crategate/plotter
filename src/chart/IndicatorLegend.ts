import { badgeTextColor, pickEdgeValue, spreadLabels, LEGEND_BADGE_GAP, LEGEND_BADGE_HEIGHT } from './legendLayout';

/**
 * Right-axis-style value badges docked to the left edge ("west labels"), one per
 * indicator series, vertically centered ON its line at the leftmost visible bar
 * (priceToCoordinate of the edge value). Positions update smoothly via
 * updatePositions() on pan/zoom, resize, and every frame during state glides.
 */

export interface LegendSeriesProbe {
  priceToCoordinate?: (price: number) => number | null;
}

export interface LegendLine {
  series: LegendSeriesProbe;
  values: readonly (number | null)[];
  color: string;
}

export interface LegendPane {
  paneIndex: number;
  lines: LegendLine[];
  element: HTMLElement | null;
}

interface LabelSlot {
  el: HTMLElement;
  text: string;
  lastFadeAt: number;
  lastTransform: string;
  lastOpacity: string;
}

function inPaneBounds(paneTop: number, paneHeight: number, y: number): boolean {
  return paneHeight === Number.POSITIVE_INFINITY || (y >= paneTop - 2 && y <= paneTop + paneHeight + 2);
}

function formatValue(value: number): string {
  return Math.abs(value) >= 1000 ? value.toFixed(0) : value.toFixed(2);
}

export class IndicatorLegend {
  private root: HTMLDivElement | null = null;
  private container: HTMLElement | null = null;
  private labels = new Map<string, LabelSlot>();
  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private last: LegendPane[] = [];
  private leftLogical = 0;
  private focused: number | null = null;
  private accent = '#2962ff';

  attach(container: HTMLElement): void {
    this.container = container;
    const root = document.createElement('div');
    Object.assign(root.style, {
      position: 'absolute',
      inset: '0',
      overflow: 'hidden',
      pointerEvents: 'none',
      zIndex: '30',
    } satisfies Partial<CSSStyleDeclaration>);
    container.appendChild(root);
    this.root = root;
    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(() => this.updatePositions());
      this.resizeObserver.observe(container);
    }
    // Positions depend on priceScale height/range applied inside the library's
    // rAF draw — compute after paint continuously, touching DOM only on change.
    if (typeof requestAnimationFrame === 'function') {
      const tick = () => {
        if (this.root === null) return;
        this.updatePositions();
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }
  }

  set(panes: readonly LegendPane[], leftLogical?: number): void {
    this.last = [...panes];
    if (leftLogical !== undefined && Number.isFinite(leftLogical)) this.leftLogical = leftLogical;
    if (this.root === null) return;
    const activeKeys = new Set<string>();
    for (const pane of panes) {
      pane.lines.forEach((line, index) => {
        const key = `${pane.paneIndex}:${index}`;
        activeKeys.add(key);
        let slot = this.labels.get(key);
        if (slot === undefined) {
          const el = document.createElement('div');
          Object.assign(el.style, {
            position: 'absolute',
            left: '4px',
            top: '0',
            height: `${LEGEND_BADGE_HEIGHT}px`,
            display: 'flex',
            alignItems: 'center',
            padding: '0 5px',
            borderRadius: '3px',
            fontSize: '10px',
            fontWeight: '700',
            fontVariantNumeric: 'tabular-nums',
            lineHeight: '1',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            transformOrigin: 'left center',
            transition: 'transform 130ms ease-out, background-color 180ms ease, opacity 160ms ease, box-shadow 180ms ease',
            willChange: 'transform',
          } satisfies Partial<CSSStyleDeclaration>);
          this.root!.appendChild(el);
          slot = { el, text: '', lastFadeAt: 0, lastTransform: '', lastOpacity: '' };
          this.labels.set(key, slot);
        }
        slot.el.style.backgroundColor = line.color;
        slot.el.style.color = badgeTextColor(line.color);
      });
    }
    for (const [key, slot] of this.labels) {
      if (!activeKeys.has(key)) {
        slot.el.remove();
        this.labels.delete(key);
      }
    }
    this.applyFocusStyle();
    this.updatePositions();
  }

  highlight(paneIndex: number | null, accent: string): void {
    this.focused = paneIndex;
    this.accent = accent;
    this.applyFocusStyle();
  }

  private applyFocusStyle(): void {
    for (const pane of this.last) {
      pane.lines.forEach((_, index) => {
        const slot = this.labels.get(`${pane.paneIndex}:${index}`);
        if (slot !== undefined) {
          slot.el.style.boxShadow = this.focused === pane.paneIndex
            ? `0 0 0 1px ${this.accent}`
            : '0 1px 3px rgba(0,0,0,0.25)';
        }
      });
    }
  }

  /** Updates the edge value text and rides each badge on its line's live Y. */
  updatePositions(leftLogical?: number): void {
    if (leftLogical !== undefined && Number.isFinite(leftLogical)) this.leftLogical = leftLogical;
    const root = this.root;
    const container = this.container;
    if (root === null || container === null || this.last.length === 0) return;
    const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Pass 1: batch ALL layout/coordinate reads before any DOM writes.
    const containerTop = container.getBoundingClientRect().top;
    const computedPanes = this.last.map((pane) => {
      const rect = pane.element?.getBoundingClientRect();
      const paneTop = rect !== undefined ? rect.top - containerTop : 0;
      const paneHeight = rect?.height ?? Number.POSITIVE_INFINITY;
      const desired: { id: string; y: number }[] = [];
      const values = new Map<string, number | null>();
      const coords = new Map<string, number | null>();
      pane.lines.forEach((line, index) => {
        const id = `${pane.paneIndex}:${index}`;
        const value = pickEdgeValue(line.values, this.leftLogical);
        const coord = value !== null && typeof line.series.priceToCoordinate === 'function'
          ? line.series.priceToCoordinate(value)
          : null;
        values.set(id, value);
        coords.set(id, coord);
        desired.push({ id, y: coord === null ? paneTop : paneTop + coord });
      });
      const minCenter = paneTop + LEGEND_BADGE_HEIGHT / 2 + 2;
      const maxCenter = Number.isFinite(paneHeight) ? paneTop + paneHeight - LEGEND_BADGE_HEIGHT / 2 - 2 : Number.POSITIVE_INFINITY;
      const placed = spreadLabels(desired, LEGEND_BADGE_GAP, minCenter, maxCenter);
      return { pane, paneTop, paneHeight, values, coords, placed };
    });

    // Pass 2: write only changed DOM properties so idle rAF ticks are free.
    const transitionValue = this.transitionValue();
    for (const { pane, paneTop, paneHeight, values, coords, placed } of computedPanes) {
      pane.lines.forEach((_, index) => {
        const id = `${pane.paneIndex}:${index}`;
        const slot = this.labels.get(id);
        if (slot === undefined) return;
        if (slot.el.style.transition !== transitionValue) slot.el.style.transition = transitionValue;
        const value = values.get(id) ?? null;
        const text = value === null ? '' : formatValue(value);
        if (slot.text !== text) {
          slot.text = text;
          slot.el.textContent = text;
          const now = performance.now();
          if (!reduceMotion && now - slot.lastFadeAt > 240) {
            slot.lastFadeAt = now;
            slot.el.animate([{ opacity: 0.45 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
          }
        }
        const y = placed.get(id) ?? paneTop;
        const transform = `translate3d(0, ${(y - LEGEND_BADGE_HEIGHT / 2).toFixed(1)}px, 0)`;
        if (transform !== slot.lastTransform) {
          slot.lastTransform = transform;
          slot.el.style.transform = transform;
        }
        const coord = coords.get(id) ?? null;
        const visible = coord !== null && inPaneBounds(paneTop, paneHeight, y);
        const opacity = visible ? '1' : '0';
        if (opacity !== slot.lastOpacity) {
          slot.lastOpacity = opacity;
          slot.el.style.opacity = opacity;
        }
      });
    }
  }

  private transitionValue(): string {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'background-color 180ms ease, opacity 160ms ease, box-shadow 180ms ease'
      : 'transform 130ms ease-out, background-color 180ms ease, opacity 160ms ease, box-shadow 180ms ease';
  }

  dispose(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.root?.remove();
    this.root = null;
    this.container = null;
    this.labels.clear();
    this.last = [];
  }
}
