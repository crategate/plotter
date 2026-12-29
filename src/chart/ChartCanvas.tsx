import { CandlestickSeries, ColorType, createChart, PriceScaleMode, type IChartApi, type IPriceScaleApi, type ISeriesApi } from 'lightweight-charts';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { datafeed } from '../data';
import { useWorkspaceStore } from '../store/workspaceStore';
import { applyChromeVars, mixPalettes, paneSeparatorFor, paneSeparatorHoverFor, paletteFor, type ChartPalette } from '../theme/palettes';
import { type Candle, type Timeframe } from '../types/market';
import { ChartInteractionController } from './interactionController';
import type { PlacementPulseDetail } from './interactionController';
import { IndicatorManager } from './indicators/IndicatorManager';
import { DrawingsPrimitive } from './primitives/DrawingsPrimitive';
import { VerticalZoomController } from './verticalZoom';
import { PaneSurfaceFx } from './paneSurfaceFx';
import { MOTION } from './motion';
import { expandPriceRange, glidePriceRange, restingRange, swapCanvasOpacity, swapZoomStep, Y_COMPRESS_FACTOR, type PriceRange } from './viewportGlide';
import type { ChartCommands } from '../hotkeys/useHotkeys';

interface Props {
  controllerRef: RefObject<ChartCommands | null>;
}

/** Maps a palette onto the chart library's options. Option names verified against the v5 typings. */
export function chartThemeOptions(palette: ChartPalette) {
  return {
    layout: {
      // Gradients are CSS on the chart container, so the canvas stays transparent over them.
      background: { type: ColorType.Solid, color: 'rgba(0,0,0,0)' }, // transparent: each pane paints its own surface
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

/** Two-beat Y-only timeframe switch: squash Y into a line, swap, expand Y back out. */
const Y_ZOOM_OUT_MS = 140;
const Y_ZOOM_IN_MS = 200;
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
  const glideCancelRef = useRef<(() => void) | null>(null);
  const chartDisposedRef = useRef(false);
  const canvasFadeTokenRef = useRef(0);

  // Chart instance, primitive, controller: created once per mount.
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;

    const palette = paletteFor(useWorkspaceStore.getState().themeId);
    // Theme changes glide over 350ms via mixPalettes on rAF. The outer container
    // stays flat; every pane owns its own bottom-to-top gradient surface.
    container.style.background = palette.bg;
    let appliedTheme = palette;
    let themeRaf: number | null = null;
    const applyTheme = (next: ChartPalette) => {
      appliedTheme = next;
      container.style.background = next.bg;
      // DOM chrome shares the exact same tweened palette clock as the canvas.
      applyChromeVars(document.documentElement, next);
      chart.applyOptions(chartThemeOptions(next));
      series.applyOptions(candleThemeOptions(next));
      primitive.setTheme(next);
      indicators.setTheme(next);
      surfaces.setPalette(next);
    };
    const animateTheme = (target: ChartPalette) => {
      if (themeRaf !== null) cancelAnimationFrame(themeRaf);
      const from = appliedTheme;
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / 350);
        applyTheme(mixPalettes(from, target, MOTION.glide.ease(t)));
        themeRaf = t < 1 ? requestAnimationFrame(step) : null;
      };
      themeRaf = requestAnimationFrame(step);
    };

    const chart: IChartApi = createChart(container, {
      autoSize: true,
      ...chartThemeOptions(palette),
      // Main chart defaults to logarithmic; lower metric panes are forced Normal below.
      rightPriceScale: { ...chartThemeOptions(palette).rightPriceScale, mode: PriceScaleMode.Logarithmic },
      timeScale: { ...chartThemeOptions(palette).timeScale, timeVisible: true, secondsVisible: false, rightOffset: 4 },
    });
    const applyScaleModes = () => {
      const logScale = useWorkspaceStore.getState().logScale;
      chart.priceScale('right', 0).applyOptions({ mode: logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal });
      for (let index = 1; index < chart.panes().length; index++) {
        chart.priceScale('right', index).applyOptions({ mode: PriceScaleMode.Normal });
      }
    };
    applyScaleModes();
    const surfaces = new PaneSurfaceFx(chart);
    surfaces.sync();
    surfaces.setPalette(palette);
    chartDisposedRef.current = false;
    const series: ISeriesApi<'Candlestick'> = chart.addSeries(CandlestickSeries, candleThemeOptions(palette));
    chartRef.current = chart;
    seriesRef.current = series;

    const primitive = new DrawingsPrimitive();
    const indicators = new IndicatorManager(chart);
    indicatorsRef.current = indicators;
    // Pane hover feeds the mode-based UX: the pane under the mouse is the one
    // Ctrl+, settings target. Pane elements are reused across updates while
    // their index can shift, so handlers are re-bound with fresh indexes each pass.
    // Separator crossings fire a pane's enter AND leave: the Y dead zone skips
    // the enter, and there is deliberately NO per-pane leave — clearing hover
    // there would fall back to keyboard focus (pane 0) mid-crossing and fire its
    // wave. Hover only clears when the pointer leaves the whole chart.
    const SEPARATOR_DEAD_ZONE_PX = 3;
    const paneIndexAtY = (clientY: number): number => {
      const containerTop = container.getBoundingClientRect().top;
      const y = clientY - containerTop;
      let best = -1;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const [index, pane] of chart.panes().entries()) {
        const element = typeof pane.getHTMLElement === 'function' ? pane.getHTMLElement() : null;
        if (element === null) continue;
        const rect = element.getBoundingClientRect();
        if (y >= rect.top && y <= rect.bottom) return index;
        const dist = y < rect.top ? rect.top - y : y - rect.bottom;
        if (dist < bestDist) {
          bestDist = dist;
          best = index;
        }
      }
      return bestDist <= SEPARATOR_DEAD_ZONE_PX ? -1 : best;
    };
    const hoverHandlers = new WeakMap<HTMLElement, (event: PointerEvent) => void>();
    const bindPaneHover = () => {
      surfaces.sync();
      for (const [index, pane] of chart.panes().entries()) {
        const element = typeof pane.getHTMLElement === 'function' ? pane.getHTMLElement() : null;
        if (element === null) continue;
        const existing = hoverHandlers.get(element);
        if (existing !== undefined) element.removeEventListener('pointerenter', existing);
        const enter = (event: PointerEvent): void => {
          if (paneIndexAtY(event.clientY) >= 0) useWorkspaceStore.getState().setHoveredPane(index);
        };
        element.addEventListener('pointerenter', enter);
        hoverHandlers.set(element, enter);
      }
    };
    const clearHover = (): void => useWorkspaceStore.getState().setHoveredPane(null);
    container.addEventListener('pointerleave', clearHover);
    series.attachPrimitive(primitive);
    const verticalZoom = new VerticalZoomController(container, chart);
    verticalZoom.attach();
    const interactionElement = chart.panes()[0]?.getHTMLElement() ?? container;
    const controller = new ChartInteractionController(interactionElement, chart, series, primitive, useWorkspaceStore);
    controller.attach();
    controller.setBars(barsRef.current);
    interactionRef.current = controller;
    controllerRef.current = controller;
    // The lock-in reward: a soft bottom-to-top breath on the main pane.
    const onPlacementPulse = (event: Event): void => {
      surfaces.placementBreath(0, (event as CustomEvent<PlacementPulseDetail>).detail.final);
    };
    interactionElement.addEventListener('plotter:placement-pulse', onPlacementPulse);

    const syncIndicators = () => {
      indicators.update(useWorkspaceStore.getState().indicators, barsRef.current);
      applyScaleModes();
      bindPaneHover();
    };
    syncIndicatorsRef.current = syncIndicators;

    // Keyboard pane focus (Ctrl+J/K) mirrors onto the pane's price-scale tint.
    // The wave only plays on a real pane ENTRY (mouse) or a keyboard focus move —
    // never when hover merely clears (mouse leaving the chart or crossing a
    // separator), which would otherwise pulse the keyboard-focused pane.
    let prevHoveredPane: number | null = null;
    let prevFocusedPane = useWorkspaceStore.getState().focusedPaneIndex;
    let prevEffectivePane: number | null = null;
    const syncPaneFocus = () => {
      const state = useWorkspaceStore.getState();
      const effective = state.hoveredPaneIndex ?? state.focusedPaneIndex;
      surfaces.sync();
      const mouseEnteredPane = state.hoveredPaneIndex !== null && state.hoveredPaneIndex !== prevHoveredPane;
      const keyboardMoved = state.focusedPaneIndex !== prevFocusedPane;
      if (prevEffectivePane !== null && (mouseEnteredPane || keyboardMoved)) surfaces.focusPulse(effective);
      surfaces.setActive(effective);
      prevHoveredPane = state.hoveredPaneIndex;
      prevFocusedPane = state.focusedPaneIndex;
      prevEffectivePane = effective;
    };
    syncPaneFocus();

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
      if (state.focusedPaneIndex !== prev.focusedPaneIndex || state.hoveredPaneIndex !== prev.hoveredPaneIndex) syncPaneFocus();
      if (state.themeId !== prev.themeId) animateTheme(paletteFor(state.themeId));
      if (state.logScale !== prev.logScale) applyScaleModes();
      if (state.activeTool !== prev.activeTool) {
        if (state.activeTool === 'select') controller.cancel();
        controller.syncCursor();
      }
    });

    return () => {
      chartDisposedRef.current = true;
      useWorkspaceStore.getState().setHoveredPane(null);
      if (themeRaf !== null) cancelAnimationFrame(themeRaf);
      unsubscribe();
      container.removeEventListener('pointerleave', clearHover);
      interactionElement.removeEventListener('plotter:placement-pulse', onPlacementPulse);
      controller.dispose();
      verticalZoom.dispose();
      surfaces.dispose();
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
    // Same-symbol timeframe switches run the Y-compress swap animation; symbol
    // switches (and initial load) snap straight to the resting view.
    const sameSymbolSwitch = loadedRef.current?.symbol === symbol && barsRef.current.length > 0;
    glideCancelRef.current?.();
    glideCancelRef.current = null;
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
      const timeScale = chart.timeScale();
      setLoading(false);
      if (!sameSymbolSwitch) {
        swap();
        timeScale.setVisibleLogicalRange(restingRange(loadedBars, widthPx) as never);
        return;
      }

      // Y-only two-beat swap: squash old candles' price range around its
      // midpoint into a thin band while X stays put, swap candles + indicators
      // at peak squash onto the new resting X range, then expand the new
      // candles from the same squash factor to their exact autoscale target.
      // Scales with autoscale already off (Shift+wheel) are never touched.
      // takeScreenshot(includeCrosshair: true) flushes queued time-scale and
      // autoscale work synchronously via public API inside the same JS task,
      // so intermediate states are never composited by the browser.
      const flushDraw = () => { chart.takeScreenshot(false, true); };
      const scales = chart.panes().map((_, paneIndex) => (paneIndex === 0 ? series.priceScale() : chart.priceScale('right', paneIndex)))
        .filter((scale) => scale.options().autoScale);
      const outPlans = scales.flatMap((scale) => {
        const first = scale.getVisibleRange() as PriceRange | null;
        if (first === null) return [];
        scale.setAutoScale(false);
        scale.setVisibleRange(first);
        return [{ scale, start: first, peak: expandPriceRange(first, Y_COMPRESS_FACTOR) }];
      });
      const parkedScales = outPlans.map((p) => p.scale);
      const targetLogical = restingRange(loadedBars, widthPx);
      let inPlans: Array<{ scale: IPriceScaleApi; plan: { start: PriceRange; target: PriceRange } }> | null = null;

      // Opacity trick on the series canvases (candles + overlays + indicators):
      // dim into the squashed line, then brighten back to full on expansion.
      // A CSS transition covers interruptions so even land() fades, never snaps.
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const seriesCanvases = chart.panes().flatMap((pane) => {
        const el = typeof pane.getHTMLElement === 'function' ? pane.getHTMLElement() : null;
        return el !== null && el !== undefined ? Array.from(el.querySelectorAll('canvas')) : [];
      });
      for (const canvas of seriesCanvases) {
        canvas.style.transition = reduceMotion ? 'none' : 'opacity 80ms linear';
      }
      canvasFadeTokenRef.current += 1;
      const restoreCanvasOpacity = () => {
        const token = ++canvasFadeTokenRef.current;
        for (const canvas of seriesCanvases) canvas.style.opacity = '1';
        setTimeout(() => {
          if (chartDisposedRef.current || canvasFadeTokenRef.current !== token) return;
          for (const canvas of seriesCanvases) {
            canvas.style.transition = '';
            canvas.style.opacity = '';
          }
        }, 180);
      };

      const performSwap = () => {
        if (inPlans !== null) return;
        swap();
        timeScale.setVisibleLogicalRange(targetLogical as never);
        for (const scale of parkedScales) scale.setAutoScale(true);
        flushDraw();
        const result: Array<{ scale: IPriceScaleApi; plan: { start: PriceRange; target: PriceRange } }> = [];
        for (const scale of parkedScales) {
          const targetPrice = scale.getVisibleRange() as PriceRange | null;
          if (targetPrice === null) continue;
          const peak = expandPriceRange(targetPrice, Y_COMPRESS_FACTOR);
          scale.setAutoScale(false);
          scale.setVisibleRange(peak);
          result.push({ scale, plan: { start: peak, target: targetPrice } });
        }
        inPlans = result;
        flushDraw();
      };

      let raf = 0;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let listenersOn = false;
      let autoScaleParked = parkedScales.length > 0;
      const restoreAutoScale = () => {
        if (!autoScaleParked) return;
        autoScaleParked = false;
        for (const scale of parkedScales) scale.setAutoScale(true);
      };
      const cleanup = () => {
        if (raf !== 0) cancelAnimationFrame(raf);
        if (timer !== null) clearTimeout(timer);
        if (listenersOn) {
          container.removeEventListener('pointerdown', settle);
          container.removeEventListener('wheel', settle);
        }
        if (!chartDisposedRef.current) restoreAutoScale();
        glideCancelRef.current = null;
      };
      const land = () => {
        if (inPlans === null) performSwap();
        timeScale.setVisibleLogicalRange(targetLogical as never);
        for (const g of inPlans ?? []) g.scale.setVisibleRange(g.plan.target);
        cleanup();
        if (!chartDisposedRef.current) flushDraw();
        restoreCanvasOpacity();
      };
      // A user gesture mid-swap jumps straight to the new candles, expanded.
      const settle = () => land();
      // Effect supersession / unmount: stop the loop without forcing a stale
      // data swap onto the next effect, but hand autoscale back so the next
      // run's autoScale checks still see true.
      const cancel = () => {
        if (raf !== 0) cancelAnimationFrame(raf);
        if (timer !== null) clearTimeout(timer);
        if (listenersOn) {
          container.removeEventListener('pointerdown', settle);
          container.removeEventListener('wheel', settle);
        }
        if (!chartDisposedRef.current) restoreAutoScale();
        if (!chartDisposedRef.current) restoreCanvasOpacity();
        glideCancelRef.current = null;
      };
      glideCancelRef.current = cancel;
      container.addEventListener('pointerdown', settle);
      container.addEventListener('wheel', settle);
      listenersOn = true;
      const startedAt = performance.now();
      const step = () => {
        const state = swapZoomStep(performance.now() - startedAt, Y_ZOOM_OUT_MS, Y_ZOOM_IN_MS);
        if (state === null) {
          land();
          return;
        }
        if (state.phase === 'out') {
          for (const p of outPlans) p.scale.setVisibleRange(glidePriceRange({ start: p.start, target: p.peak }, state.eased));
        } else {
          if (inPlans === null) performSwap();
          for (const g of inPlans ?? []) g.scale.setVisibleRange(glidePriceRange(g.plan, state.eased));
        }
        if (!reduceMotion) {
          const alpha = swapCanvasOpacity(state).toFixed(3);
          for (const canvas of seriesCanvases) canvas.style.opacity = alpha;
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
      {loading && <div className="pointer-events-none absolute inset-0 grid place-items-center text-title text-dim">Loading {symbol} {timeframe}…</div>}
      {error !== null && (
        <div role="alert" className="absolute left-3 right-3 top-3 rounded-tight border border-bear bg-canvas/95 px-3 py-2 text-body text-bear">
          {error}
        </div>
      )}
    </div>
  );
}
