import { CandlestickSeries, ColorType, createChart, type IChartApi, type ISeriesApi, type Logical } from 'lightweight-charts';
import { useEffect, useRef, type RefObject } from 'react';
import { datafeed } from '../data';
import { useWorkspaceStore } from '../store/workspaceStore';
import { ChartInteractionController } from './interactionController';
import { DrawingsPrimitive } from './primitives/DrawingsPrimitive';
import type { ChartCommands } from '../hotkeys/useHotkeys';

const CANDLE_COLORS = {
  up: '#26a69a',
  down: '#ef5350',
  wickUp: '#26a69a',
  wickDown: '#ef5350',
};

interface Props {
  controllerRef: RefObject<ChartCommands | null>;
}

/**
 * Owns the chart instance for the current symbol + timeframe. React only
 * creates and tears it down. Everything per-frame stays imperative.
 */
export function ChartCanvas({ controllerRef }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const symbol = useWorkspaceStore((state) => state.symbol);
  const timeframe = useWorkspaceStore((state) => state.timeframe);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;

    const chart: IChartApi = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#a1a1aa',
      },
      grid: {
        vertLines: { color: '#18181b' },
        horzLines: { color: '#18181b' },
      },
      rightPriceScale: { borderColor: '#27272a' },
      timeScale: { borderColor: '#27272a', timeVisible: true, secondsVisible: false, rightOffset: 8 },
      crosshair: {
        vertLine: { color: '#52525b', labelBackgroundColor: '#3f3f46' },
        horzLine: { color: '#52525b', labelBackgroundColor: '#3f3f46' },
      },
    });
    const series: ISeriesApi<'Candlestick'> = chart.addSeries(CandlestickSeries, {
      ...CANDLE_COLORS,
      borderVisible: false,
    });

    const primitive = new DrawingsPrimitive();
    series.attachPrimitive(primitive);
    const controller = new ChartInteractionController(container, chart, series, primitive, useWorkspaceStore);
    controller.attach();
    controllerRef.current = controller;

    // Chart -> canvas sync is a transient store subscription, not a React re-render.
    const syncDrawings = () => primitive.setDrawings(useWorkspaceStore.getState().drawings.filter((d) => d.symbol === symbol));
    const syncSelection = () => primitive.setSelected(useWorkspaceStore.getState().selectedDrawingId);
    syncDrawings();
    syncSelection();
    const unsubscribe = useWorkspaceStore.subscribe((state, prev) => {
      if (state.drawings !== prev.drawings) syncDrawings();
      if (state.selectedDrawingId !== prev.selectedDrawingId) syncSelection();
      if (state.activeTool !== prev.activeTool) {
        if (state.activeTool === 'select') controller.cancel();
        controller.syncCursor();
      }
    });

    let disposed = false;
    void datafeed.getBars(symbol, timeframe).then((bars) => {
      if (disposed) return;
      const lastClose = bars.at(-1)?.close ?? 100;
      const subDollar = Math.abs(lastClose) < 2;
      series.applyOptions({
        priceFormat: subDollar ? { type: 'price', precision: 4, minMove: 0.0001 } : { type: 'price', precision: 2, minMove: 0.01 },
      });
      series.setData(bars);
      controller.setBars(bars);
      // Open on the most recent 150 bars, leaving 12 bars of whitespace to the right for projections.
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, bars.length - 150) as Logical,
        to: (bars.length + 12) as Logical,
      });
    });

    return () => {
      disposed = true;
      unsubscribe();
      controller.dispose();
      controllerRef.current = null;
      series.detachPrimitive(primitive);
      chart.remove();
    };
  }, [symbol, timeframe, controllerRef]);

  return <div ref={containerRef} className="h-full w-full" style={{ touchAction: 'none' }} />;
}
