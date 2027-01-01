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
  createFibChannelDrawing,
  createHarmonicDrawing,
  createTwoAnchorDrawing,
  isAxisLine,
  isFibChannel,
  isHarmonic,
  isTwoAnchor,
  type AnchorPair,
  type AxisLineKind,
  type ChartAnchor,
  type Drawing,
  type DrawingKind,
  type FibChannelAnchors,
  type HarmonicAnchors,
  type TwoAnchorKind,
} from '../../types/drawing';
import { drawDrawing, type Frame, type HarmonicAnim } from '../render/drawDrawing';
import { DEFAULT_DRAW_COLORS, drawingColorsFor, type ChartPalette, type DrawingColors } from '../../theme/palettes';
import type { Candle } from '../../types/market';
import type { Viewport } from '../render/hitTest';
import { hitTestDrawing, type HitResult } from '../render/hitTest';
import { createProjector, scaleProjector, type Projector, type SeriesMeta } from '../render/projector';
import { computeLegRatios, harmonicStillValid } from '../../drawings/harmonics';
import { HARMONIC_POINTS, type HarmonicPoint } from '../../types/drawing';

/** Canvas target type, derived from the renderer signature so fancy-canvas types never need to be a direct dependency. */
export type RenderTarget = Parameters<IPrimitivePaneRenderer['draw']>[0];

const PENDING_ID = '__pending__';
const PENDING_SCOPE = { symbol: '', workspaceId: '', ownerId: '' };

/** Animation durations in ms, mirrored in drawDrawing. */
const PREVIEW_SLIDE_MS = 340;
const RATIO_FADE_MS = 600;
/** Steady tint level of the live ratio label once its fade settles (mix toward the PRZ color). */
const RATIO_TINT = 0.4;
/** Fade duration for the placement preview's valid/invalid color change. Mirrored in drawDrawing. */
const VALIDITY_FADE_MS = 400;
const LOCK_FLOURISH_MS = 600;
const CELEBRATE_MS = 750;
const HIGHLIGHT_MS = 160;

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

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
  private overrides = new Map<string, AnchorPair | FibChannelAnchors | HarmonicAnchors | ChartAnchor>();
  private pending: Drawing | null = null;
  /** Candle highlighted during harmonic placement, or null. */
  private highlight: CandleHighlight | null = null;
  /** Harmonic placement animation state, updated on every pending change. */
  private anim = {
    previewFromLogical: null as number | null,
    previewToLogical: null as number | null,
    previewFromPrice: null as number | null,
    previewToPrice: null as number | null,
    previewT0: Number.NEGATIVE_INFINITY,
    ratioPulseT0: Number.NEGATIVE_INFINITY,
    ratioFadeFrom: 0,
    lockT0: Number.NEGATIVE_INFINITY,
    lockKey: '',
    validT0: Number.NEGATIVE_INFINITY,
    validFadeFrom: 0,
  };
  /** Whether the pending harmonic's placed points still match some textbook pattern. */
  private valid = true;
  /** Signature of the last pending harmonic, so setPending can detect what changed. */
  private lastPendingSig: { placedCount: number; previewLogical: number | null; previewPrice: number | null; ratios: string } | null = null;
  /** The committed drawing playing its lock-in celebration, and when it started. */
  private celebrateId: string | null = null;
  private celebrateT0 = Number.NEGATIVE_INFINITY;
  /** When the highlighted candle changed, so its grow-in animates. */
  private highlightT0 = Number.NEGATIVE_INFINITY;
  private rafId: number | null = null;
  private meta: SeriesMeta = { barSeconds: 0, lastTime: null, count: 0 };
  private viewport: Viewport = { width: 0, height: 0 };
  private colors: DrawingColors = DEFAULT_DRAW_COLORS;
  /** The library caches by array reference, so this array must stay stable. */
  private readonly views: readonly IPrimitivePaneView[];

  constructor() {
    this.views = Object.freeze([new DrawingsPaneView(this), new HighlightPaneView(this)]);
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
    if (this.celebrateId !== null && !drawings.some((drawing) => drawing.id === this.celebrateId)) {
      this.celebrateId = null;
    }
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
    this.highlightT0 = typeof performance === 'undefined' ? 0 : performance.now();
    this.drive();
    this.invalidate();
  }

  /** Plays the lock-in celebration on a freshly committed drawing: vertices pop outward, legs thicken, then everything settles. */
  celebrateDrawing(id: string): void {
    this.celebrateId = id;
    this.celebrateT0 = typeof performance === 'undefined' ? 0 : performance.now();
    this.drive();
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
      // The freshly locked ratio labels are the diagonals through the new point whose other endpoint is also placed.
      const lockedPoint = HARMONIC_POINTS[placedCount - 1];
      const diagonals: [string, string][] = [
        ['X', 'B'],
        ['A', 'C'],
        ['B', 'D'],
        ['X', 'D'],
      ];
      const keys = diagonals
        .filter(([from, to]) => (from === lockedPoint || to === lockedPoint) && anchors[from as HarmonicPoint] !== undefined && anchors[to as HarmonicPoint] !== undefined)
        .map(([from, to]) => `${from}${to}`);
      this.anim.lockT0 = now;
      this.anim.lockKey = keys.join('|');
    }
    if (previewLogical !== null && previewAnchor !== undefined && previewLogical !== this.lastPendingSig?.previewLogical) {
      // Chase, don't jump-cut: when updates arrive faster than the slide settles,
      // start from wherever the preview point currently is on screen — both axes.
      let fromLogical = this.lastPendingSig?.previewLogical ?? previewLogical;
      let fromPrice = this.lastPendingSig?.previewPrice ?? previewAnchor.price;
      const age = now - this.anim.previewT0;
      if (age < PREVIEW_SLIDE_MS && this.anim.previewFromLogical !== null && this.anim.previewToLogical !== null) {
        const t = easeOutCubic(Math.min(1, Math.max(0, age / PREVIEW_SLIDE_MS)));
        fromLogical = this.anim.previewFromLogical + (this.anim.previewToLogical - this.anim.previewFromLogical) * t;
        if (this.anim.previewFromPrice !== null && this.anim.previewToPrice !== null) {
          fromPrice = this.anim.previewFromPrice + (this.anim.previewToPrice - this.anim.previewFromPrice) * t;
        }
      }
      this.anim.previewFromLogical = fromLogical;
      this.anim.previewToLogical = previewLogical;
      this.anim.previewFromPrice = fromPrice;
      this.anim.previewToPrice = previewAnchor.price;
      this.anim.previewT0 = now;
    }
    const ratios = computeLegRatios(anchors);
    const ratiosSig = [ratios.ab, ratios.bc, ratios.cd, ratios.ad]
      .map((value) => (value === null ? '' : value.toFixed(4)))
      .join('|');
    if (this.lastPendingSig !== null && ratiosSig !== this.lastPendingSig.ratios) {
      // Chase, don't jump: a new value keeps fading from wherever the tint currently is,
      // one direction toward the steady tint level. No oscillation, ever.
      const age = now - this.anim.ratioPulseT0;
      const from = this.anim.ratioFadeFrom;
      const settledT = age < RATIO_FADE_MS ? from + (RATIO_TINT - from) * easeOutCubic(Math.min(1, Math.max(0, age / RATIO_FADE_MS))) : RATIO_TINT;
      this.anim.ratioFadeFrom = settledT;
      this.anim.ratioPulseT0 = now;
    }
    this.lastPendingSig = { placedCount, previewLogical, previewPrice: previewAnchor?.price ?? null, ratios: ratiosSig };

    // Validity tint: once three points exist, a shape matching no textbook
    // pattern fades toward the invalid color (and back), chasing like the
    // ratio tint so rapid pointer moves never snap or flash.
    const valid = harmonicStillValid(anchors);
    if (valid !== this.valid) {
      const age = now - this.anim.validT0;
      const target = this.valid ? 0 : 1;
      const settled = age < VALIDITY_FADE_MS ? this.anim.validFadeFrom + (target - this.anim.validFadeFrom) * easeOutCubic(Math.min(1, Math.max(0, age / VALIDITY_FADE_MS))) : target;
      this.anim.validFadeFrom = settled;
      this.anim.validT0 = now;
      this.valid = valid;
    }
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
    if (this.rafId !== null || typeof requestAnimationFrame !== 'function' || !this.motionOK()) return;
    const tick = (): void => {
      this.rafId = null;
      if (!this.animActive()) return;
      this.invalidate();
      this.drive();
    };
    this.rafId = requestAnimationFrame(tick);
  }

  /** Honors prefers-reduced-motion: when it is set, every animation renders in its settled state. */
  private motionOK(): boolean {
    return typeof matchMedia === 'undefined' || !matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private animActive(): boolean {
    if (!this.motionOK()) return false;
    const now = typeof performance === 'undefined' ? 0 : performance.now();
    const previewAge = now - this.anim.previewT0;
    return (
      (this.anim.previewToLogical !== null && previewAge < PREVIEW_SLIDE_MS) ||
      now - this.anim.ratioPulseT0 < RATIO_FADE_MS ||
      now - this.anim.validT0 < VALIDITY_FADE_MS ||
      now - this.anim.lockT0 < LOCK_FLOURISH_MS ||
      now - this.celebrateT0 < CELEBRATE_MS ||
      now - this.highlightT0 < HIGHLIGHT_MS
    );
  }

  /**
   * Animation timestamps for the renderer. The validity fields are always
   * current even when animations are settled, so an invalid preview keeps its
   * tint after the fade finishes (drawDrawing reads `now` to tell settled
   * from mid-fade).
   */
  private harmonicAnim(): HarmonicAnim {
    const active = this.animActive();
    return {
      now: active && typeof performance !== 'undefined' ? performance.now() : Number.POSITIVE_INFINITY,
      previewFromLogical: this.anim.previewFromLogical ?? undefined,
      previewToLogical: this.anim.previewToLogical ?? undefined,
      previewFromPrice: this.anim.previewFromPrice ?? undefined,
      previewToPrice: this.anim.previewToPrice ?? undefined,
      previewT0: this.anim.previewT0,
      ratioPulseT0: this.anim.ratioPulseT0,
      ratioFadeFrom: this.anim.ratioFadeFrom,
      lockT0: this.anim.lockT0,
      lockKey: this.anim.lockKey,
      celebrateT0: this.celebrateId !== null ? this.celebrateT0 : undefined,
      validNow: this.valid,
      validT0: this.anim.validT0,
      validFadeFrom: this.anim.validFadeFrom,
    };
  }

  /** Swaps a committed drawing's anchors for the duration of a drag. The commit goes through the store. */
  setOverride(id: string, anchors: AnchorPair | FibChannelAnchors | HarmonicAnchors | ChartAnchor): void {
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
  setPending(kind: 'fib_channel', anchors: FibChannelAnchors): void;
  setPending(kind: DrawingKind | null, anchors?: AnchorPair | FibChannelAnchors | HarmonicAnchors | ChartAnchor): void {
    if (kind === null || anchors === undefined) {
      this.pending = null;
      this.lastPendingSig = null;
      // A fresh placement starts neutral, with no fade from the old one's tint.
      this.valid = true;
      this.anim.validFadeFrom = 0;
      this.anim.validT0 = Number.NEGATIVE_INFINITY;
    } else if (kind === 'harmonic_xabcd' && !Array.isArray(anchors) && !('time' in anchors)) {
      this.pending = { ...createHarmonicDrawing(anchors, PENDING_SCOPE), id: PENDING_ID };
    } else if ((kind === 'horizontal_line' || kind === 'vertical_line') && !Array.isArray(anchors) && 'time' in anchors) {
      this.pending = { ...createAxisLineDrawing(kind, anchors, PENDING_SCOPE), id: PENDING_ID };
    } else if (kind === 'fib_channel' && Array.isArray(anchors) && anchors.length === 3) {
      this.pending = { ...createFibChannelDrawing(anchors as FibChannelAnchors, PENDING_SCOPE), id: PENDING_ID };
    } else if (
      kind !== 'harmonic_xabcd' &&
      kind !== 'fib_channel' &&
      kind !== 'horizontal_line' &&
      kind !== 'vertical_line' &&
      Array.isArray(anchors)
    ) {
      this.pending = { ...createTwoAnchorDrawing(kind, anchors as AnchorPair, PENDING_SCOPE), id: PENDING_ID };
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
    this.drive();
  }

  /**
   * The selected candle drawn enlarged and recolored UNDER the real bar (bottom
   * z-order pane view): same OHLC (so the same height), wick and body growing
   * to full thickness in the theme's harmonic pop color. Painting beneath the
   * series keeps the actual candle and wicks visible so the user can tell
   * exactly which candle the point will land on.
   */
  drawHighlightLayer(target: RenderTarget): void {
    if (this.highlight === null || this.projector === null) return;
    const projector = this.projector;
    target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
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
      // Grow-in: thickness and opacity ease from the plain candle to the full highlight.
      const t =
        this.motionOK() && this.highlightT0 !== Number.NEGATIVE_INFINITY
          ? Math.min(1, Math.max(0, ((typeof performance === 'undefined' ? 0 : performance.now()) - this.highlightT0) / HIGHLIGHT_MS))
          : 1;
      const eased = 1 - (1 - t) ** 3;
      const alpha = 0.95 * eased;
      const bodyWidth = Math.max(frame.project.barWidth() * (1 + 0.5 * eased), 5 * frame.scale);
      const wickWidth = 1 + 1.5 * eased;
      frame.ctx.save();
      frame.ctx.globalAlpha = alpha;
      frame.ctx.fillStyle = this.colors.harmonic;
      frame.ctx.strokeStyle = this.colors.harmonic;
      frame.ctx.lineWidth = wickWidth * frame.scale;
      frame.ctx.beginPath();
      frame.ctx.moveTo(x, yHigh);
      frame.ctx.lineTo(x, yLow);
      frame.ctx.stroke();
      const top = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(Math.abs(yClose - yOpen), frame.scale);
      frame.ctx.fillRect(x - bodyWidth / 2, top, bodyWidth, bodyHeight);
      frame.ctx.restore();
    });
  }
  private drawAll(list: readonly Drawing[], frame: Frame): void {
    frame.ctx.save();
    for (const drawing of list) {
      frame.ctx.save();
      const isPending = drawing.id === PENDING_ID;
      frame.selected = drawing.id === this.selectedId || isPending;
      frame.hovered = drawing.id === this.hoveredId;
      frame.preview = isPending;
      frame.opacity = drawing.style?.opacity ?? 1;
      const wantsAnim = (isPending && isHarmonic(drawing)) || drawing.id === this.celebrateId;
      frame.anim = wantsAnim && isHarmonic(drawing) ? this.harmonicAnim() : undefined;
      drawDrawing(drawing, frame);
      frame.ctx.restore();
    }
    frame.ctx.restore();
  }

  /** Committed drawings with any drag override applied, plus the placement preview on top. */
  private snapshot(): readonly Drawing[] {
    if (this.overrides.size === 0 && this.pending === null) return this.drawings;
    const list = this.drawings.map((drawing) => {
      const override = this.overrides.get(drawing.id);
      if (override === undefined) return drawing;
      if (isAxisLine(drawing) && !Array.isArray(override) && 'time' in override) return { ...drawing, anchor: override };
      if (isTwoAnchor(drawing) && Array.isArray(override) && override.length === 2) return { ...drawing, anchors: override };
      if (isFibChannel(drawing) && Array.isArray(override) && override.length === 3) return { ...drawing, anchors: override as FibChannelAnchors };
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

/** Draws the harmonic candle highlight beneath the series bars, so the real candle and wicks stay visible. */
class HighlightPaneView implements IPrimitivePaneView, IPrimitivePaneRenderer {
  constructor(private readonly source: DrawingsPrimitive) {}

  zOrder(): PrimitivePaneViewZOrder {
    return 'bottom';
  }

  renderer(): IPrimitivePaneRenderer {
    return this;
  }

  draw(target: RenderTarget): void {
    this.source.drawHighlightLayer(target);
  }
}
