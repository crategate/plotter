import type { IChartApi, IRange } from 'lightweight-charts';

export function zoomRangeAround(range: IRange<number>, anchorRatio: number, deltaY: number): IRange<number> {
  const span = range.to - range.from;
  if (!(span > 0) || !Number.isFinite(span)) return range;
  const ratio = Math.min(1, Math.max(0, anchorRatio));
  const anchor = range.to - span * ratio;
  const factor = Math.min(10, Math.max(0.1, Math.exp(deltaY * 0.0015)));
  const minimumSpan = Math.max(Math.abs(anchor) * 1e-8, 1e-10);
  const appliedFactor = Math.max(factor, minimumSpan / span);
  return {
    from: anchor - (anchor - range.from) * appliedFactor,
    to: anchor + (range.to - anchor) * appliedFactor,
  };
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
    priceScale.setVisibleRange(zoomRangeAround(range, (event.clientY - rect.top) / rect.height, delta));
  };
}
