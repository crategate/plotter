import { PriceScaleMode, type IChartApi, type IPriceScaleApi, type IRange } from 'lightweight-charts';

export function zoomRangeAround(range: IRange<number>, anchorRatio: number, deltaY: number): IRange<number> {
  const span = range.to - range.from;
  if (!(span > 0) || !Number.isFinite(span)) return range;
  const rawRatio = Math.min(1, Math.max(0, anchorRatio));
  const ratio = Number.isFinite(rawRatio) ? rawRatio : 0.5;
  const anchor = range.to - span * ratio;
  const factor = Math.min(10, Math.max(0.1, Math.exp(deltaY * 0.0015)));
  const minimumSpan = Math.max(Math.abs(anchor) * 1e-8, 1e-10);
  const appliedFactor = Math.max(Number.isFinite(factor) ? factor : 1, minimumSpan / span);
  return {
    from: anchor - (anchor - range.from) * appliedFactor,
    to: anchor + (range.to - anchor) * appliedFactor,
  };
}

/**
 * lightweight-charts' price-scale API is asymmetric on logarithmic scales
 * (verified in the 5.3.0 source): `getVisibleRange()` converts the stored
 * log-domain range into real prices, but `setVisibleRange()` stores its
 * argument raw. Feeding it real prices displays 10^price — the whole chart
 * collapses into nothing. The stored value for a displayed price `p` is
 * always `log10((p + offC) / u)` where `fromLog(s) = u * 10^s - offC`; one
 * decade-spaced probe solves `u`/`offC` exactly for ANY lwc log formula
 * (`getVisibleRange` reads the model synchronously, so probing never paints).
 */
interface ZoomCalibration {
  u: number;
  offC: number;
}

/** defLogFormula-derived defaults (logicalOffset 4, coordOffset 1e-4), used only if a probe fails. */
const DEF_CAL: ZoomCalibration = { u: 1e-4, offC: 1e-4 };

const calibrations = new WeakMap<IChartApi, Map<number, ZoomCalibration>>();

/** Drops cached stored↔displayed calibration — call when a chart's data range changes (symbol/timeframe swap). */
export function resetZoomCalibration(chart: IChartApi): void {
  calibrations.delete(chart);
}

function calibrationFor(chart: IChartApi, paneIndex: number, scale: IPriceScaleApi, want: number): ZoomCalibration {
  let perChart = calibrations.get(chart);
  const hit = perChart?.get(paneIndex);
  if (hit !== undefined) return hit;
  const guess = Math.log10(Math.max(Math.abs(want), 1e-300)) + 4;
  // One probe answers both calibration points: endpoints convert independently.
  const s1 = guess - 1;
  const s2 = guess + 1;
  scale.setVisibleRange({ from: s1, to: s2 });
  const q = scale.getVisibleRange();
  let cal = DEF_CAL;
  if (q !== null && Number.isFinite(q.from) && Number.isFinite(q.to) && q.to !== q.from) {
    const u = (q.to - q.from) / (10 ** s2 - 10 ** s1);
    const offC = u * 10 ** s1 - q.from;
    if (Number.isFinite(u) && Number.isFinite(offC) && u > 0) cal = { u, offC };
  }
  if (perChart === undefined) {
    perChart = new Map();
    calibrations.set(chart, perChart);
  }
  perChart.set(paneIndex, cal);
  return cal;
}

/** Stored-domain value whose DISPLAYED value equals `want` (identity on linear scales). Log scales only carry positive prices. */
function displayedToStored(chart: IChartApi, paneIndex: number, scale: IPriceScaleApi, want: number): number {
  if (scale.options().mode !== PriceScaleMode.Logarithmic) return want;
  const { u, offC } = calibrationFor(chart, paneIndex, scale, want);
  return Math.log10(Math.max(want + offC, 1e-300) / u);
}

/**
 * Sets a price scale's displayed range to real prices, correcting for the
 * log-domain asymmetry above. Applies the range, then guards against formula
 * drift (e.g. a symbol swap into a sub-1 price range) by checking the applied
 * span and recalibrating once if it landed orders of magnitude away.
 */
export function setDisplayedRange(chart: IChartApi, paneIndex: number, scale: IPriceScaleApi, target: IRange<number>): void {
  const apply = () => scale.setVisibleRange({
    from: displayedToStored(chart, paneIndex, scale, target.from),
    to: displayedToStored(chart, paneIndex, scale, target.to),
  });
  apply();
  const back = scale.getVisibleRange();
  if (back === null) return;
  const targetSpan = target.to - target.from;
  const backSpan = back.to - back.from;
  const sane = targetSpan > 0 ? backSpan / targetSpan : 1;
  if (!(sane > 0.2 && sane < 5)) {
    calibrations.get(chart)?.delete(paneIndex);
    apply();
  }
}

/** Shift+wheel vertically zooms only the pane under the cursor. Other wheel events keep Lightweight Charts' horizontal behavior. */
export class VerticalZoomController {
  constructor(private readonly container: HTMLElement, private readonly chart: IChartApi) {}

  attach(): void {
    this.container.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
  }

  dispose(): void {
    this.container.removeEventListener('wheel', this.onWheel, { capture: true });
  }

  private onWheel = (event: WheelEvent): void => {
    if (!event.shiftKey) return;
    const panes = this.chart.panes();
    const paneIndex = panes.findIndex((pane, index) => {
      const rect = pane.getHTMLElement()?.getBoundingClientRect();
      const axisWidth = this.chart.priceScale('right', index).width();
      return rect !== undefined && event.clientX >= rect.left && event.clientX <= rect.right + axisWidth && event.clientY >= rect.top && event.clientY <= rect.bottom;
    });
    if (paneIndex < 0) return;

    event.preventDefault();
    event.stopPropagation();
    const pane = panes[paneIndex];
    const rect = pane.getHTMLElement()?.getBoundingClientRect();
    const priceScale = this.chart.priceScale('right', paneIndex);
    const range = priceScale.getVisibleRange();
    if (rect === undefined || range === null) return;
    const unit = event.deltaMode === 1 ? 16 : 1;
    const delta = (event.deltaY || event.deltaX) * unit;
    priceScale.setAutoScale(false);
    setDisplayedRange(this.chart, paneIndex, priceScale, zoomRangeAround(range, (event.clientY - rect.top) / rect.height, delta));
  };
}
