import { CandlestickSeries, ColorType, createChart, type IChartApi, type ISeriesApi } from 'lightweight-charts';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { datafeed } from '../data';
import { useWorkspaceStore } from '../store/workspaceStore';
import { mixPalettes, paneSeparatorFor, paneSeparatorHoverFor, paletteFor, type ChartPalette } from '../theme/palettes';
import { TIMEFRAME_SECONDS, type Candle, type Timeframe } from '../types/market';
import { ChartInteractionController } from './interactionController';
import { IndicatorManager } from './indicators/IndicatorManager';
import { DrawingsPrimitive } from './primitives/DrawingsPrimitive';
import { VerticalZoomController } from './verticalZoom';
import { easeInOutCubic, expandPriceRange, glidePriceRange, glideRange, planTimeframeSwap, priceZoomOutFactor, restingRange, type LogicalRange, type PriceRange } from './viewportGlide';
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

/** Glide duration for a same-symbol timeframe switch. */
const GLIDE_MS = 350;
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
    // Kev: theme changes glide over ~350ms instead of snapping. The container
    // background (gradient or flat) fades via CSS transition; the canvas
    // options tween through mixPalettes on rAF.
    container.style.transition = 'background 350ms ease';
    container.style.background = chartBackdrop(palette);
    let appliedTheme = palette;
    let themeRaf: number | null = null;
    const applyTheme = (next: ChartPalette) => {
      appliedTheme = next;
      chart.applyOptions(chartThemeOptions(next));
      series.applyOptions(candleThemeOptions(next));
      primitive.setTheme(next);
      indicators.setTheme(next);
      indicators.update(useWorkspaceStore.getState().indicators, barsRef.current);
    };
    const animateTheme = (target: ChartPalette) => {
      if (themeRaf !== null) cancelAnimationFrame(themeRaf);
      container.style.background = chartBackdrop(target);
      const from = appliedTheme;
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / 350);
        applyTheme(mixPalettes(from, target, easeInOutCubic(t)));
        themeRaf = t < 1 ? requestAnimationFrame(step) : null;
      };
      themeRaf = requestAnimationFrame(step);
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
      if (state.themeId !== prev.themeId) animateTheme(paletteFor(state.themeId));
      if (state.activeTool !== prev.activeTool) {
        if (state.activeTool === 'select') controller.cancel();
        controller.syncCursor();
      }
    });

    return () => {
      disposed = true;
      if (themeRaf !== null) cancelAnimationFrame(themeRaf);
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
          seconds: TIMEFRAME_SECONDS[loadedRef.current.timeframe],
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
        : planTimeframeSwap({ widthPx, oldBars: glideSource.bars, oldRange: glideSource.range, oldSeconds: glideSource.seconds, newBars: loadedBars });
      const timeScale = chart.timeScale();
      setLoading(false);
      if (plan === null) {
        swap();
        timeScale.setVisibleLogicalRange(restingRange(loadedBars, widthPx) as never);
        return;
      }
      // FLIP, all inside one synchronous task so the browser never paints a
      // later frame before Invert (the classic "end state flashes first" bug).
      // Scales with autoscale already off (e.g. Shift+wheel zoom) are skipped
      // so manual vertical zoom is never clobbered.
      const scales = chart.panes().map((_, paneIndex) => (paneIndex === 0 ? series.priceScale() : chart.priceScale('right', paneIndex)))
        .filter((scale) => scale.options().autoScale);
      // takeScreenshot(includeCrosshair: true) runs the library's pending
      // time-scale invalidations and autoscale synchronously via public API.
      const flushDraw = () => { chart.takeScreenshot(false, true); };

      swap();
      // Measure the exact autoscale price range at the target window (Last),
      // then expand that range symmetrically around its midpoint on Y only by
      // a bounded, timeframe-ratio-scaled factor so the vertical scale starts
      // slightly zoomed out and glides into resting — candles never flatten
      // into a line or overflow, and X uses the original span-preserving plan.
      timeScale.setVisibleLogicalRange(plan.target as never);
      flushDraw();
      const targets = scales.map((scale) => scale.getVisibleRange() as PriceRange | null);
      const yFactor = priceZoomOutFactor(glideSource?.seconds ?? 0, TIMEFRAME_SECONDS[timeframe]);
      timeScale.setVisibleLogicalRange(plan.start as never);
      const priceGlides = scales.flatMap((scale, i) => {
        const targetPrice = targets[i];
        return targetPrice == null ? [] : [{ scale, plan: { start: expandPriceRange(targetPrice, yFactor), target: targetPrice } }];
      });

      // Invert: park autoscale on the glided scales and apply the Y-expanded
      // start price range (X already at plan.start), then flush before yielding
      // so the first composited frame matches the start of the glide.
      for (const g of priceGlides) {
        g.scale.setAutoScale(false);
        g.scale.setVisibleRange(g.plan.start);
      }
      flushDraw();

      let raf = 0;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let listenersOn = false;
      let autoScaleParked = priceGlides.length > 0;
      const restoreAutoScale = () => {
        if (!autoScaleParked) return;
        autoScaleParked = false;
        for (const g of priceGlides) g.scale.setAutoScale(true);
      };
      const cleanup = () => {
        if (raf !== 0) cancelAnimationFrame(raf);
        if (timer !== null) clearTimeout(timer);
        if (listenersOn) {
          container.removeEventListener('pointerdown', settle);
          container.removeEventListener('wheel', settle);
        }
        restoreAutoScale();
        glideCancelRef.current = null;
      };
      // Land cleanly on the resting view and re-enable autoscale with the final
      // logical range already applied (no residual snap on the restore draw).
      const land = () => {
        timeScale.setVisibleLogicalRange(plan.target as never);
        for (const g of priceGlides) g.scale.setVisibleRange(g.plan.target);
        cleanup();
        flushDraw();
      };
      // A user gesture mid-glide jumps straight to the resting view.
      const settle = () => land();
      glideCancelRef.current = settle;
      container.addEventListener('pointerdown', settle);
      container.addEventListener('wheel', settle);
      listenersOn = true;
      const startedAt = performance.now();
      const step = () => {
        const progress = Math.min(1, (performance.now() - startedAt) / GLIDE_MS);
        const eased = easeInOutCubic(progress);
        timeScale.setVisibleLogicalRange(glideRange(plan, eased) as never);
        for (const g of priceGlides) g.scale.setVisibleRange(glidePriceRange(g.plan, eased));
        if (progress >= 1) {
          land();
          return;
        }
        if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(step);
        else timer = setTimeout(step, TICK_MS);
      };
      step();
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
