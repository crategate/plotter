import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  PrimitiveHoveredItem,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts';
import {
  createAxisLineDrawing,
  createHarmonicDrawing,
  createTwoAnchorDrawing,
  isAxisLine,
  isHarmonic,
  isTwoAnchor,
  type AnchorPair,
  type AxisLineKind,
  type ChartAnchor,
  type Drawing,
  type DrawingKind,
  type HarmonicAnchors,
  type TwoAnchorKind,
} from '../../types/drawing';
import { drawDrawing, type Frame } from '../render/drawDrawing';
import { DEFAULT_DRAW_COLORS, drawingColorsFor, type ChartPalette, type DrawingColors } from '../../theme/palettes';
import type { Viewport } from '../render/hitTest';
import { hitTestDrawing, type HitResult } from '../render/hitTest';
import { createProjector, scaleProjector, type Projector, type SeriesMeta } from '../render/projector';

/** Canvas target type, derived from the renderer signature so fancy-canvas types never need to be a direct dependency. */
export type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

const PENDING_ID = '__pending__';
const PENDING_SCOPE = { symbol: '', workspaceId: '', ownerId: '' };

/**
 * Renders every drawing on the chart and answers "what is under the cursor".
 * Committed drawings come from the store. In-flight drag, hover and placement
 * state are pushed here imperatively and never touch React or Zustand until commit.
 */
export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private requestUpdate: (() => void) | null = null;
  private projector: Projector | null = null;
  private drawings: readonly Drawing[] = [];
  private selectedId: string | null = null;
  private hoveredId: string | null = null;
  private overrides = new Map<string, AnchorPair | HarmonicAnchors | ChartAnchor>();
  private pending: Drawing | null = null;
  /** Bar index whose candle is highlighted during harmonic placement, or null. */
  private highlightBar: number | null = null;
  private meta: SeriesMeta = { barSeconds: 0, lastTime: null, count: 0 };
  private viewport: Viewport = { width: 0, height: 0 };
  private colors: DrawingColors = DEFAULT_DRAW_COLORS;
  /** The library caches by array reference, so this array must stay stable. */
  private readonly views: readonly IPrimitivePaneView[];

  constructor() {
    this.views = Object.freeze([new DrawingsPaneView(this)]);
  }

  get project(): Projector | null {
    return this.projector;
  }

  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time>): void {
    this.requestUpdate = requestUpdate;
    this.projector = createProjector(chart, series, () => this.meta);
  }

  detached(): void {
    this.requestUpdate = null;
    this.projector = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  /** Called by the chart on pointer moves. Drives the cursor style and the `hoveredObjectId` in chart events. */
  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    const hit = this.hitTestAt(x, y);
    if (hit === null) return null;
    const isHandle = hit.handle !== 'body';
    return {
      externalId: `${hit.drawingId}:${hit.handle}`,
      zOrder: 'top',
      cursorStyle: isHandle ? 'pointer' : 'move',
      hitTestPriority: isHandle ? 2 : 1,
      distance: 0,
    };
  }

  /**
   * Top-most drawing under the cursor. The controller calls this directly so
   * pointer handling never depends on chart event ordering. Handles of any
   * drawing beat the body of any other, so an endpoint stays grabbable where
   * drawings overlap.
   */
  hitTestAt(x: number, y: number): HitResult | null {
    if (this.projector === null) return null;
    const list = this.snapshot();
    const at = { x, y };
    for (const parts of ['handle', 'body'] as const) {
      for (let i = list.length - 1; i >= 0; i--) {
        const hit = hitTestDrawing(list[i], this.projector, at, this.viewport, { parts });
        if (hit !== null) return hit;
      }
    }
    return null;
  }

  setDrawings(drawings: readonly Drawing[]): void {
    this.drawings = drawings;
    this.invalidate();
  }

  setSelected(id: string | null): void {
    this.selectedId = id;
    this.invalidate();
  }

  /** Retints every drawing that has no explicit style overrides to match `palette`. */
  setTheme(palette: ChartPalette): void {
    this.colors = drawingColorsFor(palette);
    this.invalidate();
  }

  setHovered(id: string | null): void {
    if (this.hoveredId === id) return;
    this.hoveredId = id;
    this.invalidate();
  }

  setSeriesMeta(meta: SeriesMeta): void {
    this.meta = meta;
    this.invalidate();
  }

  /** Highlights one candle (bar index) during harmonic placement; null clears it. */
  setCandleHighlight(index: number | null): void {
    if (this.highlightBar === index) return;
    this.highlightBar = index;
    this.invalidate();
  }

  /** Swaps a committed drawing's anchors for the duration of a drag. The commit goes through the store. */
  setOverride(id: string, anchors: AnchorPair | HarmonicAnchors | ChartAnchor): void {
    this.overrides.set(id, anchors);
    this.invalidate();
  }

  clearOverride(id: string): void {
    if (this.overrides.delete(id)) this.invalidate();
  }

  /** Shows the in-progress drawing while a tool is being placed. */
  setPending(kind: null): void;
  setPending(kind: TwoAnchorKind, anchors: AnchorPair): void;
  setPending(kind: AxisLineKind, anchor: ChartAnchor): void;
  setPending(kind: 'harmonic_xabcd', anchors: HarmonicAnchors): void;
  setPending(kind: DrawingKind | null, anchors?: AnchorPair | HarmonicAnchors | ChartAnchor): void {
    if (kind === null || anchors === undefined) {
      this.pending = null;
    } else if (kind === 'harmonic_xabcd' && !Array.isArray(anchors) && !('time' in anchors)) {
      this.pending = { ...createHarmonicDrawing(anchors, PENDING_SCOPE), id: PENDING_ID };
    } else if ((kind === 'horizontal_line' || kind === 'vertical_line') && !Array.isArray(anchors) && 'time' in anchors) {
      this.pending = { ...createAxisLineDrawing(kind, anchors, PENDING_SCOPE), id: PENDING_ID };
    } else if (
      kind !== 'harmonic_xabcd' &&
      kind !== 'horizontal_line' &&
      kind !== 'vertical_line' &&
      Array.isArray(anchors)
    ) {
      this.pending = { ...createTwoAnchorDrawing(kind, anchors, PENDING_SCOPE), id: PENDING_ID };
    } else {
      this.pending = null;
    }
    this.invalidate();
  }

  draw(target: RenderTarget): void {
    const projector = this.projector;
    if (projector === null) return;
    const list = this.snapshot();

    target.useBitmapCoordinateSpace(({ context, mediaSize, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
      this.viewport = { width: mediaSize.width, height: mediaSize.height };
      const frame: Frame = {
        ctx: context,
        project: scaleProjector(projector, horizontalPixelRatio, verticalPixelRatio),
        width: bitmapSize.width,
        height: bitmapSize.height,
        scale: horizontalPixelRatio,
        phase: 'geometry',
        selected: false,
        colors: this.colors,
      };
      this.drawHighlight(frame);
      this.drawAll(list, frame);
    });

    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      const frame: Frame = {
        ctx: context,
        project: projector,
        width: mediaSize.width,
        height: mediaSize.height,
        scale: 1,
        phase: 'labels',
        selected: false,
        colors: this.colors,
      };
      this.drawAll(list, frame);
    });
  }

  /** Translucent band over the candle the harmonic cursor is on, so the placement target is obvious. */
  private drawHighlight(frame: Frame): void {
    if (this.highlightBar === null) return;
    const x = frame.project.xOfLogical(this.highlightBar);
    if (x === null) return;
    const barWidth = Math.max(frame.project.barWidth(), 2);
    const left = x - barWidth / 2;
    frame.ctx.save();
    frame.ctx.globalAlpha = 0.16;
    frame.ctx.fillStyle = this.colors.harmonic;
    frame.ctx.fillRect(left, 0, barWidth, frame.height);
    frame.ctx.globalAlpha = 0.55;
    frame.ctx.strokeStyle = this.colors.harmonic;
    frame.ctx.lineWidth = frame.scale;
    for (const edge of [left, left + barWidth]) {
      frame.ctx.beginPath();
      frame.ctx.moveTo(edge, 0);
      frame.ctx.lineTo(edge, frame.height);
      frame.ctx.stroke();
    }
    frame.ctx.restore();
  }

  private drawAll(list: readonly Drawing[], frame: Frame): void {
    frame.ctx.save();
    for (const drawing of list) {
      frame.ctx.save();
      const isPending = drawing.id === PENDING_ID;
      frame.selected = drawing.id === this.selectedId || isPending;
      frame.hovered = drawing.id === this.hoveredId;
      frame.preview = isPending;
      drawDrawing(drawing, frame);
      frame.ctx.restore();
    }
    frame.ctx.restore();
  }

  /** Committed drawings with any drag override applied, plus the placement preview on top. */
  private snapshot(): Drawing[] {
    const list = this.drawings.map((drawing) => {
      const override = this.overrides.get(drawing.id);
      if (override === undefined) return drawing;
      if (isAxisLine(drawing) && !Array.isArray(override) && 'time' in override) return { ...drawing, anchor: override };
      if (isTwoAnchor(drawing) && Array.isArray(override)) return { ...drawing, anchors: override };
      if (isHarmonic(drawing) && !Array.isArray(override) && !('time' in override)) return { ...drawing, anchors: override };
      return drawing;
    });
    if (this.pending !== null) list.push(this.pending);
    return list;
  }

  private invalidate(): void {
    this.requestUpdate?.();
  }
}

/** One stable view that is also its own renderer, so nothing is allocated per frame. */
class DrawingsPaneView implements IPrimitivePaneView, IPrimitivePaneRenderer {
  constructor(private readonly source: DrawingsPrimitive) {}

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }

  renderer(): IPrimitivePaneRenderer {
    return this;
  }

  draw(target: RenderTarget): void {
    this.source.draw(target);
  }
}
