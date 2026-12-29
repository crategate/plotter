import {
  HistogramSeries,
  LineSeries,
  type IChartApi,
  type IPaneApi,
  type ISeriesApi,
  type LineData,
  type LineWidth,
  type Time,
  type UTCTimestamp,
  type WhitespaceData,
} from 'lightweight-charts';
import {
  calculateBollingerBands,
  calculateDmi,
  calculateEma,
  calculateMacd,
  calculateRsi,
  calculateSma,
} from '../../indicators';
import { PANE_INDICATORS, type IndicatorConfig, type PaneIndicatorKind } from '../../types/indicator';
import type { Candle } from '../../types/market';
import { IndicatorLegend, type LegendLine } from '../IndicatorLegend';
import { indicatorColorsFor, paletteFor, type ChartPalette } from '../../theme/palettes';

type IndicatorSeries = ISeriesApi<'Line'> | ISeriesApi<'Histogram'>;
type IndicatorLineData = LineData<UTCTimestamp> | WhitespaceData<UTCTimestamp>;

const BASE_OPTIONS = {
  priceLineVisible: false,
  lastValueVisible: false,
  crosshairMarkerVisible: false,
} as const;

function alignedData(bars: readonly Candle[], values: readonly (number | null)[]): IndicatorLineData[] {
  return bars.map((bar, index) => {
    const value = values[index];
    return value === null || value === undefined ? { time: bar.time } : { time: bar.time, value };
  });
}

/** Resting share of the chart height each lower pane gets. */
const PANE_STRETCH = 0.65;
/** Panes grow in and collapse out from/to this sliver, so they animate instead of popping. */
const PANE_MIN_STRETCH = 0.01;
const PANE_ANIMATION_MS = 200;
/** Fallback frame step for environments without requestAnimationFrame (Node tests). */
const PANE_TICK_MS = 16;

/** A stretch-factor tween on one pane. `done` runs at the target; exit tweens use it to remove the pane. */
interface PaneTween {
  pane: IPaneApi<Time>;
  to: number;
  startedAt: number;
  timer: number;
  raf: boolean;
  done: (() => void) | null;
}

/** One rendered indicator series and the pane element it lives on. */
interface SeriesEntry {
  series: IndicatorSeries;
  pane: IPaneApi<Time>;
}

/**
 * Owns every indicator series and lower pane. Rebuilding series on a settings
 * or data change keeps content correct; pane elements are reused across
 * updates so toggles animate as a single motion (one pane's height changes,
 * siblings follow in step) instead of tearing down and re-creating layout.
 * No pointer interaction reaches this class.
 */
export class IndicatorManager {
  private entries: SeriesEntry[] = [];
  private palette: ChartPalette = paletteFor(undefined);
  /** Rendered pane per lower-pane indicator, so updates reuse pane elements in place. */
  private paneByKind = new Map<PaneIndicatorKind, IPaneApi<Time>>();
  /** Panes currently animating out; their indicator can be switched back on mid-collapse. */
  private exiting = new Map<PaneIndicatorKind, IPaneApi<Time>>();
  private tweens: PaneTween[] = [];
  /** The first update places panes at full size; only later toggles animate. */
  private hasRendered = false;
  /** Left-edge on-line value badges; inert until a container is attached. */
  private readonly legend = new IndicatorLegend();
  private legendUnsubscribe: (() => void) | null = null;
  private focusedPane: number | null = null;

  constructor(private readonly chart: IChartApi) {}

  /** Binds the left-edge legend to the chart container (no-op without a DOM). */
  attachLegend(container: HTMLElement): void {
    this.legend.attach(container);
    const timeScale = typeof this.chart.timeScale === 'function' ? this.chart.timeScale() : null;
    if (timeScale !== null && typeof timeScale.subscribeVisibleLogicalRangeChange === 'function') {
      const onRange = () => this.refreshLegend();
      timeScale.subscribeVisibleLogicalRangeChange(onRange);
      this.legendUnsubscribe = () => timeScale.unsubscribeVisibleLogicalRangeChange(onRange);
    }
  }

  /** Re-reads edge values and repositions west labels on their lines (called per frame during swaps). */
  refreshLegend(): void {
    const timeScale = typeof this.chart.timeScale === 'function' ? this.chart.timeScale() : null;
    const range = timeScale !== null && typeof timeScale.getVisibleLogicalRange === 'function' ? timeScale.getVisibleLogicalRange() : null;
    this.legend.updatePositions(range !== null ? Number(range.from) : undefined);
  }

  /** Moves the focus border on the legend to `paneIndex` (null clears). */
  setFocusedPane(paneIndex: number | null): void {
    if (this.focusedPane === paneIndex) return;
    this.focusedPane = paneIndex;
    this.legend.highlight(paneIndex, this.palette.accent);
  }

  /** Retints every indicator line for `palette` on the next update(). */
  setTheme(palette: ChartPalette): void {
    this.palette = palette;
    this.legend.highlight(this.focusedPane, palette.accent);
  }

  update(
    configs: readonly IndicatorConfig[],
    bars: readonly Candle[],
  ): void {
    const enabledKinds = PANE_INDICATORS
      .filter(({ kind }) => configs.find((candidate) => candidate.kind === kind)?.enabled === true)
      .map(({ kind }) => kind);
    const firstRender = !this.hasRendered;

    // Enabled indicators whose pane already exists keep that pane element —
    // stable siblings must never be torn down and re-appended (visible jump).
    const reuse = new Map<PaneIndicatorKind, IPaneApi<Time>>();
    const restored = new Set<IPaneApi<Time>>();
    for (const kind of enabledKinds) {
      const pane = this.paneByKind.get(kind) ?? this.exiting.get(kind);
      if (pane === undefined || !this.chart.panes().includes(pane)) continue;
      if (this.exiting.get(kind) === pane) {
        this.stopTween(pane); // mid-collapse: grow it back from where it is
        restored.add(pane);
      }
      reuse.set(kind, pane);
    }

    // Snap or finish every in-flight tween first, so pane indexes are stable.
    this.settle();
    const previous = [...this.paneByKind.entries()];
    this.paneByKind = new Map(reuse);

    // Panes whose indicator just turned off stay put and collapse; the shrink
    // pulls the surviving panes up in step — the only motion on screen.
    const dying: { kind: PaneIndicatorKind; pane: IPaneApi<Time> }[] = [];
    const seen = new Set<IPaneApi<Time>>();
    const keepPanes = new Set<IPaneApi<Time>>([this.mainPane(), ...reuse.values()]);
    for (const [kind, pane] of [...previous, ...this.exiting]) {
      if (reuse.has(kind) || seen.has(pane)) continue;
      seen.add(pane);
      if (!this.chart.panes().includes(pane)) continue;
      dying.push({ kind, pane });
      keepPanes.add(pane);
    }
    this.exiting = new Map(dying.map((entry) => [entry.kind, entry.pane]));
    // Series on collapsing panes ride the collapse down and go with the pane;
    // everything else is recreated so content always matches the configs.
    this.clearSeriesExcept(new Set(dying.map((entry) => entry.pane)));
    for (const [kind, pane] of reuse) {
      if (this.exiting.get(kind) === pane) this.clearSeriesFor(pane); // restored mid-collapse
    }
    this.removePanes(keepPanes);

    if (bars.length === 0) {
      this.clearSeriesExcept(new Set());
      this.removePanes(new Set());
      this.paneByKind.clear();
      this.exiting.clear();
      this.legend.set([], 0);
      this.hasRendered = true;
      return;
    }

    const colors = indicatorColorsFor(this.palette);
    const maColor = (period: number): string => (period <= 21 ? colors.maFast : period <= 55 ? colors.maMid : colors.maSlow);

    // Left-edge west labels: one badge per series, placed on its line at the left edge.
    const legendPanes = new Map<number, { pane: IPaneApi<Time>; lines: LegendLine[] }>();
    const leftLogical = (() => {
      const timeScale = typeof this.chart.timeScale === 'function' ? this.chart.timeScale() : null;
      const range = timeScale !== null && typeof timeScale.getVisibleLogicalRange === 'function' ? timeScale.getVisibleLogicalRange() : null;
      return range !== null ? Number(range.from) : bars.length - 1;
    })();
    const legendLine = (pane: IPaneApi<Time>, series: LegendLine['series'], values: readonly (number | null)[], color: string): void => {
      if (values.length === 0) return;
      const paneIndex = pane.paneIndex();
      const entry = legendPanes.get(paneIndex) ?? { pane, lines: [] };
      entry.lines.push({ series, values, color });
      legendPanes.set(paneIndex, entry);
    };


    for (const config of configs) {
      if (!config.enabled) continue;
      switch (config.kind) {
        case 'sma': {
          const values = calculateSma(bars, config.period);
          const series = this.line(this.mainPane(), 0, alignedData(bars, values), maColor(config.period));
          legendLine(this.mainPane(), series, values, maColor(config.period));
          break;
        }
        case 'ema': {
          const values = calculateEma(bars, config.period);
          const series = this.line(this.mainPane(), 0, alignedData(bars, values), colors.ema);
          legendLine(this.mainPane(), series, values, colors.ema);
          break;
        }
        case 'bollinger': {
          const values = calculateBollingerBands(bars, config.period, config.deviations);
          const basisSeries = this.line(this.mainPane(), 0, alignedData(bars, values.middle), colors.bbBasis);
          const upperSeries = this.line(this.mainPane(), 0, alignedData(bars, values.upper), colors.bbBand, 1);
          const lowerSeries = this.line(this.mainPane(), 0, alignedData(bars, values.lower), colors.bbBand, 1);
          legendLine(this.mainPane(), upperSeries, values.upper, colors.bbBand);
          legendLine(this.mainPane(), basisSeries, values.middle, colors.bbBasis);
          legendLine(this.mainPane(), lowerSeries, values.lower, colors.bbBand);
          break;
        }
      }
    }

    // Geometry pass: reuse panes in place, create missing ones as slivers.
    // preserveEmptyPane is critical: series recreation empties stable panes
    // for a few statements, and the library silently prunes empty panes on
    // relayout, which invalidates every cached pane reference.
    const added: IPaneApi<Time>[] = [];
    for (const { kind } of PANE_INDICATORS) {
      const config = configs.find((candidate) => candidate.kind === kind);
      if (config === undefined || !config.enabled) continue;
      if (reuse.has(kind)) continue;
      const pane = this.chart.addPane(true);
      pane.setStretchFactor(firstRender ? PANE_STRETCH : PANE_MIN_STRETCH);
      added.push(pane);
      this.paneByKind.set(kind, pane);
    }
    const desiredOrder = this.desiredPaneOrder();
    // Order pass, after series exist (empty panes cannot be moved safely):
    // new panes slide into the fixed PANE_INDICATORS slot while still slivers —
    // moving a grown pane would make siblings jump. The target must account
    // for dying panes interleaved above, so place after the last preceding pane.
    for (const pane of added) {
      const target = desiredOrder.indexOf(pane);
      if (target <= 0) continue;
      const preceding = desiredOrder.slice(0, target);
      const desiredIndex = Math.max(...preceding.map((candidate) => candidate.paneIndex()), 0) + 1;
      if (pane.paneIndex() !== desiredIndex) pane.moveTo(desiredIndex);
    }

    // Grow pass: new panes rise from a sliver to full size, and restored panes
    // continue from wherever their interrupted collapse left them.
    if (!firstRender) {
      for (const pane of added) this.tweenPane(pane, PANE_STRETCH);
      for (const pane of restored) this.tweenPane(pane, PANE_STRETCH);
    }

    // Series pass: panes are non-empty after this, so they are stable to move.
    for (const { kind } of PANE_INDICATORS) {
      const config = configs.find((candidate) => candidate.kind === kind);
      if (config === undefined || !config.enabled) continue;
      const pane = this.paneByKind.get(kind);
      if (pane === undefined || pane.paneIndex() < 0) continue; // never reference a pruned pane
      const paneIndex = pane.paneIndex();
      switch (config.kind) {
        case 'rsi': {
          const values = calculateRsi(bars, config.period);
          const series = this.line(pane, paneIndex, alignedData(bars, values), colors.rsi);
          legendLine(pane, series, values, colors.rsi);
          series.createPriceLine({ price: 30, color: colors.guide, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
          series.createPriceLine({ price: 70, color: colors.guide, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
          break;
        }
        case 'macd': {
          const values = calculateMacd(bars, config.fastPeriod, config.slowPeriod, config.signalPeriod);
          const histogram = this.chart.addSeries(HistogramSeries, { ...BASE_OPTIONS }, paneIndex);
          histogram.setData(bars.map((bar, index) => {
            const value = values.histogram[index];
            return value === null || value === undefined
              ? { time: bar.time }
              : { time: bar.time, value, color: value >= 0 ? colors.histUp : colors.histDown };
          }));
          this.entries.push({ series: histogram, pane });
          const macdSeries = this.line(pane, paneIndex, alignedData(bars, values.macd), colors.macd);
          const signalSeries = this.line(pane, paneIndex, alignedData(bars, values.signal), colors.signal);
          legendLine(pane, histogram, values.histogram, colors.macd);
          legendLine(pane, macdSeries, values.macd, colors.macd);
          legendLine(pane, signalSeries, values.signal, colors.signal);
          break;
        }
        case 'dmi': {
          const values = calculateDmi(bars, config.period);
          const plusSeries = this.line(pane, paneIndex, alignedData(bars, values.plusDi), colors.diPlus);
          const minusSeries = this.line(pane, paneIndex, alignedData(bars, values.minusDi), colors.diMinus);
          const adxSeries = this.line(pane, paneIndex, alignedData(bars, values.adx), colors.adx);
          legendLine(pane, adxSeries, values.adx, colors.adx);
          legendLine(pane, plusSeries, values.plusDi, colors.diPlus);
          legendLine(pane, minusSeries, values.minusDi, colors.diMinus);
          break;
        }
        // relative_strength is shelved from the UI and never rendered.
      }
    }

    // Collapse pass: dying panes shrink in place; removal happens at zero.
    for (const { pane } of dying) {
      this.tweenPane(pane, PANE_MIN_STRETCH, () => {
        this.clearSeriesFor(pane);
        const index = this.chart.panes().indexOf(pane);
        if (index > 0) this.chart.removePane(index);
      });
    }

    // Legend: last values per pane, positioned by each pane's live element.
    this.legend.set(
      [...legendPanes.values()]
        .map((group) => {
          const paneIndex = group.pane.paneIndex();
          const element = typeof group.pane.getHTMLElement === 'function' ? group.pane.getHTMLElement() : null;
          return { paneIndex, lines: group.lines, element };
        })
        .sort((a, b) => a.paneIndex - b.paneIndex),
      leftLogical,
    );
    this.legend.highlight(this.focusedPane, this.palette.accent);

    this.hasRendered = true;
  }

  dispose(): void {
    this.settle();
    this.legendUnsubscribe?.();
    this.legendUnsubscribe = null;
    this.paneByKind.clear();
    this.exiting.clear();
    this.clearSeriesExcept(new Set());
    this.removePanes(new Set());
    this.legend.dispose();
  }

  private mainPane(): IPaneApi<Time> {
    return this.chart.panes()[0] as IPaneApi<Time>;
  }

  /** Pane 0 followed by every enabled indicator's pane in the fixed order. */
  private desiredPaneOrder(): IPaneApi<Time>[] {
    const order = [this.mainPane()];
    for (const { kind } of PANE_INDICATORS) {
      const pane = this.paneByKind.get(kind);
      if (pane !== undefined) order.push(pane);
    }
    return order;
  }

  /** Eases a pane's stretch factor to `to` with an ease-out curve, then runs `done`. */
  private tweenPane(pane: IPaneApi<Time>, to: number, done: (() => void) | null = null): void {
    this.stopTween(pane);
    const from = pane.getStretchFactor();
    if (from === to || this.reduceMotion()) {
      pane.setStretchFactor(to);
      done?.();
      return;
    }
    const startedAt = Date.now();
    const step = (): void => {
      const progress = Math.min(1, (Date.now() - startedAt) / PANE_ANIMATION_MS);
      // Ease-in-out: no first-frame burst, symmetric settle.
      const eased = progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
      pane.setStretchFactor(from + (to - from) * eased);
      if (progress >= 1) {
        this.stopTween(pane);
        done?.();
        return;
      }
      const tween = this.tweens.find((candidate) => candidate.pane === pane);
      if (tween !== undefined) {
        tween.raf = typeof requestAnimationFrame === 'function';
        tween.timer = tween.raf ? requestAnimationFrame(() => step()) : (setTimeout(step, PANE_TICK_MS) as unknown as number);
      }
    };
    const raf = typeof requestAnimationFrame === 'function';
    this.tweens.push({ pane, to, startedAt, timer: raf ? requestAnimationFrame(() => step()) : (setTimeout(step, PANE_TICK_MS) as unknown as number), raf, done });
  }

  private stopTween(pane: IPaneApi<Time>): void {
    const index = this.tweens.findIndex((candidate) => candidate.pane === pane);
    if (index !== -1) {
      const tween = this.tweens[index] as PaneTween;
      if (tween.raf) cancelAnimationFrame(tween.timer);
      else clearTimeout(tween.timer);
      this.tweens.splice(index, 1);
    }
  }

  /** Cancels every tween: panes snap to their target and pending pane removals run synchronously. */
  private settle(): void {
    const pending = [...this.tweens];
    this.tweens = [];
    for (const tween of pending) {
      if (tween.raf) cancelAnimationFrame(tween.timer);
      else clearTimeout(tween.timer);
      tween.pane.setStretchFactor(tween.to);
      tween.done?.();
    }
  }

  private reduceMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private line(
    pane: IPaneApi<Time>,
    paneIndex: number,
    data: IndicatorLineData[],
    color: string,
    lineWidth: LineWidth = 1,
  ): ISeriesApi<'Line'> {
    // No series title: values live on the left-edge legend instead.
    const series = this.chart.addSeries(LineSeries, { ...BASE_OPTIONS, color, lineWidth }, paneIndex);
    series.setData(data);
    this.entries.push({ series, pane });
    return series;
  }

  private clearSeriesExcept(keep: ReadonlySet<IPaneApi<Time>>): void {
    const survivors: SeriesEntry[] = [];
    for (const entry of this.entries) {
      if (keep.has(entry.pane)) survivors.push(entry);
      else this.chart.removeSeries(entry.series);
    }
    this.entries = survivors;
  }

  private clearSeriesFor(pane: IPaneApi<Time>): void {
    const survivors: SeriesEntry[] = [];
    for (const entry of this.entries) {
      if (entry.pane === pane) this.chart.removeSeries(entry.series);
      else survivors.push(entry);
    }
    this.entries = survivors;
  }

  private removePanes(skip: ReadonlySet<IPaneApi<Time>>): void {
    for (let index = this.chart.panes().length - 1; index > 0; index--) {
      const pane = this.chart.panes()[index] as IPaneApi<Time>;
      if (!skip.has(pane)) this.chart.removePane(index);
    }
  }
}