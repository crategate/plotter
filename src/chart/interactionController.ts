import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import type { StoreApi } from 'zustand/vanilla';
import { isTwoAnchor, isTwoAnchorTool, type AnchorPair, type ChartAnchor, type TwoAnchorKind } from '../types/drawing';
import { barIntervalSeconds, type Candle } from '../types/market';
import type { WorkspaceState } from '../store/workspaceStore';
import { shiftAnchors, type ChartPosition } from './anchors';
import type { DrawingsPrimitive } from './primitives/DrawingsPrimitive';
import type { Point } from './render/geometry';

type DragHandle = 'start' | 'end' | 'body';

interface DragState {
  drawingId: string;
  handle: DragHandle;
  /** Pointer position, in pixels, where the drag began. */
  origin: Point;
  /** Chart position (time and price) under the pointer when the drag began. */
  originPosition: ChartPosition | null;
  /** Anchors as they were when the drag began. Never mutated. */
  original: AnchorPair;
  /** Working copy of the anchors. Committed to the store once, on pointer up. */
  anchors: AnchorPair;
}

interface Placement {
  kind: TwoAnchorKind;
  anchors: AnchorPair;
}

/** With magnet mode on, a click snaps to the nearest of the bar's open, high, low, close within this radius. */
const SNAP_RADIUS_PX = 8;

/**
 * Imperative pointer handling for the chart. Placement and drag state live
 * here, never in React or Zustand. Only finished interactions reach the store:
 * one add or update per completed gesture.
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
    container.addEventListener('pointerdown', this.onPointerDown);
    container.addEventListener('pointermove', this.onPointerMove);
    container.addEventListener('pointerup', this.onPointerUp);
    container.addEventListener('pointercancel', this.onPointerUp);
    this.syncCursor();
  }

  dispose(): void {
    const container = this.container;
    container.removeEventListener('pointerdown', this.onPointerDown);
    container.removeEventListener('pointermove', this.onPointerMove);
    container.removeEventListener('pointerup', this.onPointerUp);
    container.removeEventListener('pointercancel', this.onPointerUp);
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
    if (this.lastPoint === null) {
      this.container.style.cursor = this.toolArmed() ? 'crosshair' : '';
      return;
    }
    this.updateCursor(this.lastPoint);
  };

  private toolArmed(): boolean {
    return isTwoAnchorTool(this.store.getState().activeTool);
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const at = this.localPoint(event);
    const state = this.store.getState();

    // Second click of a placement.
    if (this.placement !== null) {
      this.finishPlacement(this.placement, at);
      return;
    }

    // First click with a drawing tool armed. Nothing can be anchored until the chart can resolve a time and price.
    if (isTwoAnchorTool(state.activeTool)) {
      const first = this.snap(at);
      if (first === null) return;
      this.placement = { kind: state.activeTool, anchors: [first, first] };
      this.lockChart();
      this.primitive.setPending(state.activeTool, this.placement.anchors);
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
    if (drawing === undefined || !isTwoAnchor(drawing)) return;
    const [first, second] = drawing.anchors;
    this.drag = {
      drawingId: drawing.id,
      handle: hit.handle as DragHandle,
      origin: at,
      originPosition: this.positionAt(at),
      original: [first, second],
      anchors: [{ ...first }, { ...second }],
    };
    this.lockChart();
    this.container.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  private onPointerMove = (event: PointerEvent): void => {
    const at = this.localPoint(event);
    this.lastPoint = at;

    const placement = this.placement;
    if (placement !== null) {
      const snapped = this.snap(at);
      if (snapped !== null) placement.anchors[1] = snapped;
      this.primitive.setPending(placement.kind, placement.anchors);
      return;
    }

    const drag = this.drag;
    if (drag === null) {
      this.updateCursor(at);
      return;
    }
    if (drag.handle === 'body') {
      const position = this.positionAt(at);
      if (drag.originPosition !== null && position !== null) {
        drag.anchors = shiftAnchors(drag.original, drag.originPosition, position);
      }
    } else {
      const snapped = this.snap(at);
      if (snapped !== null) drag.anchors[drag.handle === 'start' ? 0 : 1] = snapped;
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
    this.store.getState().updateDrawingAnchors(drag.drawingId, drag.anchors);
  };

  private finishPlacement(placement: Placement, at: Point): void {
    // If the end point cannot be resolved, keep the first point rather than dropping the gesture.
    placement.anchors[1] = this.snap(at) ?? placement.anchors[0];
    this.placement = null;
    this.primitive.setPending(null);
    this.unlockChart();
    this.store.getState().addTwoAnchorDrawing(placement.kind, placement.anchors);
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
    let cursor = this.toolArmed() ? 'crosshair' : '';
    if (cursor === '') {
      const hit = this.primitive.hitTestAt(at.x, at.y);
      if (hit !== null) cursor = hit.handle === 'body' ? 'move' : 'pointer';
    }
    this.container.style.cursor = cursor;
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
