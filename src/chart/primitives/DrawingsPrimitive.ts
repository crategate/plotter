import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  PrimitiveHoveredItem,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
  UTCTimestamp,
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
import { drawDrawing, type Frame, type HarmonicAnim } from '../render/drawDrawing';
import { DEFAULT_DRAW_COLORS, drawingColorsFor, type ChartPalette, type DrawingColors } from '../../theme/palettes';
import type { Candle } from '../../types/market';
import type { Viewport } from '../render/hitTest';
import { hitTestDrawing, type HitResult } from '../render/hitTest';
import { createProjector, scaleProjector, type Projector, type SeriesMeta } from '../render/projector';
import { computeLegRatios } from '../../drawings/harmonics';
import { HARMONIC_POINTS } from '../../types/drawing';

/** Canvas target type, derived from the renderer signature so fancy-canvas types never need to be a direct dependency. */
export type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

const PENDING_ID = '__pending__';
const PENDING_SCOPE = { symbol: '', workspaceId: '', ownerId: '' };

/** Animation durations in ms, mirrored in drawDrawing. */
const PREVIEW_SLIDE_MS = 130;
const RATIO_PULSE_MS = 450;
const LOCK_FLOURISH_MS = 320;

/** The candle the harmonic cursor is on: drawn enlarged and recolored over the real bar. */
export interface CandleHighlight {
  index: number;
  bar: Candle;
}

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
  /** Candle highlighted during harmonic placement, or null. */
  private highlight: CandleHighlight | null = null;
  /** Harmonic placement animation state, updated on every pending change. */
  private anim = {
    previewFromLogical: null as number | null,
    previewToLogical: null as number | null,
    previewT0: Number.NEGATIVE_INFINITY,
    ratioPulseT0: Number.NEGATIVE_INFINITY,
    lockT0: Number.NEGATIVE_INFINITY,
    lockKey: '',
  };
  /** Signature of the last pending harmonic, so setPending can detect what changed. */
  private lastPendingSig: { placedCount: number; previewLogical: number | null; ratios: string } | null = null;
  private rafId: number | null = null;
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
    this.lastPendingSig = null;
    this.anim.previewFromLogical = null;
    this.anim.previewToLogical = null;
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.rafId);
    this.rafId = null;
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

  /** Highlights one candle (bar index + its OHLC) during harmonic placement; null clears it. */
  setCandleHighlight(highlight: CandleHighlight | null): void {
    const same = this.highlight !== null && highlight !== null && this.highlight.index === highlight.index;
    if (same || (this.highlight === null && highlight === null)) return;
    this.highlight = highlight;
    this.invalidate();
  }

  /**
   * Records what changed in the pending harmonic and drives the frame animations:
   * the preview point slides to the cursor candle, the live ratio pulses on change,
   * and a freshly locked point flourishes before settling.
   */
  private noteHarmonicAnim(anchors: HarmonicAnchors): void {
    const now = typeof performance === 'undefined' ? 0 : performance.now();
    const placedCount = HARMONIC_POINTS.filter((point) => anchors[point] !== undefined).length;
    const placing = placedCount < HARMONIC_POINTS.length ? HARMONIC_POINTS[placedCount] : undefined;
    const previewAnchor = placing !== undefined ? anchors[placing] : undefined;
    const previewLogical = previewAnchor !== undefined ? this.logicalOf(previewAnchor.time) : null;

    if (placedCount > (this.lastPendingSig?.placedCount ?? 0)) {
      this.anim.lockT0 = now;
      this.anim.lockKey = HARMONIC_POINTS[placedCount - 1] ?? '';
    }
    if (previewLogical !== null && previewLogical !== this.lastPendingSig?.previewLogical) {
      this.anim.previewFromLogical = this.lastPendingSig?.previewLogical ?? previewLogical;
      this.anim.previewToLogical = previewLogical;
      this.anim.previewT0 = now;
    }
    const ratios = computeLegRatios(anchors);
    const ratiosSig = [ratios.ab, ratios.bc, ratios.cd, ratios.ad]
      .map((value) => (value === null ? '' : value.toFixed(4)))
      .join('|');
    if (this.lastPendingSig !== null && ratiosSig !== this.lastPendingSig.ratios) this.anim.ratioPulseT0 = now;
    this.lastPendingSig = { placedCount, previewLogical, ratios: ratiosSig };
    this.drive();
  }

  /** Logical (bar index, fractional) position of a bar time from the series metadata. */
  private logicalOf(time: UTCTimestamp): number | null {
    const { barSeconds, lastTime, count } = this.meta;
    if (barSeconds <= 0 || lastTime === null) return null;
    return count - 1 - (Number(lastTime) - Number(time)) / barSeconds;
  }

  /** Keeps requestUpdate firing once per frame until every animation has settled. */
  private drive(): void {
    if (this.rafId !== null || typeof requestAnimationFrame !== 'function') return;
    const tick = (): void => {
      this.rafId = null;
      if (!this.animActive()) return;
      this.invalidate();
      this.drive();
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private animActive(): boolean {
    const now = typeof performance === 'undefined' ? 0 : performance.now();
    const previewAge = now - this.anim.previewT0;
    return (
      (this.anim.previewToLogical !== null && previewAge < PREVIEW_SLIDE_MS) ||
      now - this.anim.ratioPulseT0 < RATIO_PULSE_MS ||
      now - this.anim.lockT0 < LOCK_FLOURISH_MS
    );
  }

  private harmonicAnim(): HarmonicAnim {
    return {
      now: typeof performance === 'undefined' ? Number.POSITIVE_INFINITY : performance.now(),
      previewFromLogical: this.anim.previewFromLogical ?? undefined,
      previewToLogical: this.anim.previewToLogical ?? undefined,
      previewT0: this.anim.previewT0,
      ratioPulseT0: this.anim.ratioPulseT0,
      lockT0: this.anim.lockT0,
      lockKey: this.anim.lockKey,
    };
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
      this.lastPendingSig = null;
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
      this.lastPendingSig = null;
    }
    if (this.pending !== null && isHarmonic(this.pending)) this.noteHarmonicAnim(this.pending.anchors);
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
      this.drawHighlight(frame);
      this.drawAll(list, frame);
    });
    this.drive();
  }

  /**
   * The selected candle drawn enlarged and recolored over the real bar: same
   * OHLC (so the same height), thicker wick and body, in the theme's PRZ color.
   */
  private drawHighlight(frame: Frame): void {
    const highlight = this.highlight;
    if (highlight === null) return;
    const x = frame.project.xOfLogical(highlight.index);
    if (x === null) return;
    const yOf = (price: number): number | null => frame.project.yOf(price);
    const yHigh = yOf(highlight.bar.high);
    const yLow = yOf(highlight.bar.low);
    const yOpen = yOf(highlight.bar.open);
    const yClose = yOf(highlight.bar.close);
    if (yHigh === null || yLow === null || yOpen === null || yClose === null) return;
    const bodyWidth = Math.max(frame.project.barWidth() * 1.5, 5 * frame.scale);
    frame.ctx.save();
    frame.ctx.globalAlpha = 0.95;
    frame.ctx.fillStyle = this.colors.prz;
    frame.ctx.strokeStyle = this.colors.prz;
    frame.ctx.lineWidth = 2.5 * frame.scale;
    frame.ctx.beginPath();
    frame.ctx.moveTo(x, yHigh);
    frame.ctx.lineTo(x, yLow);
    frame.ctx.stroke();
    const top = Math.min(yOpen, yClose);
    const bodyHeight = Math.max(Math.abs(yClose - yOpen), frame.scale);
    frame.ctx.fillRect(x - bodyWidth / 2, top, bodyWidth, bodyHeight);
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
      frame.anim = isPending && isHarmonic(drawing) && this.animActive() ? this.harmonicAnim() : undefined;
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
