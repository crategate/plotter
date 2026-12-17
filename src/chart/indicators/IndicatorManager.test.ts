import { describe, expect, it, vi } from 'vitest';
import type { IChartApi, UTCTimestamp } from 'lightweight-charts';
import { IndicatorManager } from './IndicatorManager';
import { DEFAULT_INDICATORS } from '../../types/indicator';
import type { Candle } from '../../types/market';

function chartFake() {
  const added: { pane: number; setData: ReturnType<typeof vi.fn>; createPriceLine: ReturnType<typeof vi.fn> }[] = [];
  const removed: unknown[] = [];
  const panes = [{}];
  const chart = {
    addSeries: vi.fn((_definition: unknown, _options: unknown, pane = 0) => {
      const series = { setData: vi.fn(), createPriceLine: vi.fn() };
      added.push({ pane, ...series });
      return series;
    }),
    removeSeries: vi.fn((series: unknown) => removed.push(series)),
    addPane: vi.fn(() => {
      const pane = { setStretchFactor: vi.fn() };
      panes.push(pane);
      return pane;
    }),
    panes: vi.fn(() => panes),
    removePane: vi.fn((index: number) => { panes.splice(index, 1); }),
  };
  return { chart: chart as unknown as IChartApi, added, removed, panes };
}

const bars: Candle[] = Array.from({ length: 300 }, (_, index) => ({
  time: (1700000000 + index * 3600) as UTCTimestamp,
  open: 100 + index,
  high: 102 + index,
  low: 99 + index,
  close: 101 + index,
}));

describe('IndicatorManager', () => {
  it('creates overlays and lower panes, then cleans every resource up on rebuild', () => {
    const fake = chartFake();
    const manager = new IndicatorManager(fake.chart);
    const configs = DEFAULT_INDICATORS.map((indicator) => ({ ...indicator, enabled: true }));
    manager.update(configs, bars, { SPY: bars });

    expect(fake.added).toHaveLength(15);
    expect(fake.panes).toHaveLength(5);
    expect(fake.added.filter((series) => series.pane === 0)).toHaveLength(7);
    expect(fake.added[0]?.setData.mock.calls[0]?.[0][0]).toEqual({ time: bars[0].time });

    manager.update(configs, bars, { SPY: bars });
    expect(fake.removed).toHaveLength(15);
    expect(fake.panes).toHaveLength(5);
    manager.dispose();
    expect(fake.removed).toHaveLength(30);
    expect(fake.panes).toHaveLength(1);
  });

  it('skips disabled indicators and an RS pane whose benchmark is unavailable', () => {
    const fake = chartFake();
    const manager = new IndicatorManager(fake.chart);
    const configs = DEFAULT_INDICATORS.map((indicator) => ({ ...indicator, enabled: indicator.kind === 'relative_strength' }));
    manager.update(configs, bars, {});
    expect(fake.added).toHaveLength(0);
    expect(fake.panes).toHaveLength(1);
  });
});
