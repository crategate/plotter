/**
 * Sticky left-edge value labels for indicator series, one block per pane.
 * The TradingView-style right price axis stays for prices alone; indicator
 * values live here so the chart can hug the right edge without label traffic.
 * Pure DOM, updated only when indicator data or focus changes — never per frame.
 */

export interface LegendLine {
  text: string;
  color: string;
}

export interface LegendPane {
  paneIndex: number;
  lines: LegendLine[];
}

export class IndicatorLegend {
  private root: HTMLDivElement | null = null;
  private container: HTMLElement | null = null;
  private blocks = new Map<number, HTMLDivElement>();
  private resizeObserver: ResizeObserver | null = null;
  /** Latest inputs, re-applied on resize so blocks track their panes. */
  private last: LegendPane[] = [];
  private focused: number | null = null;
  private accent = '#2962ff';

  /** Binds to the chart container. Without a container, set() is a no-op (Node tests). */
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
      this.resizeObserver = new ResizeObserver(() => this.render());
      this.resizeObserver.observe(container);
    }
  }

  /** Replaces every pane block. `paneElements` maps pane index -> its element for vertical placement. */
  set(panes: readonly LegendPane[], paneElements: ReadonlyMap<number, HTMLElement | null>): void {
    this.last = [...panes];
    if (this.root === null) return;
    for (const [index, block] of this.blocks) {
      if (!panes.some((pane) => pane.paneIndex === index)) {
        block.remove();
        this.blocks.delete(index);
      }
    }
    this.render(paneElements);
  }

  /** Highlights the focused pane's block with the palette accent (null clears). */
  highlight(paneIndex: number | null, accent: string): void {
    this.focused = paneIndex;
    this.accent = accent;
    this.render();
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.root?.remove();
    this.root = null;
    this.container = null;
    this.blocks.clear();
    this.last = [];
  }

  private render(paneElements?: ReadonlyMap<number, HTMLElement | null>): void {
    const root = this.root;
    const container = this.container;
    if (root === null || container === null) return;
    const containerTop = container.getBoundingClientRect().top;
    const elements = paneElements;
    for (const pane of this.last) {
      let block = this.blocks.get(pane.paneIndex);
      if (block === undefined) {
        block = document.createElement('div');
        Object.assign(block.style, {
          position: 'absolute',
          left: '8px',
          display: 'flex',
          flexDirection: 'column',
          gap: '1px',
          fontFamily: 'inherit',
          fontSize: '11px',
          fontWeight: '600',
          lineHeight: '1.35',
          padding: '2px 6px',
          borderLeft: '2px solid transparent',
          transition: 'border-color 150ms ease',
          whiteSpace: 'pre',
        } satisfies Partial<CSSStyleDeclaration>);
        root.appendChild(block);
        this.blocks.set(pane.paneIndex, block);
      }
      const element = elements === undefined ? undefined : elements.get(pane.paneIndex);
      if (element !== undefined && element !== null) {
        const top = element.getBoundingClientRect().top - containerTop;
        block.style.top = `${Math.max(0, Math.round(top + 4))}px`;
      }
      block.style.borderLeftColor = this.focused === pane.paneIndex ? this.accent : 'transparent';
      // Rebuild the text only when it differs, so focus changes don't churn text nodes.
      const text = pane.lines.map((line) => line.text).join('');
      if (block.textContent !== text) {
        block.replaceChildren();
        for (const line of pane.lines) {
          const span = document.createElement('span');
          span.textContent = line.text;
          span.style.color = line.color;
          block.appendChild(span);
        }
      }
    }
  }
}
