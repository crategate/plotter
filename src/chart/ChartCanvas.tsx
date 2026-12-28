import { CandlestickSeries, ColorType, createChart, type IChartApi, type ISeriesApi, type Logical } from 'lightweight-charts';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { datafeed } from '../data';
import { useWorkspaceStore } from '../store/workspaceStore';
import { paletteFor, type ChartPalette } from '../theme/palettes';
import { ChartInteractionController } from './interactionController';
import { IndicatorManager } from './indicators/IndicatorManager';
import { DrawingsPrimitive } from './primitives/DrawingsPrimitive';
import { VerticalZoomController } from './verticalZoom';
import type { ChartCommands } from '../hotkeys/useHotkeys';

interface Props {
  controllerRef: RefObject<ChartCommands | null>;
}

/** Maps a palette onto the chart library's options. Option names verified against the v5 typings. */
export function chartThemeOptions(palette: ChartPalette) {
  return {
    layout: {
      // Gradients are CSS on the chart container, so the canvas stays transparent over them.
      background: { type: ColorType.Solid, color: palette.backgroundGradient !== undefined ? 'rgba(0,0,0,0)' : palette.bg },
      textColor: palette.axisText,
      // Attribution lives in the watchlist footer (Apache-2.0 requires it somewhere).
      attributionLogo: false,
    },
    grid: { vertLines: { color: palette.grid }, horzLines: { color: palette.grid } },
    rightPriceScale: { borderColor: palette.axisBorder },
    timeScale: { borderColor: palette.axisBorder },
    crosshair: {
      vertLine: { color: palette.crosshair, labelBackgroundColor: palette.crosshairLabel },
      horzLine: { color: palette.crosshair, labelBackgroundColor: palette.crosshairLabel },
    },
  };
}

/** The chart container's background: the palette's gradient, or its flat color. */
export function chartBackdrop(palette: ChartPalette): string {
  return palette.backgroundGradient ?? palette.bg;
}

export function candleThemeOptions(palette: ChartPalette) {
  if (palette.hollow === true) {
    // Transparent bodies with colored borders and wicks — a genuinely different chart look.
    return {
      upColor: 'rgba(0,0,0,0)',
      downColor: 'rgba(0,0,0,0)',
      borderUpColor: palette.up,
      borderDownColor: palette.down,
      wickUpColor: palette.up,
      wickDownColor: palette.down,
      borderVisible: true,
    };
  }
  return { upColor: palette.up, downColor: palette.down, wickUpColor: palette.up, wickDownColor: palette.down, borderVisible: false };
}

/**
 * Owns the chart instance for the current symbol + timeframe. React only
 * creates and tears it down. Everything per-frame stays imperative.
 */
export function ChartCanvas({ controllerRef }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const symbol = useWorkspaceStore((state) => state.symbol);
  const timeframe = useWorkspaceStore((state) => state.timeframe);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;

    const palette = paletteFor(useWorkspaceStore.getState().themeId);
    container.style.background = chartBackdrop(palette);
    const applyTheme = (next: ChartPalette) => {
      container.style.background = chartBackdrop(next);
      chart.applyOptions(chartThemeOptions(next));
      series.applyOptions(candleThemeOptions(next));
      primitive.setTheme(next);
      indicators.setTheme(next);
      indicators.update(useWorkspaceStore.getState().indicators, bars, benchmarks);
    };

    const chart: IChartApi = createChart(container, {
      autoSize: true,
      ...chartThemeOptions(palette),
      timeScale: { ...chartThemeOptions(palette).timeScale, timeVisible: true, secondsVisible: false, rightOffset: 8 },
    });
    const series: ISeriesApi<'Candlestick'> = chart.addSeries(CandlestickSeries, candleThemeOptions(palette));

    const primitive = new DrawingsPrimitive();
    const indicators = new IndicatorManager(chart);
    series.attachPrimitive(primitive);
    const verticalZoom = new VerticalZoomController(container, chart);
    verticalZoom.attach();
    const interactionElement = chart.panes()[0]?.getHTMLElement() ?? container;
    const controller = new ChartInteractionController(interactionElement, chart, series, primitive, useWorkspaceStore);
    controller.attach();
    controllerRef.current = controller;

    let disposed = false;
    let bars: Awaited<ReturnType<typeof datafeed.getBars>> = [];
    const benchmarks: Record<string, Awaited<ReturnType<typeof datafeed.getBars>>> = {};
    const pendingBenchmarks = new Set<string>();
    let benchmarkTimer: ReturnType<typeof setTimeout> | null = null;
    const benchmarkIsCurrent = (benchmark: string) => useWorkspaceStore.getState().indicators.some((config) =>
      config.kind === 'relative_strength' && config.enabled && config.benchmark === benchmark,
    );
    const loadBenchmarks = () => {
      benchmarkTimer = null;
      for (const config of useWorkspaceStore.getState().indicators) {
        if (config.kind !== 'relative_strength' || !config.enabled || config.benchmark.length === 0 || benchmarks[config.benchmark] !== undefined || pendingBenchmarks.has(config.benchmark)) continue;
        const benchmark = config.benchmark;
        pendingBenchmarks.add(benchmark);
        void datafeed.getBars(benchmark, timeframe).then((benchmarkBars) => {
          benchmarks[benchmark] = benchmarkBars;
          if (!disposed) {
            indicators.update(useWorkspaceStore.getState().indicators, bars, benchmarks);
            if (benchmarkIsCurrent(benchmark)) setError(null);
          }
        }).catch((reason: unknown) => {
          if (!disposed && benchmarkIsCurrent(benchmark)) setError(`Could not load ${benchmark} benchmark: ${reason instanceof Error ? reason.message : 'request failed'}`);
        }).finally(() => pendingBenchmarks.delete(benchmark));
      }
    };
    const syncIndicators = () => {
      indicators.update(useWorkspaceStore.getState().indicators, bars, benchmarks);
      if (benchmarkTimer !== null) clearTimeout(benchmarkTimer);
      benchmarkTimer = setTimeout(loadBenchmarks, 250);
    };

    // Chart -> canvas sync is a transient store subscription, not a React re-render.
    const syncDrawings = () => primitive.setDrawings(useWorkspaceStore.getState().drawings.filter((d) => d.symbol === symbol));
    const syncSelection = () => primitive.setSelected(useWorkspaceStore.getState().selectedDrawingId);
    syncDrawings();
    syncSelection();
    applyTheme(palette);
    const unsubscribe = useWorkspaceStore.subscribe((state, prev) => {
      if (state.drawings !== prev.drawings) syncDrawings();
      if (state.selectedDrawingId !== prev.selectedDrawingId) syncSelection();
      if (state.indicators !== prev.indicators) syncIndicators();
      if (state.themeId !== prev.themeId) applyTheme(paletteFor(state.themeId));
      if (state.activeTool !== prev.activeTool) {
        if (state.activeTool === 'select') controller.cancel();
        controller.syncCursor();
      }
    });

    setLoading(true);
    setError(null);
    void datafeed.getBars(symbol, timeframe).then((loadedBars) => {
      if (disposed) return;
      bars = loadedBars;
      const lastClose = bars.at(-1)?.close ?? 100;
      const subDollar = Math.abs(lastClose) < 2;
      series.applyOptions({
        priceFormat: subDollar ? { type: 'price', precision: 4, minMove: 0.0001 } : { type: 'price', precision: 2, minMove: 0.01 },
      });
      series.setData(bars);
      controller.setBars(bars);
      syncIndicators();
      setLoading(false);
      // Open on the most recent 150 bars, leaving 12 bars of whitespace to the right for projections.
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, bars.length - 150) as Logical,
        to: (bars.length + 12) as Logical,
      });
    }).catch((reason: unknown) => {
      if (disposed) return;
      setLoading(false);
      setError(reason instanceof Error ? reason.message : 'Could not load market data.');
    });

    return () => {
      disposed = true;
      if (benchmarkTimer !== null) clearTimeout(benchmarkTimer);
      unsubscribe();
      controller.dispose();
      verticalZoom.dispose();
      indicators.dispose();
      controllerRef.current = null;
      series.detachPrimitive(primitive);
      chart.remove();
    };
  }, [symbol, timeframe, controllerRef]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" style={{ touchAction: 'none' }} />
      {loading && <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-[var(--pl-muted)]">Loading {symbol} {timeframe}…</div>}
      {error !== null && (
        <div role="alert" className="absolute left-3 right-3 top-3 rounded border border-[var(--pl-down)] bg-[var(--pl-bg)]/95 px-3 py-2 text-xs text-[var(--pl-down)]">
          {error}
        </div>
      )}
    </div>
  );
}
