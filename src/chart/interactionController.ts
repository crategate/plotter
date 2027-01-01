import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import type { StoreApi } from 'zustand/vanilla';
import {
  HARMONIC_POINTS,
  isAxisLine,
  isAxisLineTool,
  isFibChannel,
  isFibChannelTool,
  isHarmonic,
  isHarmonicTool,
  isTwoAnchor,
  isTwoAnchorTool,
  harmonicWickSide,
  type AnchorPair,
  type AxisLineKind,
  type ChartAnchor,
  type FibChannelAnchors,
  type HarmonicAnchors,
  type HarmonicPoint,
  type HarmonicToolKind,
  type TwoAnchorKind,
} from '../types/drawing';
import { barIntervalSeconds, type Candle } from '../types/market';
import type { WorkspaceState } from '../store/workspaceStore';
import { shiftAnchors, shiftFibChannelAnchors, type ChartPosition } from './anchors';
import type { DrawingsPrimitive } from './primitives/DrawingsPrimitive';
import { snapAnglePoint, toPoint, type Point } from './render/geometry';

/** Custom event handled by ChartCanvas, which drives PaneSurfaceFx's placement breath. */
const PLACEMENT_PULSE = 'plotter:placement-pulse';

export interface PlacementPulseDetail {
  final: boolean;
}

/** With MOUSE_TAKEOVER_PX of mouse travel, the mouse takes the harmonic cursor back from the keyboard. */
const MOUSE_TAKEOVER_PX = 48;

type TwoAnchorDrag = {
  kind: 'two_anchor';
  drawingKind: TwoAnchorKind;
  drawingId: string;
  handle: 'start' | 'end' | 'body';
  originPosition: ChartPosition | null;
  /** Anchors as they were when the drag began. Never mutated. */
  original: AnchorPair;
  /** Working copy of the anchors. Committed to the store once, on pointer up. */
  anchors: AnchorPair;
};

type AxisLineDrag = {
  kind: 'axis_line';
  drawingKind: AxisLineKind;
  drawingId: string;
  handle: 'anchor' | 'body';
  original: ChartAnchor;
  anchor: ChartAnchor;
};

type HarmonicDrag = {
  kind: 'harmonic';
  drawingId: string;
  /** The grabbed vertex; harmonics have no whole-body drag — geometry clicks pass through to the chart. */
  handle: HarmonicPoint;
  original: HarmonicAnchors;
  anchors: HarmonicAnchors;
};

type FibChannelDrag = {
  kind: 'fib_channel';
  drawingId: string;
  handle: 'start' | 'top' | 'end' | 'body';
  originPosition: ChartPosition | null;
  original: FibChannelAnchors;
  anchors: FibChannelAnchors;
};

type DragState = TwoAnchorDrag | AxisLineDrag | HarmonicDrag | FibChannelDrag;

type Placement =
  | { kind: TwoAnchorKind; anchors: AnchorPair }
  | { kind: 'fib_channel'; points: ChartAnchor[] }
  | {
      kind: HarmonicToolKind;
      /** Points locked so far, in XABCD order. */
      placed: ChartAnchor[];
      /** Bar index the mouse or H/L keys currently select. */
      cursor: number | null;
    };

/** With magnet mode on, a click snaps to the nearest of the bar's open, high, low, close within this radius. */
const SNAP_RADIUS_PX = 8;

function cloneHarmonicAnchors(anchors: HarmonicAnchors): HarmonicAnchors {
  const copy: HarmonicAnchors = {};
  for (const point of HARMONIC_POINTS) {
    const anchor = anchors[point];
    if (anchor !== undefined) copy[point] = { ...anchor };
  }
  return copy;
}

/**
 * Imperative pointer handling for the chart. Placement, hover and drag state
 * live here, never in React or Zustand. Only finished interactions reach the
 * store: one add or update per completed gesture.
 */
export class ChartInteractionController {
  private bars: Candle[] = [];
  private drag: DragState | null = null;
  private placement: Placement | null = null;
  /** Candle the cursor selects while a harmonic tool is armed but no point is placed yet. */

  /**
   * Mouse position when the keyboard last drove the harmonic cursor. The mouse
   * only takes the cursor back after moving this far from it, so jitter never
   * yanks the selection away from a keyboard user.
   */
  private keyboardAnchor: Point | null = null;
  private chartLocked = false;
  private lastPoint: Point | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly chart: IChartApi,
    private readonly series: ISeriesApi<'Candlestick'>,
    private readonly primitive: DrawingsPrimitive,
    private readonly store: StoreApi<WorkspaceState>,
  ) {}

  attach(): void {
    const container = this.container;
    // Capture phase on pointerdown so drawing clicks win before lightweight-charts' internal mousedown handler.
    container.addEventListener('pointerdown', this.onPointerDown, true);
    container.addEventListener('pointermove', this.onPointerMove);
    container.addEventListener('pointerup', this.onPointerUp);
    container.addEventListener('pointercancel', this.onPointerUp);
    container.addEventListener('pointerleave', this.onPointerLeave);
    this.syncCursor();
  }

  dispose(): void {
    const container = this.container;
    container.removeEventListener('pointerdown', this.onPointerDown, true);
    container.removeEventListener('pointermove', this.onPointerMove);
    container.removeEventListener('pointerup', this.onPointerUp);
    container.removeEventListener('pointercancel', this.onPointerUp);
    container.removeEventListener('pointerleave', this.onPointerLeave);
    this.cancel();
  }

  setBars(bars: Candle[]): void {
    this.bars = bars;
    this.primitive.setSeriesMeta({
      barSeconds: barIntervalSeconds(bars),
      firstTime: bars[0]?.time ?? null,
      lastTime: bars.at(-1)?.time ?? null,
      count: bars.length,
      times: bars.map((bar) => Number(bar.time)),
    });
  }

  /** Esc, or any switch to the select tool: aborts an in-flight placement or drag, otherwise clears the selection. */
  cancel = (): void => {
    const placement = this.placement;
    const drag = this.drag;
    this.placement = null;
    this.drag = null;

    this.primitive.setCandleHighlight(null);
    if (placement !== null) this.primitive.setPending(null);
    if (drag !== null) this.primitive.clearOverride(drag.drawingId);
    if (placement !== null || drag !== null) this.unlockChart();
    else this.store.getState().selectDrawing(null);
  };

  /** Re-evaluates the cursor after the active tool changes without a pointer move (hotkeys, toolbar). */
  syncCursor = (): void => {
    if (this.toolArmed()) {
      this.primitive.setHovered(null);
    } else {
      // Leaving harmonic mode drops its candle highlight and preview.

      if (this.placement === null) this.primitive.setCandleHighlight(null);
    }
    if (this.lastPoint === null) {
      this.container.style.cursor = this.toolArmed() ? 'crosshair' : '';
      return;
    }
    this.updateCursor(this.lastPoint);
  };

  private toolArmed(): boolean {
    const tool = this.store.getState().activeTool;
    return isTwoAnchorTool(tool) || isAxisLineTool(tool) || isHarmonicTool(tool) || isFibChannelTool(tool);
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const at = this.localPoint(event);
    const state = this.store.getState();

    // Continuing an in-flight placement.
    const placement = this.placement;
    if (placement !== null) {
      event.preventDefault();
      event.stopPropagation();
      if ('placed' in placement) {
        // The click's candle wins over wherever the pointer last hovered.
        const index = this.candleIndexAt(at.x);
        if (index !== null) placement.cursor = index;
        this.commitHarmonicPoint(at);
      } else if (placement.kind === 'fib_channel') {
        const point = this.snap(at);
        if (point === null) return;
        placement.points.push(point);
        if (placement.points.length >= 3) {
          this.finishFibChannelPlacement(placement.points.slice(0, 3) as FibChannelAnchors);
        } else {
          this.refreshFibChannelPreview(placement, point);
        }
      } else {
        this.finishTwoAnchorPlacement(placement, at, event.shiftKey);
      }
      return;
    }

    // Viewport-spanning axis lines finish in one click.
    if (isAxisLineTool(state.activeTool)) {
      const anchor = this.snap(at);
      if (anchor === null) return;
      event.preventDefault();
      event.stopPropagation();
      const id = state.addAxisLineDrawing(state.activeTool, anchor);
      state.setActiveTool('select');
      state.selectDrawing(id);
      this.syncCursor();
      return;
    }

    // First click with a drawing tool armed.
    if (isTwoAnchorTool(state.activeTool)) {
      const first = this.snap(at);
      if (first === null) return;
      event.preventDefault();
      event.stopPropagation();
      this.placement = { kind: state.activeTool, anchors: [first, first] };
      this.lockChart();
      this.primitive.setPending(state.activeTool, this.placement.anchors);
      return;
    }

    // Fib channel: three free-form clicks — baseline start, far-right baseline point, then channel height.
    if (isFibChannelTool(state.activeTool)) {
      const first = this.snap(at);
      if (first === null) return;
      event.preventDefault();
      event.stopPropagation();
      this.placement = { kind: 'fib_channel', points: [first] };
      this.lockChart();
      this.primitive.setPending('fib_channel', [first, first, first]);
      return;
    }

    // Harmonic tools: the first click locks X at the hovered candle's wick, further clicks lock the next points.
    if (isHarmonicTool(state.activeTool)) {
      const index = this.candleIndexAt(at.x);
      if (index === null) return;
      event.preventDefault();
      event.stopPropagation();
      this.placement = { kind: state.activeTool, placed: [], cursor: index };
      this.lockChart();
      this.commitHarmonicPoint();
      return;
    }

    // Select tool: grab a drawing if one is under the cursor.
    const hit = this.primitive.hitTestAt(at.x, at.y);
    if (hit === null) {
      state.selectDrawing(null);
      return;
    }
    state.selectDrawing(hit.drawingId);
    const drawing = state.drawings.find((candidate) => candidate.id === hit.drawingId);
    if (drawing === undefined) return;

    if (isTwoAnchor(drawing) && (hit.handle === 'start' || hit.handle === 'end' || hit.handle === 'body')) {
      const [first, second] = drawing.anchors;
      this.drag = {
        kind: 'two_anchor',
        drawingKind: drawing.kind,
        drawingId: drawing.id,
        handle: hit.handle,
        originPosition: this.positionAt(at),
        original: [first, second],
        anchors: [{ ...first }, { ...second }],
      };
    } else if (isAxisLine(drawing) && (hit.handle === 'anchor' || hit.handle === 'body')) {
      this.drag = {
        kind: 'axis_line',
        drawingKind: drawing.kind,
        drawingId: drawing.id,
        handle: hit.handle,
        original: { ...drawing.anchor },
        anchor: { ...drawing.anchor },
      };
    } else if (
      isFibChannel(drawing) &&
      (hit.handle === 'start' || hit.handle === 'top' || hit.handle === 'end' || hit.handle === 'body')
    ) {
      const copy = drawing.anchors.map((anchor) => ({ ...anchor })) as FibChannelAnchors;
      this.drag = {
        kind: 'fib_channel',
        drawingId: drawing.id,
        handle: hit.handle,
        originPosition: this.positionAt(at),
        original: copy,
        anchors: copy.map((anchor) => ({ ...anchor })) as FibChannelAnchors,
      };
    } else if (isHarmonic(drawing) && (HARMONIC_POINTS as readonly string[]).includes(hit.handle)) {
      this.drag = {
        kind: 'harmonic',
        drawingId: drawing.id,
        handle: hit.handle as HarmonicPoint,
        original: cloneHarmonicAnchors(drawing.anchors),
        anchors: cloneHarmonicAnchors(drawing.anchors),
      };
    } else {
      return;
    }

    this.lockChart();
    this.container.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  };

  private onPointerMove = (event: PointerEvent): void => {
    const at = this.localPoint(event);
    this.lastPoint = at;

    const placement = this.placement;
    if (placement !== null) {
      if (placement.kind === 'harmonic_w' || placement.kind === 'harmonic_m') {
        this.updateHarmonicHover(placement, at);
      } else if (placement.kind === 'fib_channel') {
        const cursor = this.snap(at);
        if (cursor !== null) this.refreshFibChannelPreview(placement, cursor);
      } else if ('anchors' in placement) {
        const snapped = this.snapEndpoint(at, placement.kind, placement.anchors[0], event.shiftKey);
        if (snapped !== null) placement.anchors[1] = snapped;
        this.primitive.setPending(placement.kind, placement.anchors);
      }
      return;
    }

    if (isHarmonicTool(this.store.getState().activeTool)) {
      this.updateHarmonicHover(null, at);
      return;
    }

    const drag = this.drag;
    if (drag === null) {
      this.updateCursor(at);
      return;
    }

    if (drag.kind === 'two_anchor') {
      if (drag.handle === 'body') {
        const position = this.positionAt(at);
        if (drag.originPosition !== null && position !== null) {
          drag.anchors = shiftAnchors(drag.original, drag.originPosition, position);
        }
      } else {
        const otherIndex = drag.handle === 'start' ? 1 : 0;
        const snapped = this.snapEndpoint(at, drag.drawingKind, drag.anchors[otherIndex], event.shiftKey);
        if (snapped !== null) drag.anchors[drag.handle === 'start' ? 0 : 1] = snapped;
      }
      this.primitive.setOverride(drag.drawingId, drag.anchors);
      return;
    }

    if (drag.kind === 'axis_line') {
      // Both body and handle drags are axis locked; the hidden coordinate never changes.
      if (drag.drawingKind === 'horizontal_line') {
        const price = this.priceAt(at.y);
        if (price !== null) drag.anchor = { time: drag.original.time, price };
      } else {
        const time = this.timeAt(at.x);
        if (time !== null) drag.anchor = { time, price: drag.original.price };
      }
      this.primitive.setOverride(drag.drawingId, drag.anchor);
      return;
    }

    if (drag.kind === 'fib_channel') {
      if (drag.handle === 'body') {
        const position = this.positionAt(at);
        if (drag.originPosition !== null && position !== null) {
          drag.anchors = shiftFibChannelAnchors(drag.original, drag.originPosition, position);
        }
      } else {
        const index = drag.handle === 'start' ? 0 : drag.handle === 'end' ? 1 : 2;
        const point = this.snap(at);
        if (point !== null) drag.anchors[index] = point;
      }
      this.primitive.setOverride(drag.drawingId, drag.anchors);
      return;
    }

    // Vertex-only: the snapped point lands where the pointer is (magnet applies).
    const snapped = this.snap(at);
    if (snapped !== null) drag.anchors[drag.handle] = snapped;
    this.primitive.setOverride(drag.drawingId, drag.anchors);
  };

  private onPointerUp = (event: PointerEvent): void => {
    const drag = this.drag;
    if (drag === null) return;
    this.drag = null;
    if (this.container.hasPointerCapture(event.pointerId)) this.container.releasePointerCapture(event.pointerId);
    this.primitive.clearOverride(drag.drawingId);
    this.unlockChart();
    if (drag.kind === 'two_anchor') {
      this.store.getState().updateDrawingAnchors(drag.drawingId, drag.anchors);
    } else if (drag.kind === 'fib_channel') {
      this.store.getState().updateFibChannelAnchors(drag.drawingId, drag.anchors);
    } else if (drag.kind === 'axis_line') {
      this.store.getState().updateAxisLineAnchor(drag.drawingId, drag.anchor);
    } else {
      this.store.getState().updateHarmonicAnchors(drag.drawingId, drag.anchors);
    }
  };

  private onPointerLeave = (): void => {
    this.primitive.setHovered(null);
  };

  private finishTwoAnchorPlacement(placement: { kind: TwoAnchorKind; anchors: AnchorPair }, at: Point, shiftKey: boolean): void {
    // If the end point cannot be resolved, keep the first point rather than dropping the gesture.
    placement.anchors[1] = this.snapEndpoint(at, placement.kind, placement.anchors[0], shiftKey) ?? placement.anchors[0];
    this.placement = null;
    this.primitive.setPending(null);
    this.unlockChart();
    const store = this.store.getState();
    const id = store.addTwoAnchorDrawing(placement.kind, placement.anchors);
    this.emitPlacementPulse(true);
    // TradingView workflow: return to select and select the new drawing so it can be adjusted right away.
    store.setActiveTool('select');
    store.selectDrawing(id);
    this.syncCursor();
  }

  /** Live channel preview: stage 1 shows the baseline alone; stage 2 offsets all fib levels toward the cursor. */
  private refreshFibChannelPreview(placement: { points: ChartAnchor[] }, cursor: ChartAnchor): void {
    const [first, second] = placement.points;
    if (first === undefined) return;
    const anchors: FibChannelAnchors =
      placement.points.length >= 2 && second !== undefined
        ? [first, second, cursor]
        : [first, cursor, { time: first.time, price: first.price }];
    this.primitive.setPending('fib_channel', anchors);
  }

  private finishFibChannelPlacement(anchors: FibChannelAnchors): void {
    this.placement = null;
    this.primitive.setPending(null);
    this.unlockChart();
    const store = this.store.getState();
    const id = store.addFibChannelDrawing(anchors);
    this.emitPlacementPulse(true);
    store.setActiveTool('select');
    store.selectDrawing(id);
    this.syncCursor();
  }

  /** Harmonic candle motion from the keyboard (H/L, arrows, Space). False outside harmonic tools. */  harmonicStep = (delta: number): boolean => {
    const fresh = this.placement === null;
    const placement = this.harmonicPlacement(delta);
    if (placement === null || this.bars.length === 0) return false;
    if (!fresh) {
      const base = placement.cursor ?? 0;
      placement.cursor = Math.max(0, Math.min(this.bars.length - 1, base + delta));
    }
    this.keyboardAnchor = this.lastPoint;
    this.refreshHarmonicPreview(placement);
    return true;
  };

  /** Space: locks the point at the cursor's candle. False outside harmonic tools. */
  harmonicCommit = (): boolean => {
    const placement = this.harmonicPlacement(0);
    if (placement === null || placement.cursor === null) return false;
    this.keyboardAnchor = this.lastPoint;
    this.commitHarmonicPoint();
    return true;
  };

  /**
   * The active harmonic placement, starting one when a harmonic tool is armed.
   * This is what lets a harmonic be plotted entirely from the keyboard: press
   * M or W, move with H/L, lock points with Space — no click required. A fresh
   * keyboard placement enters from the edge of the visible chart in the
   * direction of travel: L from the leftmost visible candle, H from the most
   * recent.
   */
  private harmonicPlacement(delta: number): Extract<Placement, { kind: HarmonicToolKind }> | null {
    if (this.placement !== null) {
      return this.placement.kind === 'harmonic_w' || this.placement.kind === 'harmonic_m' ? this.placement : null;
    }
    const tool = this.store.getState().activeTool;
    if (!isHarmonicTool(tool) || this.bars.length === 0) return null;
    let cursor = delta >= 0 ? 0 : this.bars.length - 1;
    // A mouse that has traveled well past the takeover distance since the last
    // keyboard action wins the entry point; otherwise the keyboard edge rule applies.
    const mouseWins =
      this.keyboardAnchor !== null && this.lastPoint !== null && Math.hypot(this.lastPoint.x - this.keyboardAnchor.x, this.lastPoint.y - this.keyboardAnchor.y) >= MOUSE_TAKEOVER_PX;
    if (this.chart.timeScale().getVisibleLogicalRange) {
      const range = this.chart.timeScale().getVisibleLogicalRange();
      if (range !== null) {
        cursor =
          delta >= 0
            ? Math.max(0, Math.min(this.bars.length - 1, Math.round(range.from)))
            : Math.max(0, Math.min(this.bars.length - 1, Math.round(range.to)));
      }
    }
    if (mouseWins) cursor = this.candleIndexAt(this.lastPoint!.x) ?? cursor;
    const placement: Extract<Placement, { kind: HarmonicToolKind }> = { kind: tool, placed: [], cursor };
    this.placement = placement;
    this.keyboardAnchor = this.lastPoint;
    this.lockChart();
    this.refreshHarmonicPreview(placement);
    return placement;
  }

  /** Locks the point for the current cursor candle, finishing the drawing on the fifth point. */
  private commitHarmonicPoint(at?: Point): void {
    const placement = this.placement;
    if (placement === null || !('placed' in placement) || placement.cursor === null) return;
    const bar = this.bars[placement.cursor];
    if (bar === undefined) return;
    // X..C snap to their candle's wick; the final D point is freeform — wherever the pointer is.
    const placingD = placement.placed.length === HARMONIC_POINTS.length - 1;
    const point = at ?? this.lastPoint;
    const free = placingD && point !== null ? this.snap(point) : null;
    const anchor =
      free ??
      (() => {
        const side = harmonicWickSide(placement.kind, placement.placed.length);
        return { time: bar.time, price: side === 'high' ? bar.high : bar.low };
      })();
    placement.placed.push(anchor);
    // The first point gets no reward pulse; every locked leg breathes along its own line.
    const previous = placement.placed[placement.placed.length - 2];
    if (previous !== undefined) {
      this.emitPlacementPulse(placement.placed.length >= HARMONIC_POINTS.length);
    }
    if (placement.placed.length >= HARMONIC_POINTS.length) {
      const anchors: HarmonicAnchors = {};
      for (const [index, point] of HARMONIC_POINTS.entries()) anchors[point] = placement.placed[index];
      const finished = cloneHarmonicAnchors(anchors);
      this.placement = null;

      this.primitive.setPending(null);
      this.primitive.setCandleHighlight(null);
      this.unlockChart();
      const store = this.store.getState();
      const id = store.addHarmonicDrawing(finished);
      // Lock-in celebration: the whole shape pops once before settling into the committed drawing.
      this.primitive.celebrateDrawing(id);
      // TradingView workflow: return to select and select the new drawing so it can be adjusted right away.
      store.setActiveTool('select');
      store.selectDrawing(id);
      this.syncCursor();
      return;
    }
    this.refreshHarmonicPreview(placement);
  }

  /** Tells ChartCanvas to breathe the placement glow on the main pane; `final` marks a 5th-point lock. */
  private emitPlacementPulse(final: boolean): void {
    this.container.dispatchEvent(new CustomEvent(PLACEMENT_PULSE, { detail: { final } satisfies PlacementPulseDetail, bubbles: false }));
  }

  /** Tracks the candle under the pointer and refreshes the highlight and live preview. */
  private updateHarmonicHover(placement: Extract<Placement, { kind: HarmonicToolKind }> | null, at: Point): void {
    // A keyboard user keeps the cursor even with the mouse over the chart; the
    // mouse only takes over after moving meaningfully from its last keyboard anchor.
    if (placement !== null && this.keyboardAnchor !== null && Math.hypot(at.x - this.keyboardAnchor.x, at.y - this.keyboardAnchor.y) < MOUSE_TAKEOVER_PX) {
      return;
    }
    if (placement !== null) this.keyboardAnchor = null;
    const index = this.candleIndexAt(at.x);

    if (placement !== null) placement.cursor = index;
    this.setCandleHighlightAt(index);
    if (placement !== null) this.refreshHarmonicPreview(placement);
    this.container.style.cursor = 'crosshair';
  }

  /** Pushes the highlighted candle with its OHLC so the primitive can redraw it enlarged. */
  private setCandleHighlightAt(index: number | null): void {
    const bar = index === null ? undefined : this.bars[index];
    this.primitive.setCandleHighlight(index !== null && bar !== undefined ? { index, bar } : null);
  }

  /** Builds the pending XABCD anchors from the placed points plus a preview point at the cursor candle (or free pointer for D). */
  private refreshHarmonicPreview(placement: Extract<Placement, { kind: HarmonicToolKind }>): void {
    const anchors: HarmonicAnchors = {};
    for (const [index, point] of HARMONIC_POINTS.entries()) {
      const anchor = placement.placed[index];
      if (anchor !== undefined) {
        anchors[point] = anchor;
        continue;
      }
      if (index === HARMONIC_POINTS.length - 1) {
        // D is freeform: it tracks the pointer, not a candle wick.
        const free = this.lastPoint !== null ? this.snap(this.lastPoint) : null;
        if (free !== null) {
          anchors[point] = free;
          break;
        }
      }
      const bar = placement.cursor === null ? undefined : this.bars[placement.cursor];
      if (bar !== undefined) {
        const side = harmonicWickSide(placement.kind, index);
        anchors[point] = { time: bar.time, price: side === 'high' ? bar.high : bar.low };
      }
      break;
    }
    this.primitive.setPending('harmonic_xabcd', anchors);
    // No candle highlight while placing D: it does not land on a candle.
    this.setCandleHighlightAt(placement.placed.length === HARMONIC_POINTS.length - 1 ? null : placement.cursor);
  }

  /** Bar index under an x position, clamped to real bars so wick prices always resolve. */
  private candleIndexAt(x: number): number | null {
    if (this.bars.length === 0) return null;
    const logical = this.chart.timeScale().coordinateToLogical(x);
    if (logical === null) return null;
    return Math.max(0, Math.min(this.bars.length - 1, Math.round(logical)));
  }

  /** Resolves an endpoint, applying TradingView's Shift 0°/45°/90° angle lock on trendlines. */
  private snapEndpoint(at: Point, kind: TwoAnchorKind, opposite: ChartAnchor, shiftKey: boolean): ChartAnchor | null {
    if (kind !== 'trendline' || !shiftKey || this.primitive.project === null) return this.snap(at);
    const origin = toPoint(this.primitive.project.anchor(opposite));
    if (origin === null) return this.snap(at);
    const constrained = snapAnglePoint(origin, at);
    const resolved = this.snap(constrained);
    if (resolved === null) return null;
    if (Math.abs(constrained.y - origin.y) < 0.01) return { time: resolved.time, price: opposite.price };
    if (Math.abs(constrained.x - origin.x) < 0.01) return { time: opposite.time, price: resolved.price };
    return resolved;
  }

  /** Chart position (time and price) under a pixel position, or null when the chart cannot resolve it. */
  private positionAt(at: Point): ChartPosition | null {
    const time = this.timeAt(at.x);
    const price = this.priceAt(at.y);
    return time === null || price === null ? null : { time, price };
  }

  /** Resolves the anchor under the cursor, snapping to bar prices when magnet mode is on. Null when the chart cannot resolve it. */
  private snap(at: Point): ChartAnchor | null {
    const time = this.timeAt(at.x);
    const price = this.priceAt(at.y);
    if (time === null || price === null) return null;
    const anchor: ChartAnchor = { time, price };
    if (this.store.getState().magnetMode === 'off') return anchor;

    const bar = this.barAt(at.x);
    if (bar === undefined) return anchor;
    let bestPrice = price;
    let bestDistance = SNAP_RADIUS_PX;
    for (const candidate of [bar.open, bar.high, bar.low, bar.close]) {
      const y = this.series.priceToCoordinate(candidate);
      if (y === null) continue;
      const distance = Math.abs(y - at.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestPrice = candidate;
      }
    }
    return { time, price: bestPrice };
  }

  /** Bar time at an x position, rounded to the bar grid. Past either data edge the interval is extrapolated from the nearest edge bar, so session gaps never drift the anchor. */
  private timeAt(x: number): UTCTimestamp | null {
    const scale = this.chart.timeScale();
    const inData = scale.coordinateToTime(x);
    if (inData !== null) return typeof inData === 'number' ? (inData as UTCTimestamp) : null;

    const step = barIntervalSeconds(this.bars);
    if (step <= 0 || this.bars.length === 0) return null;
    const logical = scale.coordinateToLogical(x);
    if (logical === null) return null;
    if (logical < 0) return (Number(this.bars[0].time) + Math.round(logical) * step) as UTCTimestamp;
    const last = this.bars.at(-1);
    if (last === undefined) return null;
    const barsAhead = Math.round(logical - (this.bars.length - 1));
    return (Number(last.time) + barsAhead * step) as UTCTimestamp;
  }

  private barAt(x: number): Candle | undefined {
    const logical = this.chart.timeScale().coordinateToLogical(x);
    return logical === null ? undefined : this.bars[Math.round(logical)];
  }

  private priceAt(y: number): number | null {
    return this.series.coordinateToPrice(y);
  }

  private localPoint(event: PointerEvent): Point {
    const rect = this.container.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private updateCursor(at: Point): void {
    if (this.toolArmed()) {
      this.primitive.setHovered(null);
      this.container.style.cursor = 'crosshair';
      return;
    }
    const hit = this.primitive.hitTestAt(at.x, at.y);
    this.primitive.setHovered(hit?.drawingId ?? null);
    this.container.style.cursor = hit === null ? '' : hit.handle === 'body' ? 'move' : 'pointer';
  }

  /** Stops the chart from panning or zooming while the pointer is driving a placement or drag. */
  private lockChart(): void {
    if (this.chartLocked) return;
    this.chartLocked = true;
    this.chart.applyOptions({ handleScroll: false, handleScale: false });
  }

  private unlockChart(): void {
    if (!this.chartLocked) return;
    this.chartLocked = false;
    this.chart.applyOptions({ handleScroll: true, handleScale: true });
  }
}
