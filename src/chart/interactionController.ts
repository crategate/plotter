import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import type { StoreApi } from 'zustand/vanilla';
import {
  HARMONIC_POINTS,
  isAxisLine,
  isAxisLineTool,
  isHarmonic,
  isTwoAnchor,
  isTwoAnchorTool,
  type AnchorPair,
  type AxisLineKind,
  type ChartAnchor,
  type HarmonicAnchors,
  type HarmonicPoint,
  type TwoAnchorKind,
} from '../types/drawing';
import { barIntervalSeconds, type Candle } from '../types/market';
import type { WorkspaceState } from '../store/workspaceStore';
import { shiftAnchors, shiftHarmonicAnchors, type ChartPosition } from './anchors';
import type { DrawingsPrimitive } from './primitives/DrawingsPrimitive';
import { snapAnglePoint, toPoint, type Point } from './render/geometry';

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
  handle: HarmonicPoint | 'body';
  originPosition: ChartPosition | null;
  original: HarmonicAnchors;
  anchors: HarmonicAnchors;
};

type DragState = TwoAnchorDrag | AxisLineDrag | HarmonicDrag;

type Placement =
  | { kind: TwoAnchorKind; anchors: AnchorPair }
  | { kind: 'harmonic_xabcd'; anchors: HarmonicAnchors; placedCount: number };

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
    this.primitive.setSeriesMeta({ barSeconds: barIntervalSeconds(bars), lastTime: bars.at(-1)?.time ?? null, count: bars.length });
  }

  /** Esc, or any switch to the select tool: aborts an in-flight placement or drag, otherwise clears the selection. */
  cancel = (): void => {
    const placement = this.placement;
    const drag = this.drag;
    this.placement = null;
    this.drag = null;
    if (placement !== null) this.primitive.setPending(null);
    if (drag !== null) this.primitive.clearOverride(drag.drawingId);
    if (placement !== null || drag !== null) this.unlockChart();
    else this.store.getState().selectDrawing(null);
  };

  /** Re-evaluates the cursor after the active tool changes without a pointer move (hotkeys, toolbar). */
  syncCursor = (): void => {
    if (this.toolArmed()) this.primitive.setHovered(null);
    if (this.lastPoint === null) {
      this.container.style.cursor = this.toolArmed() ? 'crosshair' : '';
      return;
    }
    this.updateCursor(this.lastPoint);
  };

  private toolArmed(): boolean {
    const tool = this.store.getState().activeTool;
    return isTwoAnchorTool(tool) || isAxisLineTool(tool) || tool === 'harmonic_xabcd';
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const at = this.localPoint(event);
    const state = this.store.getState();

    // Continuing an in-flight placement.
    if (this.placement !== null) {
      event.preventDefault();
      event.stopPropagation();
      if (this.placement.kind === 'harmonic_xabcd') {
        this.advanceHarmonicPlacement(this.placement, at);
      } else {
        this.finishTwoAnchorPlacement(this.placement, at, event.shiftKey);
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

    if (state.activeTool === 'harmonic_xabcd') {
      const first = this.snap(at);
      if (first === null) return;
      event.preventDefault();
      event.stopPropagation();
      const anchors: HarmonicAnchors = { X: first, A: first };
      this.placement = { kind: 'harmonic_xabcd', anchors, placedCount: 1 };
      this.lockChart();
      this.primitive.setPending('harmonic_xabcd', anchors);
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
    } else if (isHarmonic(drawing) && (hit.handle === 'body' || (HARMONIC_POINTS as readonly string[]).includes(hit.handle))) {
      this.drag = {
        kind: 'harmonic',
        drawingId: drawing.id,
        handle: hit.handle as HarmonicPoint | 'body',
        originPosition: this.positionAt(at),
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
      if (placement.kind === 'harmonic_xabcd') {
        const nextPoint = HARMONIC_POINTS[placement.placedCount];
        const snapped = this.snap(at);
        if (nextPoint !== undefined && snapped !== null) {
          placement.anchors[nextPoint] = snapped;
          this.primitive.setPending('harmonic_xabcd', placement.anchors);
        }
      } else {
        const snapped = this.snapEndpoint(at, placement.kind, placement.anchors[0], event.shiftKey);
        if (snapped !== null) placement.anchors[1] = snapped;
        this.primitive.setPending(placement.kind, placement.anchors);
      }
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

    if (drag.handle === 'body') {
      const position = this.positionAt(at);
      if (drag.originPosition !== null && position !== null) {
        drag.anchors = shiftHarmonicAnchors(drag.original, drag.originPosition, position);
      }
    } else {
      const snapped = this.snap(at);
      if (snapped !== null) drag.anchors[drag.handle] = snapped;
    }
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
    // TradingView workflow: return to select and select the new drawing so it can be adjusted right away.
    store.setActiveTool('select');
    store.selectDrawing(id);
    this.syncCursor();
  }

  private advanceHarmonicPlacement(
    placement: { kind: 'harmonic_xabcd'; anchors: HarmonicAnchors; placedCount: number },
    at: Point,
  ): void {
    const currentPoint = HARMONIC_POINTS[placement.placedCount];
    if (currentPoint === undefined) return;
    const prevPoint = HARMONIC_POINTS[placement.placedCount - 1];
    const resolved = this.snap(at) ?? placement.anchors[currentPoint] ?? placement.anchors[prevPoint];
    if (resolved !== undefined) placement.anchors[currentPoint] = resolved;
    placement.placedCount += 1;

    if (placement.placedCount >= HARMONIC_POINTS.length) {
      const finished = cloneHarmonicAnchors(placement.anchors);
      this.placement = null;
      this.primitive.setPending(null);
      this.unlockChart();
      const store = this.store.getState();
      const id = store.addHarmonicDrawing(finished);
      store.setActiveTool('select');
      store.selectDrawing(id);
      this.syncCursor();
      return;
    }

    const nextPoint = HARMONIC_POINTS[placement.placedCount];
    if (nextPoint !== undefined && resolved !== undefined) {
      placement.anchors[nextPoint] = resolved;
    }
    this.primitive.setPending('harmonic_xabcd', placement.anchors);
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

  /** Bar time at an x position, rounded to the bar grid. Past the last bar the interval is extrapolated. */
  private timeAt(x: number): UTCTimestamp | null {
    const scale = this.chart.timeScale();
    const inData = scale.coordinateToTime(x);
    if (inData !== null) return typeof inData === 'number' ? (inData as UTCTimestamp) : null;

    const last = this.bars.at(-1);
    const step = barIntervalSeconds(this.bars);
    if (last === undefined || step <= 0) return null;
    const logical = scale.coordinateToLogical(x);
    if (logical === null) return null;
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
