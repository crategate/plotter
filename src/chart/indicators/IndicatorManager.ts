import {
  HistogramSeries,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type LineWidth,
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
import { PANE_INDICATORS, type IndicatorConfig } from '../../types/indicator';
import type { Candle } from '../../types/market';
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

/**
 * Owns every indicator series and lower pane. Rebuilding on a settings or data
 * change keeps pane indexes correct; no pointer interaction reaches this class.
 */
export class IndicatorManager {
  private series: IndicatorSeries[] = [];
  private palette: ChartPalette = paletteFor(undefined);

  constructor(private readonly chart: IChartApi) {}

  /** Retints every indicator line for `palette` on the next update(). */
  setTheme(palette: ChartPalette): void {
    this.palette = palette;
  }

  update(
    configs: readonly IndicatorConfig[],
    bars: readonly Candle[],
  ): void {
    this.clear();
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
      switch (config.kind) {
        case 'rsi': {
          const pane = this.addPane();
          const series = this.line(pane, `RSI ${config.period}`, alignedData(bars, calculateRsi(bars, config.period)), colors.rsi);
          series.createPriceLine({ price: 30, color: colors.guide, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
          series.createPriceLine({ price: 70, color: colors.guide, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
          break;
        }
        case 'macd': {
          const pane = this.addPane();
          const values = calculateMacd(bars, config.fastPeriod, config.slowPeriod, config.signalPeriod);
          const histogram = this.chart.addSeries(HistogramSeries, { ...BASE_OPTIONS, title: 'MACD histogram' }, pane);
          histogram.setData(bars.map((bar, index) => {
            const value = values.histogram[index];
            return value === null || value === undefined
              ? { time: bar.time }
              : { time: bar.time, value, color: value >= 0 ? colors.histUp : colors.histDown };
          }));
          this.series.push(histogram);
          this.line(pane, 'MACD', alignedData(bars, values.macd), colors.macd);
          this.line(pane, 'Signal', alignedData(bars, values.signal), colors.signal);
          break;
        }
        case 'dmi': {
          const pane = this.addPane();
          const values = calculateDmi(bars, config.period);
          this.line(pane, '+DI', alignedData(bars, values.plusDi), colors.diPlus);
          this.line(pane, '-DI', alignedData(bars, values.minusDi), colors.diMinus);
          this.line(pane, `ADX ${config.period}`, alignedData(bars, values.adx), colors.adx);
          break;
        }
        // relative_strength is shelved from the UI and never rendered.
      }
    }
  }

  dispose(): void {
    this.clear();
  }

  private addPane(): number {
    this.chart.addPane().setStretchFactor(0.65);
    return this.chart.panes().length - 1;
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

  private clear(): void {
    for (const series of this.series) this.chart.removeSeries(series);
    this.series = [];
    for (let index = this.chart.panes().length - 1; index > 0; index--) this.chart.removePane(index);
  }
}
