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
      let stretch = 1;
      const pane = {
        setStretchFactor: vi.fn((factor: number) => { stretch = factor; }),
        getStretchFactor: vi.fn(() => stretch),
      };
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
    manager.update(configs, bars);

    expect(fake.added).toHaveLength(14);
    expect(fake.panes).toHaveLength(4);
    expect(fake.added.filter((series) => series.pane === 0)).toHaveLength(7);
    expect(fake.added[0]?.setData.mock.calls[0]?.[0][0]).toEqual({ time: bars[0].time });

    manager.update(configs, bars);
    expect(fake.removed).toHaveLength(14);
    expect(fake.panes).toHaveLength(4);
    manager.dispose();
    expect(fake.removed).toHaveLength(28);
    expect(fake.panes).toHaveLength(1);
  });

  it('skips disabled indicators and an RS pane whose benchmark is unavailable', () => {
    const fake = chartFake();
    const manager = new IndicatorManager(fake.chart);
    const configs = DEFAULT_INDICATORS.map((indicator) => ({ ...indicator, enabled: indicator.kind === 'relative_strength' }));
    manager.update(configs, bars);
    expect(fake.added).toHaveLength(0);
    expect(fake.panes).toHaveLength(1);
  });

  it('assigns fixed pane numbers (2 RSI, 3 DMI/ADX, 4 MACD) regardless of config order', () => {
    const fake = chartFake();
    const manager = new IndicatorManager(fake.chart);
    // Reverse the defaults so DMI precedes RSI/MACD in the config list; the fixed
    // numbering must still create panes in order. Chart panes are 0-based, so the
    // numbered panes 2/3/4 are chart pane indexes 1/2/3.
    const configs = [...DEFAULT_INDICATORS].reverse().map((indicator) => ({
      ...indicator,
      enabled: indicator.kind === 'macd' || indicator.kind === 'dmi' || indicator.kind === 'rsi',
    }));
    manager.update(configs, bars);

    expect(fake.panes).toHaveLength(4);
    expect(fake.added.filter((series) => series.pane === 1)).toHaveLength(1); // RSI
    expect(fake.added.filter((series) => series.pane === 2)).toHaveLength(3); // DMI: +DI, -DI, ADX
    expect(fake.added.filter((series) => series.pane === 3)).toHaveLength(3); // MACD: histogram, MACD, Signal
    expect(fake.added.map((series) => series.pane)).toEqual([1, 2, 2, 2, 3, 3, 3]);
  });
});

describe('IndicatorManager pane animations', () => {
  const configsFor = (rsiEnabled: boolean) =>
    DEFAULT_INDICATORS.map((indicator) => ({ ...indicator, enabled: indicator.kind === 'rsi' && rsiEnabled }));

  it('grows a new pane in from a sliver to its resting stretch factor', () => {
    vi.useFakeTimers();
    try {
      const fake = chartFake();
      const manager = new IndicatorManager(fake.chart);

      manager.update(configsFor(true), bars);
      const pane = fake.panes[1] as { getStretchFactor(): number };
      expect(pane.getStretchFactor()).toBeLessThan(0.1);

      vi.advanceTimersByTime(300);
      expect(pane.getStretchFactor()).toBeCloseTo(0.65, 5);
      expect(fake.panes).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('collapses a disabled pane out before removing it', () => {
    vi.useFakeTimers();
    try {
      const fake = chartFake();
      const manager = new IndicatorManager(fake.chart);
      manager.update(configsFor(true), bars);
      vi.advanceTimersByTime(300);
      const pane = fake.panes[1] as { getStretchFactor(): number };

      manager.update(configsFor(false), bars);
      // The pane is kept for the collapse animation instead of vanishing.
      expect(fake.panes).toHaveLength(2);
      vi.advanceTimersByTime(300);
      expect(pane.getStretchFactor()).toBeLessThan(0.02);
      expect(fake.panes).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('restores a pane mid-collapse instead of popping a fresh one', () => {
    vi.useFakeTimers();
    try {
      const fake = chartFake();
      const manager = new IndicatorManager(fake.chart);
      manager.update(configsFor(true), bars);
      vi.advanceTimersByTime(300);
      const pane = fake.panes[1] as { getStretchFactor(): number };

      manager.update(configsFor(false), bars);
      vi.advanceTimersByTime(100);
      const midCollapse = pane.getStretchFactor();

      manager.update(configsFor(true), bars);
      vi.advanceTimersByTime(400);
      expect(fake.panes).toHaveLength(2); // restored, not replaced
      expect(pane.getStretchFactor()).toBeCloseTo(0.65, 5);
      expect(midCollapse).toBeLessThan(0.65);
    } finally {
      vi.useRealTimers();
    }
  });
});
