import { CandlestickSeries, ColorType, createChart, type IChartApi, type ISeriesApi } from 'lightweight-charts';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { datafeed } from '../data';
import { useWorkspaceStore } from '../store/workspaceStore';
import { paneSeparatorFor, paneSeparatorHoverFor, paletteFor, type ChartPalette } from '../theme/palettes';
import { TIMEFRAME_SECONDS, type Candle, type Timeframe } from '../types/market';
import { ChartInteractionController } from './interactionController';
import { IndicatorManager } from './indicators/IndicatorManager';
import { DrawingsPrimitive } from './primitives/DrawingsPrimitive';
import { VerticalZoomController } from './verticalZoom';
import { easeInOutCubic, glideRange, planTimeframeFlip, restingRange, type GlidePhase, type LogicalRange } from './viewportGlide';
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
      // Pane separators: theme-aware chrome between panes, not a stark line.
      panes: { enableResize: true, separatorColor: paneSeparatorFor(palette), separatorHoverColor: paneSeparatorHoverFor(palette) },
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

/** Duration of each flip phase (first + inverse play). */
const PHASE_MS = 175;
/** Fallback frame step for environments without requestAnimationFrame. */
const TICK_MS = 16;

/**
 * Owns the chart instance. React only creates and tears it down; the instance
 * survives symbol and timeframe changes so a timeframe switch can glide the
 * viewport instead of rebuilding the whole chart. Everything per-frame stays
 * imperative.
 */
export function ChartCanvas({ controllerRef }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const symbol = useWorkspaceStore((state) => state.symbol);
  const timeframe = useWorkspaceStore((state) => state.timeframe);

  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const indicatorsRef = useRef<IndicatorManager | null>(null);
  const interactionRef = useRef<ChartInteractionController | null>(null);
  const syncIndicatorsRef = useRef<() => void>(() => {});
  const barsRef = useRef<Candle[]>([]);
  const loadedRef = useRef<{ symbol: string; timeframe: Timeframe } | null>(null);
  const benchmarksRef = useRef<Record<string, Candle[]>>({});
  const pendingBenchmarksRef = useRef(new Set<string>());
  const benchmarkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const glideCancelRef = useRef<(() => void) | null>(null);

  // Chart instance, primitive, controller: created once per mount.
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
      indicators.update(useWorkspaceStore.getState().indicators, barsRef.current);
    };

    const chart: IChartApi = createChart(container, {
      autoSize: true,
      ...chartThemeOptions(palette),
      timeScale: { ...chartThemeOptions(palette).timeScale, timeVisible: true, secondsVisible: false, rightOffset: 8 },
    });
    const series: ISeriesApi<'Candlestick'> = chart.addSeries(CandlestickSeries, candleThemeOptions(palette));
    chartRef.current = chart;
    seriesRef.current = series;

    const primitive = new DrawingsPrimitive();
    const indicators = new IndicatorManager(chart);
    indicatorsRef.current = indicators;
    series.attachPrimitive(primitive);
    const verticalZoom = new VerticalZoomController(container, chart);
    verticalZoom.attach();
    const interactionElement = chart.panes()[0]?.getHTMLElement() ?? container;
    const controller = new ChartInteractionController(interactionElement, chart, series, primitive, useWorkspaceStore);
    controller.attach();
    controller.setBars(barsRef.current);
    interactionRef.current = controller;
    controllerRef.current = controller;

    let disposed = false;
    const benchmarkIsCurrent = (benchmark: string) => useWorkspaceStore.getState().indicators.some((config) =>
      config.kind === 'relative_strength' && config.enabled && config.benchmark === benchmark,
    );
    const loadBenchmarks = () => {
      benchmarkTimerRef.current = null;
      const current = loadedRef.current;
      if (current === null) return;
      for (const config of useWorkspaceStore.getState().indicators) {
        if (config.kind !== 'relative_strength' || !config.enabled || config.benchmark.length === 0 || benchmarksRef.current[config.benchmark] !== undefined || pendingBenchmarksRef.current.has(config.benchmark)) continue;
        const benchmark = config.benchmark;
        pendingBenchmarksRef.current.add(benchmark);
        void datafeed.getBars(benchmark, current.timeframe).then((benchmarkBars) => {
          benchmarksRef.current[benchmark] = benchmarkBars;
          if (!disposed) {
            indicators.update(useWorkspaceStore.getState().indicators, barsRef.current);
            if (benchmarkIsCurrent(benchmark)) setError(null);
          }
        }).catch((reason: unknown) => {
          if (!disposed && benchmarkIsCurrent(benchmark)) setError(`Could not load ${benchmark} benchmark: ${reason instanceof Error ? reason.message : 'request failed'}`);
        }).finally(() => pendingBenchmarksRef.current.delete(benchmark));
      }
    };
    const syncIndicators = () => {
      indicators.update(useWorkspaceStore.getState().indicators, barsRef.current);
      if (benchmarkTimerRef.current !== null) clearTimeout(benchmarkTimerRef.current);
      benchmarkTimerRef.current = setTimeout(loadBenchmarks, 250);
    };
    syncIndicatorsRef.current = syncIndicators;

    // Chart -> canvas sync is a transient store subscription, not a React re-render.
    const syncDrawings = () => primitive.setDrawings(useWorkspaceStore.getState().drawings.filter((d) => d.symbol === useWorkspaceStore.getState().symbol));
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

    return () => {
      disposed = true;
      if (benchmarkTimerRef.current !== null) clearTimeout(benchmarkTimerRef.current);
      unsubscribe();
      controller.dispose();
      verticalZoom.dispose();
      indicators.dispose();
      controllerRef.current = null;
      series.detachPrimitive(primitive);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      indicatorsRef.current = null;
      syncIndicatorsRef.current = () => {};
      interactionRef.current = null;
      barsRef.current = [];
      loadedRef.current = null;
      benchmarksRef.current = {};
      pendingBenchmarksRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Data + viewport: re-runs on symbol and timeframe changes without rebuilding the chart.
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    const container = containerRef.current;
    if (chart === null || series === null || container === null) return;

    let cancelled = false;
    // A same-symbol timeframe switch glides from the old viewport; a symbol
    // switch snaps. The old logical range is captured before the swap because
    // indices are meaningless across timeframes — the glide maps by time.
    const glideSource = loadedRef.current?.symbol === symbol && barsRef.current.length > 0
      ? {
          bars: barsRef.current,
          range: chart.timeScale().getVisibleLogicalRange() as unknown as LogicalRange,
          timeframe: loadedRef.current.timeframe,
        }
      : null;
    glideCancelRef.current?.();
    glideCancelRef.current = null;
    if (benchmarkTimerRef.current !== null) clearTimeout(benchmarkTimerRef.current);
    benchmarksRef.current = {};
    pendingBenchmarksRef.current.clear();

    setLoading(true);
    setError(null);
    void datafeed.getBars(symbol, timeframe).then((loadedBars) => {
      if (cancelled || loadedBars.length === 0) return;
      barsRef.current = loadedBars;
      loadedRef.current = { symbol, timeframe };
      const lastClose = loadedBars.at(-1)?.close ?? 100;
      const subDollar = Math.abs(lastClose) < 2;
      const priceFormat = symbol === 'USDJPY'
        ? { type: 'price' as const, precision: 3, minMove: 0.001 }
        : subDollar
          ? { type: 'price' as const, precision: 4, minMove: 0.0001 }
          : { type: 'price' as const, precision: 2, minMove: 0.01 };
      const swap = () => {
        series.applyOptions({ priceFormat });
        series.setData(loadedBars);
        interactionRef.current?.setBars(loadedBars);
        syncIndicatorsRef.current();
      };
      const widthPx = container.clientWidth;
      const plan = glideSource === null
        ? null
        : planTimeframeFlip({
            widthPx,
            oldBars: glideSource.bars,
            oldRange: glideSource.range,
            oldSeconds: TIMEFRAME_SECONDS[glideSource.timeframe],
            newBars: loadedBars,
            newSeconds: TIMEFRAME_SECONDS[timeframe],
          });
      const timeScale = chart.timeScale();
      setLoading(false);
      if (plan === null) {
        swap();
        timeScale.setVisibleLogicalRange(restingRange(loadedBars, widthPx) as never);
        return;
      }

      // Flip (first, last, inverse play): ease the OLD chart into the entry
      // state, swap data at the seam (bars land on identical x positions and
      // widths), then play the glide to the resting view. The price scale
      // autoscales off the animated visible range, so the vertical rescale
      // comes along for free.
      let raf = 0;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let listenersOn = false;
      const cleanup = () => {
        if (raf !== 0) cancelAnimationFrame(raf);
        if (timer !== null) clearTimeout(timer);
        if (listenersOn) {
          container.removeEventListener('pointerdown', settle);
          container.removeEventListener('wheel', settle);
        }
        glideCancelRef.current = null;
      };
      // A user gesture mid-flip jumps straight to the resting view.
      const settle = () => {
        cleanup();
        swap();
        timeScale.setVisibleLogicalRange(plan.main.target as never);
      };
      glideCancelRef.current = settle;
      container.addEventListener('pointerdown', settle);
      container.addEventListener('wheel', settle);
      listenersOn = true;
      const runPhase = (phase: GlidePhase, onDone: () => void) => {
        const startedAt = performance.now();
        const step = () => {
          const progress = Math.min(1, (performance.now() - startedAt) / PHASE_MS);
          timeScale.setVisibleLogicalRange(glideRange(phase, easeInOutCubic(progress)) as never);
          if (progress >= 1) {
            onDone();
            return;
          }
          if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(step);
          else timer = setTimeout(step, TICK_MS);
        };
        step();
      };
      runPhase(plan.pre, () => {
        swap();
        timeScale.setVisibleLogicalRange(plan.main.start as never);
        runPhase(plan.main, cleanup);
      });
    }).catch((reason: unknown) => {
      if (cancelled) return;
      setLoading(false);
      setError(reason instanceof Error ? reason.message : 'Could not load market data.');
    });

    return () => {
      cancelled = true;
      glideCancelRef.current?.();
      glideCancelRef.current = null;
    };
  }, [symbol, timeframe]);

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
