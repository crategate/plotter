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
import { indicatorColorsFor, paletteFor, type ChartPalette } from '../../theme/palettes';

type IndicatorSeries = ISeriesApi<'Line'> | ISeriesApi<'Histogram'>;
type IndicatorLineData = LineData<UTCTimestamp> | WhitespaceData<UTCTimestamp>;

const BASE_OPTIONS = {
  priceLineVisible: false,
  lastValueVisible: false,
  crosshairMarkerVisible: false,
} as const;

/** Resting share of the chart height each lower pane gets. */
const PANE_STRETCH = 0.65;
/** Panes grow in and collapse out from/to this sliver, so they animate instead of popping. */
const PANE_MIN_STRETCH = 0.01;
const PANE_ANIMATION_MS = 200;
const PANE_TICK_MS = 16;

/** A stretch-factor tween on one pane. `done` runs at the target; exit tweens use it to remove the pane. */
interface PaneTween {
  pane: IPaneApi<Time>;
  to: number;
  startedAt: number;
  timer: ReturnType<typeof setTimeout>;
  done: (() => void) | null;
}

function alignedData(bars: readonly Candle[], values: readonly (number | null)[]): IndicatorLineData[] {
  return bars.map((bar, index) => {
    const value = values[index];
    return value === null || value === undefined ? { time: bar.time } : { time: bar.time, value };
  });
}

/**
 * Owns every indicator series and lower pane. Rebuilding on a settings or data
 * change keeps pane indexes correct; no pointer interaction reaches this class.
 */
export class IndicatorManager {
  private series: IndicatorSeries[] = [];
  private palette: ChartPalette = paletteFor(undefined);
  /** Last rendered pane per lower-pane indicator, so transitions can animate in place. */
  private paneByKind = new Map<PaneIndicatorKind, IPaneApi<Time>>();
  /** Panes currently animating out; their indicator can be switched back on mid-collapse. */
  private exiting = new Map<PaneIndicatorKind, IPaneApi<Time>>();
  private tweens: PaneTween[] = [];

  constructor(private readonly chart: IChartApi) {}

  /** Retints every indicator line for `palette` on the next update(). */
  setTheme(palette: ChartPalette): void {
    this.palette = palette;
  }

  update(
    configs: readonly IndicatorConfig[],
    bars: readonly Candle[],
  ): void {
    const enabledKinds = PANE_INDICATORS
      .filter(({ kind }) => configs.find((candidate) => candidate.kind === kind)?.enabled === true)
      .map(({ kind }) => kind);

    // A pane mid-collapse whose indicator is switched back on is restored in place, not popped.
    const restored = new Map<PaneIndicatorKind, IPaneApi<Time>>();
    for (const kind of enabledKinds) {
      const pane = this.exiting.get(kind);
      if (pane !== undefined && this.chart.panes().includes(pane) && this.tweens.some((candidate) => candidate.pane === pane)) {
        this.stopTween(pane);
        restored.set(kind, pane);
      }
    }

    // Snap or finish every in-flight tween first, so pane indexes are stable for the rebuild.
    this.settle();
    this.clearSeries();
    const previous = [...this.paneByKind.entries()];
    this.paneByKind.clear();

    // Panes whose indicator just turned off stay put and collapse; everything else is rebuilt.
    const keep = new Set<IPaneApi<Time>>(restored.values());
    const dying: { kind: PaneIndicatorKind; pane: IPaneApi<Time> }[] = [];
    const candidates = new Map<IPaneApi<Time>, PaneIndicatorKind>();
    for (const [kind, pane] of [...previous, ...this.exiting]) candidates.set(pane, kind);
    for (const [pane, kind] of candidates) {
      if (restored.has(kind) || enabledKinds.includes(kind) || keep.has(pane) || !this.chart.panes().includes(pane)) continue;
      keep.add(pane);
      dying.push({ kind, pane });
    }
    this.exiting = new Map(dying.map((entry) => [entry.kind, entry.pane]));
    this.removePanes(keep);
    for (const { pane } of dying) {
      this.tweenPane(pane, PANE_MIN_STRETCH, () => {
        const index = this.chart.panes().indexOf(pane);
        if (index > 0) this.chart.removePane(index);
      });
    }

    if (bars.length === 0) return;
    const colors = indicatorColorsFor(this.palette);
    const maColor = (period: number): string => (period <= 21 ? colors.maFast : period <= 55 ? colors.maMid : colors.maSlow);

    for (const config of configs) {
      if (!config.enabled) continue;
      switch (config.kind) {
        case 'sma':
          this.line(0, `SMA ${config.period}`, alignedData(bars, calculateSma(bars, config.period)), maColor(config.period));
          break;
        case 'ema':
          this.line(0, `EMA ${config.period}`, alignedData(bars, calculateEma(bars, config.period)), colors.ema);
          break;
        case 'bollinger': {
          const values = calculateBollingerBands(bars, config.period, config.deviations);
          this.line(0, `BB basis ${config.period}`, alignedData(bars, values.middle), colors.bbBasis);
          this.line(0, 'BB upper', alignedData(bars, values.upper), colors.bbBand, 1);
          this.line(0, 'BB lower', alignedData(bars, values.lower), colors.bbBand, 1);
          break;
        }
      }
    }

    // Lower panes follow the fixed numbering in PANE_INDICATORS, so toggling
    // one on or off never reshuffles the pane beneath another indicator.
    for (const { kind } of PANE_INDICATORS) {
      const config = configs.find((candidate) => candidate.kind === kind);
      if (config === undefined || !config.enabled) continue;
      // A pane restored mid-animation keeps its slot; a fresh pane grows in from a sliver.
      const reused = restored.get(kind);
      const paneIndex = reused !== undefined && this.chart.panes().includes(reused)
        ? this.chart.panes().indexOf(reused)
        : this.addPane();
      const pane = this.chart.panes()[paneIndex] as IPaneApi<Time>;
      this.paneByKind.set(kind, pane);
      if (reused !== undefined) this.tweenPane(reused, PANE_STRETCH);
      switch (config.kind) {
        case 'rsi': {
          const series = this.line(paneIndex, `RSI ${config.period}`, alignedData(bars, calculateRsi(bars, config.period)), colors.rsi);
          series.createPriceLine({ price: 30, color: colors.guide, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
          series.createPriceLine({ price: 70, color: colors.guide, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
          break;
        }
        case 'macd': {
          const values = calculateMacd(bars, config.fastPeriod, config.slowPeriod, config.signalPeriod);
          const histogram = this.chart.addSeries(HistogramSeries, { ...BASE_OPTIONS, title: 'MACD histogram' }, paneIndex);
          histogram.setData(bars.map((bar, index) => {
            const value = values.histogram[index];
            return value === null || value === undefined
              ? { time: bar.time }
              : { time: bar.time, value, color: value >= 0 ? colors.histUp : colors.histDown };
          }));
          this.series.push(histogram);
          this.line(paneIndex, 'MACD', alignedData(bars, values.macd), colors.macd);
          this.line(paneIndex, 'Signal', alignedData(bars, values.signal), colors.signal);
          break;
        }
        case 'dmi': {
          const values = calculateDmi(bars, config.period);
          this.line(paneIndex, '+DI', alignedData(bars, values.plusDi), colors.diPlus);
          this.line(paneIndex, '-DI', alignedData(bars, values.minusDi), colors.diMinus);
          this.line(paneIndex, `ADX ${config.period}`, alignedData(bars, values.adx), colors.adx);
          break;
        }
        // relative_strength is shelved from the UI and never rendered.
      }
    }
  }

  dispose(): void {
    this.settle();
    this.paneByKind.clear();
    this.exiting.clear();
    this.clearSeries();
    this.removePanes(new Set());
  }

  private addPane(): number {
    const pane = this.chart.addPane();
    pane.setStretchFactor(PANE_MIN_STRETCH);
    this.tweenPane(pane, PANE_STRETCH);
    return this.chart.panes().length - 1;
  }

  /** Eases a pane's stretch factor to `to` with an ease-out curve, then runs `done`. */
  private tweenPane(pane: IPaneApi<Time>, to: number, done: (() => void) | null = null): void {
    this.stopTween(pane);
    const from = pane.getStretchFactor();
    if (from === to) {
      pane.setStretchFactor(to);
      done?.();
      return;
    }
    const startedAt = Date.now();
    const step = (): void => {
      const progress = Math.min(1, (Date.now() - startedAt) / PANE_ANIMATION_MS);
      const eased = 1 - (1 - progress) ** 3;
      pane.setStretchFactor(from + (to - from) * eased);
      if (progress >= 1) {
        this.stopTween(pane);
        done?.();
        return;
      }
      const tween = this.tweens.find((candidate) => candidate.pane === pane);
      if (tween !== undefined) tween.timer = setTimeout(step, PANE_TICK_MS);
    };
    this.tweens.push({ pane, to, startedAt, timer: setTimeout(step, PANE_TICK_MS), done });
  }

  private stopTween(pane: IPaneApi<Time>): void {
    const index = this.tweens.findIndex((candidate) => candidate.pane === pane);
    if (index !== -1) {
      clearTimeout(this.tweens[index]?.timer);
      this.tweens.splice(index, 1);
    }
  }

  /** Cancels every tween: panes snap to their target and pending pane removals run synchronously. */
  private settle(): void {
    const pending = [...this.tweens];
    this.tweens = [];
    for (const tween of pending) {
      clearTimeout(tween.timer);
      tween.pane.setStretchFactor(tween.to);
      tween.done?.();
    }
  }

  private line(
    pane: number,
    title: string,
    data: IndicatorLineData[],
    color: string,
    lineWidth: LineWidth = 2,
  ): ISeriesApi<'Line'> {
    const series = this.chart.addSeries(LineSeries, { ...BASE_OPTIONS, title, color, lineWidth }, pane);
    series.setData(data);
    this.series.push(series);
    return series;
  }

  private clearSeries(): void {
    for (const series of this.series) this.chart.removeSeries(series);
    this.series = [];
  }

  private removePanes(skip: ReadonlySet<IPaneApi<Time>>): void {
    for (let index = this.chart.panes().length - 1; index > 0; index--) {
      const pane = this.chart.panes()[index] as IPaneApi<Time>;
      if (!skip.has(pane)) this.chart.removePane(index);
    }
  }
}
