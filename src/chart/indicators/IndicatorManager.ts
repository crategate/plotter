import {
  HistogramSeries,
  LineSeries,
  type IChartApi,
  type IPaneApi,
  type IPriceLine,
  type ISeriesApi,
  type LineData,
  type LineWidth,
  PriceScaleMode,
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
import { MOTION } from '../motion';
import type { Candle } from '../../types/market';
import { indicatorColorsFor, paletteFor, type ChartPalette } from '../../theme/palettes';

type IndicatorColors = ReturnType<typeof indicatorColorsFor>;

type IndicatorSeries = ISeriesApi<'Line'> | ISeriesApi<'Histogram'>;
type IndicatorLineData = LineData<UTCTimestamp> | WhitespaceData<UTCTimestamp>;

const BASE_OPTIONS = {
  priceLineVisible: false,
  lastValueVisible: false,
  crosshairMarkerVisible: false,
} as const;

/** Library-default margins (top 0.2 / bottom 0.1) re-asserted on lower panes so they never inherit the main pane's tight wick fit. */
const PANE_SCALE_MARGINS = { top: 0.2, bottom: 0.1 } as const;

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

/** One rendered indicator series, the pane it lives on, and its in-place color retint. */
interface SeriesEntry {
  series: IndicatorSeries;
  pane: IPaneApi<Time>;
  retint: (colors: IndicatorColors) => void;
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
  constructor(private readonly chart: IChartApi) {}

  /** Retints live series and guide lines in place — never rebuilds series or panes. */
  setTheme(palette: ChartPalette): void {
    this.palette = palette;
    const colors = indicatorColorsFor(palette);
    for (const entry of this.entries) entry.retint(colors);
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
    this.removePanes(keepPanes);

    if (bars.length === 0) {
      this.clearSeriesExcept(new Set());
      this.removePanes(new Set());
      this.paneByKind.clear();
      this.exiting.clear();
      this.hasRendered = true;
      return;
    }

    const colors = indicatorColorsFor(this.palette);
    const maColor = (period: number): ((c: IndicatorColors) => string) =>
      (c) => (period <= 21 ? c.maFast : period <= 55 ? c.maMid : c.maSlow);

    for (const config of configs) {
      if (!config.enabled) continue;
      switch (config.kind) {
        case 'sma':
          this.line(this.mainPane(), 0, alignedData(bars, calculateSma(bars, config.period)), maColor(config.period));
          break;
        case 'ema':
          this.line(this.mainPane(), 0, alignedData(bars, calculateEma(bars, config.period)), (c) => c.ema);
          break;
        case 'bollinger': {
          const values = calculateBollingerBands(bars, config.period, config.deviations);
          this.line(this.mainPane(), 0, alignedData(bars, values.middle), (c) => c.bbBasis);
          this.line(this.mainPane(), 0, alignedData(bars, values.upper), (c) => c.bbBand, 1);
          this.line(this.mainPane(), 0, alignedData(bars, values.lower), (c) => c.bbBand, 1);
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
      // Metric panes (RSI, MACD, DMI/ADX) are always linear and always autoscaled.
      // autoScale must be re-asserted explicitly: applying options to any pane's
      // `right` scale also writes them into the chart's global rightPriceScale
      // options (library merges them there), so new panes are BORN with the main
      // pane's autoScale:false. A pane born autoscale-off loses its one-shot
      // creation autoscale when moveTo reorders it before its series attach,
      // leaving a null price range — the blank-pane-with-no-axis bug.
      if (typeof this.chart.priceScale === 'function') {
        const scale = this.chart.priceScale('right', paneIndex);
        if (scale !== undefined && typeof scale.applyOptions === 'function') {
          // Re-assert margins too: the main pane's tight fit is applied via the
          // chart-global rightPriceScale options, and without this every lower
          // pane would inherit wick-fit margins meant for candles only.
          scale.applyOptions({ mode: PriceScaleMode.Normal, autoScale: true, scaleMargins: PANE_SCALE_MARGINS });
        }
      }
      switch (config.kind) {
        case 'rsi': {
          const values = calculateRsi(bars, config.period);
          this.line(pane, paneIndex, alignedData(bars, values), (c) => c.rsi, 1, [30, 70]);
          break;
        }
        case 'macd': {
          const values = calculateMacd(bars, config.fastPeriod, config.slowPeriod, config.signalPeriod);
          const histogram = this.chart.addSeries(HistogramSeries, { ...BASE_OPTIONS }, paneIndex);
          const histData = (c: IndicatorColors) => bars.map((bar, index) => {
            const value = values.histogram[index];
            return value === null || value === undefined
              ? { time: bar.time }
              : { time: bar.time, value, color: value >= 0 ? c.histUp : c.histDown };
          });
          histogram.setData(histData(colors));
          this.entries.push({ series: histogram, pane, retint: (c) => histogram.setData(histData(c)) });
          this.line(pane, paneIndex, alignedData(bars, values.macd), (c) => c.macd);
          this.line(pane, paneIndex, alignedData(bars, values.signal), (c) => c.signal);
          break;
        }
        case 'dmi': {
          const values = calculateDmi(bars, config.period);
          this.line(pane, paneIndex, alignedData(bars, values.plusDi), (c) => c.diPlus);
          this.line(pane, paneIndex, alignedData(bars, values.minusDi), (c) => c.diMinus);
          this.line(pane, paneIndex, alignedData(bars, values.adx), (c) => c.adx);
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

    this.hasRendered = true;
  }

  dispose(): void {
    this.settle();
    this.paneByKind.clear();
    this.exiting.clear();
    this.clearSeriesExcept(new Set());
    this.removePanes(new Set());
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
      // Directional physics: opening surges off the sliver and feathers out;
      // closing gathers slow, squeezes briskly, then parks at the sliver.
      const curve = to > from ? MOTION.snap : MOTION.surgePark;
      const eased = curve.ease(progress);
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
    pick: (colors: IndicatorColors) => string,
    lineWidth: LineWidth = 1,
    guidePrices: readonly number[] = [],
  ): ISeriesApi<'Line'> {
    const paletteColors = indicatorColorsFor(this.palette);
    // Clean lines only: no series title, no last-value price tags.
    const series = this.chart.addSeries(LineSeries, { ...BASE_OPTIONS, color: pick(paletteColors), lineWidth }, paneIndex);
    series.setData(data);
    const guides: IPriceLine[] = guidePrices.map((price) =>
      series.createPriceLine({ price, color: paletteColors.guide, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' }));
    this.entries.push({
      series,
      pane,
      retint: (c) => {
        series.applyOptions({ color: pick(c) });
        for (const guide of guides) guide.applyOptions({ color: c.guide });
      },
    });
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