import type { SeriesAttachedParameter, Time, UTCTimestamp } from 'lightweight-charts';
import type { DrawingsPrimitive, RenderTarget } from '../chart/primitives/DrawingsPrimitive';
import type { Candle } from '../types/market';

/**
 * Test-only stand-ins for the chart, its time scale and its canvas. They let
 * the controller and primitive run in Node. Nothing here is bundled.
 */

export const BAR_COUNT = 100;

/** Bar i is at x = i * 10 and has time i * 60s. Its open, high, low and close sit at y = 110, 100, 120, 105. */
export const fakeBars: Candle[] = Array.from({ length: BAR_COUNT }, (_, i) => ({
  time: (i * 60) as UTCTimestamp,
  open: 490,
  high: 500,
  low: 480,
  close: 495,
}));

/** Price p sits at y = 600 - p. Past the last bar there is no bar time, so callers must extrapolate. */
export function fakeScale() {
  return {
    coordinateToTime: (x: number): UTCTimestamp | null => {
      const index = Math.round(x / 10);
      return index < BAR_COUNT ? (index * 60) as UTCTimestamp : null;
    },
    coordinateToLogical: (x: number) => Math.round(x / 10),
    timeToIndex: (time: number) => Number(time) / 60,
    logicalToCoordinate: (logical: number) => logical * 10,
    getVisibleLogicalRange: () => ({ from: 10, to: 20 }),
    options: () => ({ barSpacing: 10 }),
  };
}

export function fakeSeries() {
  return {
    priceToCoordinate: (price: number) => 600 - price,
    coordinateToPrice: (y: number) => 600 - y,
  };
}

/** A canvas context that accepts any drawing call and reports a fixed text width. */
const fakeContext = (): CanvasRenderingContext2D =>
  new Proxy({} as CanvasRenderingContext2D, {
    get: (_target, property) => (property === 'measureText' ? () => ({ width: 20 }) : () => undefined),
    set: () => true,
  });

type BitmapScope = Parameters<RenderTarget['useBitmapCoordinateSpace']>[0] extends (scope: infer S) => unknown ? S : never;
type MediaScope = Parameters<RenderTarget['useMediaCoordinateSpace']>[0] extends (scope: infer S) => unknown ? S : never;
type BitmapHandler = (scope: BitmapScope) => unknown;
type MediaHandler = (scope: MediaScope) => unknown;

/** A rendering target of the given CSS size at a device pixel ratio of 2. The scopes carry library brand types, hence the casts. */
export function fakeRenderTarget(width: number, height: number): RenderTarget {
  const mediaSize = { width, height };
  const target = {
    useBitmapCoordinateSpace: (handler: BitmapHandler) =>
      handler({
        context: fakeContext(),
        mediaSize,
        bitmapSize: { width: width * 2, height: height * 2 },
        horizontalPixelRatio: 2,
        verticalPixelRatio: 2,
      } as BitmapScope),
    useMediaCoordinateSpace: (handler: MediaHandler) => handler({ context: fakeContext(), mediaSize } as MediaScope),
  };
  return target as unknown as RenderTarget;
}

/** Attaches the primitive to the fakes and draws once so the primitive knows its viewport. `applied` records every chart option change. */
export function attachToFakeChart(primitive: DrawingsPrimitive): { chart: object; series: object; applied: unknown[] } {
  const applied: unknown[] = [];
  const chart = {
    applyOptions: (options: unknown) => {
      applied.push(options);
    },
    timeScale: () => fakeScale(),
  };
  const series = fakeSeries();
  primitive.attached({ chart, series, requestUpdate: () => undefined } as unknown as SeriesAttachedParameter<Time>);
  primitive.setSeriesMeta({ barSeconds: 60, firstTime: fakeBars[0]?.time ?? null, lastTime: fakeBars.at(-1)?.time ?? null, count: fakeBars.length, times: fakeBars.map((bar) => Number(bar.time)) });
  primitive.draw(fakeRenderTarget(1000, 600));
  return { chart, series, applied };
}
