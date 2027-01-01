import { CandlestickSeries, ColorType, createChart, PriceScaleMode, type IChartApi, type ISeriesApi } from 'lightweight-charts';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { setLastChartPrice } from '../trading/lastPrice';
import { datafeed } from '../data';
import { useWorkspaceStore } from '../store/workspaceStore';
import { applyChromeVars, mixPalettes, paneSeparatorFor, paneSeparatorHoverFor, paletteFor, type ChartPalette } from '../theme/palettes';
import { type Candle, type Timeframe } from '../types/market';
import { ChartInteractionController } from './interactionController';
import type { PlacementPulseDetail } from './interactionController';
import { IndicatorManager } from './indicators/IndicatorManager';
import { DrawingsPrimitive } from './primitives/DrawingsPrimitive';
import { VerticalZoomController, resetZoomCalibration } from './verticalZoom';
import { PaneSurfaceFx } from './paneSurfaceFx';
import { MOTION } from './motion';
import { axisLabelState, easeInOutCubic, flattenScaleAt, restingRange, swapCanvasOpacity, swapZoomStep } from './viewportGlide';
import { FLATTEN_TUNING_DEFAULTS as LOCKED_FLATTEN, type FlattenTuning } from '../devtools/flattenTuning';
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

/** Two-beat Y flatten switch: squash rendered candles into a line, swap, expand back out. */
const FLATTEN_OUT_MS = 175;
const FLATTEN_IN_MS = 260;
const TICK_MS = 16;

/**
 * Tight main-pane Y fit: highest high / lowest low of the visible range sit a
 * whisker from the pane edges. NOTE: any applyOptions on a `right` scale also
 * lands in the chart's global rightPriceScale options (see IndicatorManager),
 * which is why indicator panes re-assert PANE_SCALE_MARGINS explicitly.
 */
const MAIN_SCALE_MARGINS = { top: 0.05, bottom: 0.05 } as const;

export interface GutterPlan {
  scale: GutterScale;
  originalMin: number;
  startWidth: number;
  appliedMin: number;
}

/** Structural view of a price-scale API — enough for capture/apply, testable without the library. */
export interface GutterScale {
  applyOptions(options: { minimumWidth: number }): void;
  options(): { minimumWidth: number };
  width(): number;
}

/**
 * Re-capture gutter plans after a swap. `IPriceScaleApi` freezes its paneIndex at
 * construction, and a swap can prune/recreate indicator panes — applying options
 * through a stale handle then throws "incorrect pane index" and kills the flatten
 * rAF loop (the chart freezes mid-animation). Plans are re-resolved by pane index;
 * `originalMin`/`startWidth` carry over so the relax curve stays continuous, and
 * `appliedMin` reflects whatever the surviving scale currently has applied.
 */
export function recaptureGutters(previous: GutterPlan[], panes: unknown[], scaleAt: (index: number) => GutterScale | undefined): GutterPlan[] {
  const result: GutterPlan[] = [];
  for (let index = 0; index < panes.length; index++) {
    const before = previous[index];
    const scale = scaleAt(index);
    if (scale === undefined) break;
    const current = scale.options().minimumWidth;
    result.push({
      scale,
      originalMin: before !== undefined ? before.originalMin : current,
      startWidth: before !== undefined ? before.startWidth : scale.width(),
      appliedMin: current,
    });
  }
  return result;
}

/**
 * Separates plot-body canvases from right-axis LABEL canvases. Never touch the
 * axis host <div> itself: PaneSurfaceFx mounts the active-focus `tint` background
 * inside that host, so fading the host also faded the focused gutter background.
 * Targeting only axis <canvas> elements leaves the active focus tint untouched.
 */
function collectChartCanvases(chart: IChartApi): { plot: HTMLCanvasElement[]; axis: HTMLCanvasElement[] } {
  const plot = new Set<HTMLCanvasElement>();
  const axis = new Set<HTMLCanvasElement>();
  for (const pane of chart.panes()) {
    const row = typeof pane.getHTMLElement === 'function' ? pane.getHTMLElement() : null;
    if (row == null) continue;
    const cells = Array.from(row.children).filter(
      (cell): cell is HTMLElement => cell instanceof HTMLElement && cell.tagName === 'TD',
    );
    for (const cell of cells.filter((c) => c.style.position === 'relative')) {
      cell.querySelectorAll('canvas').forEach((c) => plot.add(c));
    }
    const axisCell = cells.filter((c) => c.style.position !== 'relative').at(-1);
    axisCell?.querySelectorAll('canvas').forEach((c) => axis.add(c));
  }
  return { plot: [...plot], axis: [...axis] };
}

/** Last inline styles applied to a canvas, so per-frame writes only touch what actually changed. */
const lastFrameStyles = new WeakMap<HTMLCanvasElement, { transform: string; opacity: string; filter: string }>();

function applyPlotFrame(
  canvases: Iterable<HTMLCanvasElement>,
  frame: { scaleY: number; opacity: number; grayscale?: number; blurPx?: number },
): void {
  const transform = `scaleY(${frame.scaleY.toFixed(4)})`;
  const opacity = frame.opacity.toFixed(3);
  const gray = frame.grayscale ?? 0;
  const blur = frame.blurPx ?? 0;
  const filters: string[] = [];
  if (gray > 0.001) filters.push(`grayscale(${gray.toFixed(3)})`);
  if (blur > 0.01) filters.push(`blur(${blur.toFixed(2)}px)`);
  const filter = filters.length > 0 ? filters.join(' ') : '';
  for (const canvas of canvases) {
    const previous = lastFrameStyles.get(canvas);
    if (previous !== undefined && previous.transform === transform && previous.opacity === opacity && previous.filter === filter) continue;
    lastFrameStyles.set(canvas, { transform, opacity, filter });
    canvas.style.transformOrigin = '50% 50%';
    canvas.style.transform = transform;
    canvas.style.opacity = opacity;
    canvas.style.filter = filter;
    canvas.style.willChange = 'transform, opacity, filter';
  }
}

function applyAxisFrame(canvases: Iterable<HTMLCanvasElement>, state: { opacity: number; blurPx: number }): void {
  const opacity = state.opacity.toFixed(3);
  const filter = state.blurPx > 0.05 ? `blur(${state.blurPx.toFixed(2)}px)` : '';
  for (const canvas of canvases) {
    const previous = lastFrameStyles.get(canvas);
    if (previous !== undefined && previous.transform === '' && previous.opacity === opacity && previous.filter === filter) continue;
    lastFrameStyles.set(canvas, { transform: '', opacity, filter });
    canvas.style.opacity = opacity;
    canvas.style.filter = filter;
    canvas.style.willChange = 'opacity, filter';
  }
}

function resetAxisStyles(canvases: Iterable<HTMLCanvasElement>): void {
  for (const canvas of canvases) {
    lastFrameStyles.delete(canvas);
    canvas.style.opacity = '';
    canvas.style.filter = '';
    canvas.style.willChange = '';
  }
}

function resetCanvasStyles(canvases: Iterable<HTMLCanvasElement>): void {
  for (const canvas of canvases) {
    lastFrameStyles.delete(canvas);
    canvas.style.transform = '';
    canvas.style.transformOrigin = '';
    canvas.style.opacity = '';
    canvas.style.filter = '';
    canvas.style.willChange = '';
  }
}

interface FlattenRunHandle {
  cancel: () => void;
  land: () => void;
}

/**
 * Reusable two-beat (or initial bloom-only) flatten run driven purely on the
 * compositor: CSS scaleY + opacity + grayscale/blur on plot canvases, opacity+blur
 * on axis label canvases only (leaves focus tint intact), and minimumWidth relaxation on the right scales. Never calls
 * priceScale.setVisibleRange, so axis numbers never move or inflate tick values.
 * Parameters come from Kev's locked-in values (`LOCKED_FLATTEN`).
 */
function startFlattenRun(args: {
  chart: IChartApi;
  container: HTMLElement;
  swap: () => void;
  settleLogical: () => void;
  hasPriorBars: boolean;
  holdPeakOnCancel: () => boolean;
  onSettled?: () => void;
}): FlattenRunHandle {
  const { chart, container, swap, settleLogical, hasPriorBars } = args;
  const flushDraw = () => { chart.takeScreenshot(false, true); };

  const gutterPlans = new Map<GutterScale, GutterPlan>();
  const captureGutters = (): GutterPlan[] =>
    recaptureGutters([], chart.panes(), (index) => chart.priceScale('right', index));
  const preSwapGutters = hasPriorBars ? captureGutters() : [];
  const setGutterMin = (plan: GutterPlan, value: number) => {
    if (Math.abs(value - plan.appliedMin) < 0.5) return;
    plan.appliedMin = value;
    plan.scale.applyOptions({ minimumWidth: value });
  };
  for (const plan of preSwapGutters) {
    gutterPlans.set(plan.scale, plan);
    setGutterMin(plan, plan.startWidth);
  }

  const touchedPlot = new Set<HTMLCanvasElement>();
  const touchedAxis = new Set<HTMLCanvasElement>();
  // Canvas set snapshot: recomputed only when the swap replaces canvases, never
  // per frame — a full pane DOM walk on every rAF tick wasted the frame budget
  // that the blur filter needs.
  let canvasSets = collectChartCanvases(chart);
  canvasSets.plot.forEach((c) => touchedPlot.add(c));
  canvasSets.axis.forEach((c) => touchedAxis.add(c));
  const restoreGutters = () => {
    for (const plan of gutterPlans.values()) {
      plan.scale.applyOptions({ minimumWidth: plan.originalMin });
      plan.appliedMin = plan.originalMin;
    }
  };

  let swapped = false;
  const performSwap = (tune: FlattenTuning) => {
    if (swapped) return;
    swapped = true;
    swap();
    // The swap may prune/recreate indicator panes; stale handles would throw on
    // apply and freeze the rAF loop. Re-resolve plans against the new topology.
    const fresh = recaptureGutters(preSwapGutters, chart.panes(), (index) => chart.priceScale('right', index));
    gutterPlans.clear();
    for (const plan of fresh) gutterPlans.set(plan.scale, plan);
    canvasSets = collectChartCanvases(chart);
    canvasSets.plot.forEach((c) => touchedPlot.add(c));
    canvasSets.axis.forEach((c) => touchedAxis.add(c));
    applyPlotFrame(canvasSets.plot, { scaleY: tune.peakScale, opacity: tune.peakOpacity });
    applyAxisFrame(canvasSets.axis, axisLabelState({ phase: 'in', eased: 0 }, tune.blur));
    flushDraw();
  };

  const applyState = (state: { phase: 'out' | 'in'; eased: number; raw?: number }) => {
    const tune: FlattenTuning = LOCKED_FLATTEN;
    if (state.phase === 'in' && !swapped) performSwap(tune);
    const sets = canvasSets;
    const fxMix = state.phase === 'out' ? state.eased : 1 - state.eased;
    applyPlotFrame(sets.plot, {
      scaleY: flattenScaleAt(state, tune.peakScale),
      opacity: swapCanvasOpacity(state, tune.peakOpacity, tune.fadePower),
      grayscale: tune.grayscale * fxMix,
      blurPx: tune.blur * fxMix,
    });
    applyAxisFrame(sets.axis, axisLabelState(state, tune.blur));
    if (state.phase === 'in') {
      for (const plan of gutterPlans.values()) {
        const relax = easeInOutCubic(Math.min(1, state.eased / tune.gutterRelax));
        setGutterMin(plan, plan.originalMin + (plan.startWidth - plan.originalMin) * (1 - relax));
      }
    }
  };

  const clearRun = () => {
    resetCanvasStyles(touchedPlot);
    resetAxisStyles(touchedAxis);
    restoreGutters();
  };
  if (!hasPriorBars) {
    performSwap(LOCKED_FLATTEN);
    applyState({ phase: 'in', eased: 0 });
  }

  let raf = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    if (raf !== 0) cancelAnimationFrame(raf);
    if (timer !== null) clearTimeout(timer);
    container.removeEventListener('pointerdown', settle);
    container.removeEventListener('wheel', settle);
  };
  const land = () => {
    if (done) return;
    if (!swapped) {
      performSwap(LOCKED_FLATTEN);
      flushDraw();
    }
    settleLogical();
    clearRun();
    cleanup();
    args.onSettled?.();
    flushDraw();
  };
  const cancel = () => {
    if (done) return;
    if (args.holdPeakOnCancel()) {
      const tune: FlattenTuning = LOCKED_FLATTEN;
      applyPlotFrame(touchedPlot, { scaleY: tune.peakScale, opacity: tune.peakOpacity });
      applyAxisFrame(touchedAxis, axisLabelState({ phase: 'in', eased: 0 }, tune.blur));
    } else {
      clearRun();
    }
    cleanup();
  };
  const settle = () => land();
  container.addEventListener('pointerdown', settle);
  container.addEventListener('wheel', settle);

  const outMs = hasPriorBars ? FLATTEN_OUT_MS : 0;
  let progressMs = 0;
  let lastTick = performance.now();
  const step = () => {
    const now = performance.now();
    const dt = Math.min(64, Math.max(0, now - lastTick));
    lastTick = now;
    progressMs += dt * LOCKED_FLATTEN.speed;
    const state = outMs === 0
      ? (progressMs >= FLATTEN_IN_MS
        ? null
        : { phase: 'in' as const, eased: easeInOutCubic(progressMs / FLATTEN_IN_MS), raw: Math.min(1, progressMs / FLATTEN_IN_MS) })
      : swapZoomStep(progressMs, outMs, FLATTEN_IN_MS);
    if (state === null) {
      land();
      return;
    }
    applyState(state);
    if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(step);
    else timer = setTimeout(step, TICK_MS);
  };
  step();
  return { cancel, land };
}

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
  const settledOnceRef = useRef(false);
  const glideCancelRef = useRef<(() => void) | null>(null);
  const chartDisposedRef = useRef(false);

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
      // Keep price-axis double-click from silently turning autoScale (and the Y lock) back on.
      handleScale: { axisDoubleClickReset: { price: false, time: true } },
    });
    // Dev-only introspection handle for browser-console / e2e debugging.
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__plotterChart = chart;
    const applyScaleModes = () => {
      const logScale = useWorkspaceStore.getState().logScale;
      // Wick-to-wick fit: candles span ~90% of the pane height (library default
      // margins are 0.2/0.1, which wastes ~a third of the pane). Margins are
      // relative to the pane's height, so the fit holds as panes open/close and
      // the main pane resizes; timeframe swaps re-autoscale in runSwap.
      chart.priceScale('right', 0).applyOptions({ mode: logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal, scaleMargins: MAIN_SCALE_MARGINS });
      // Free Y panning requires autoScale off on the main price scale; the fitted range is captured below.
      chart.priceScale('right', 0).setAutoScale(false);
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
    // Separator rows are NOT pane rows, so pointerenter cannot fire for them;
    // the wave guard lives in syncPaneFocus (entry/keyboard-move only). No
    // per-pane leave: clearing hover mid-crossing would pulse the focused pane.
    const hoverHandlers = new WeakMap<HTMLElement, () => void>();
    const bindPaneHover = () => {
      surfaces.sync();
      for (const [index, pane] of chart.panes().entries()) {
        const element = typeof pane.getHTMLElement === 'function' ? pane.getHTMLElement() : null;
        if (element === null) continue;
        const existing = hoverHandlers.get(element);
        if (existing !== undefined) element.removeEventListener('pointerenter', existing);
        const enter = (): void => useWorkspaceStore.getState().setHoveredPane(index);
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
    // Two-beat flatten whenever candles are already on screen (timeframe or symbol
    // switch); on initial load / new instance with an empty chart, bloom straight
    // from the flattened peak so opening the app plays the same animation.
    // Only run the two-beat squash-out once a resting view has actually settled.
    // Before that (initial mount + async workspace hydration replacing the default
    // symbol), every load blooms straight from the flattened peak so opening a new
    // instance plays one clean bloom instead of squashing transient first-load bars.
    const hasPriorBars = settledOnceRef.current;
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
      const targetLogical = restingRange(loadedBars, container.clientWidth);
      const timeScale = chart.timeScale();
      const flushDraw = () => { chart.takeScreenshot(false, true); };
      setLoading(false);

      const runSwap = () => {
        // Auto-fit once for the new bars, then freeze the price range so dragging
        // anywhere on a pane pans both X and Y (TradingView-style camera).
        for (let i = 0; i < chart.panes().length; i++) chart.priceScale('right', i).setAutoScale(true);
        // A new data range can flip the log-scale formula category (sub-1 vs >= 1 prices).
        resetZoomCalibration(chart);
        series.applyOptions({ priceFormat });
        series.setData(loadedBars);
        // Hand the last close to the trade menu's price-dial fallback (never enters the store).
        const lastBar = loadedBars.at(-1);
        if (lastBar !== undefined) setLastChartPrice(lastBar.close);
        interactionRef.current?.setBars(loadedBars);
        syncIndicatorsRef.current();
        timeScale.setVisibleLogicalRange(targetLogical as never);
        flushDraw();
        for (let i = 0; i < chart.panes().length; i++) chart.priceScale('right', i).setAutoScale(false);
      };
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduceMotion) {
        runSwap();
        flushDraw();
        return;
      }

      const handle = startFlattenRun({
        chart,
        container,
        hasPriorBars,
        swap: runSwap,
        settleLogical: () => timeScale.setVisibleLogicalRange(targetLogical as never),
        holdPeakOnCancel: () => !settledOnceRef.current,
        onSettled: () => { settledOnceRef.current = true; },
      });
      glideCancelRef.current = handle.cancel;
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
