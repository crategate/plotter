import { describe, expect, it, vi } from 'vitest';
import { PriceScaleMode, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { IndicatorManager } from './IndicatorManager';
import { DEFAULT_INDICATORS } from '../../types/indicator';
import { indicatorColorsFor, PALETTES } from '../../theme/palettes';
import type { Candle } from '../../types/market';

function chartFake() {
  const added: {
    pane: number;
    setData: ReturnType<typeof vi.fn>;
    applyOptions: ReturnType<typeof vi.fn>;
    createPriceLine: ReturnType<typeof vi.fn>;
    priceLineApplies: ReturnType<typeof vi.fn>[];
  }[] = [];
  const removed: unknown[] = [];
  const panes: object[] = [];
  const makePane = (): object => {
    let stretch = 1;
    const pane = {
      setStretchFactor: vi.fn((factor: number) => { stretch = factor; }),
      getStretchFactor: vi.fn(() => stretch),
      paneIndex: vi.fn(() => panes.indexOf(pane)),
      moveTo: vi.fn((target: number) => {
        const current = panes.indexOf(pane);
        if (current !== target) {
          panes.splice(current, 1);
          panes.splice(target, 0, pane);
        }
      }),
    };
    return pane;
  };
  panes.push(makePane()); // main pane
  const priceScaleApplies: { paneIndex: number; options: { mode?: number; autoScale?: boolean } }[] = [];
  const chart = {
    priceScale: vi.fn((_id: string, paneIndex = 0) => ({
      applyOptions: vi.fn((options: { mode?: number; autoScale?: boolean }) => priceScaleApplies.push({ paneIndex, options })),
    })),
    addSeries: vi.fn((_definition: unknown, _options: unknown, pane = 0) => {
      const priceLineApplies: ReturnType<typeof vi.fn>[] = [];
      const series = {
        setData: vi.fn(),
        applyOptions: vi.fn(),
        createPriceLine: vi.fn(() => {
          const applyOptions = vi.fn();
          priceLineApplies.push(applyOptions);
          return { applyOptions };
        }),
      };
      added.push({ pane, ...series, priceLineApplies });
      return series;
    }),
    removeSeries: vi.fn((series: unknown) => removed.push(series)),
    addPane: vi.fn(() => {
      const pane = makePane();
      panes.push(pane);
      return pane;
    }),
    panes: vi.fn(() => panes),
    removePane: vi.fn((index: number) => { panes.splice(index, 1); }),
  };
  return { chart: chart as unknown as IChartApi, added, removed, panes, priceScaleApplies };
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

  it('retints existing series and RSI guides in place on setTheme without recreating series', () => {
    const fake = chartFake();
    const manager = new IndicatorManager(fake.chart);
    const configs = DEFAULT_INDICATORS.map((indicator) => ({ ...indicator, enabled: true }));
    manager.update(configs, bars);

    const entries = [...fake.added];
    manager.setTheme(PALETTES[1]!);

    expect(fake.added).toEqual(entries);
    expect(fake.removed).toHaveLength(0);
    for (const entry of fake.added) {
      const retinted = entry.applyOptions.mock.calls.length > 0 || entry.setData.mock.calls.length >= 2;
      expect(retinted).toBe(true);
    }
    // The RSI series owns two price lines and both retint with the new guide color.
    const rsiEntry = fake.added.find((entry) => entry.priceLineApplies.length === 2);
    expect(rsiEntry).toBeDefined();
    expect(rsiEntry?.priceLineApplies[0]).toHaveBeenCalledWith({ color: indicatorColorsFor(PALETTES[1]!).guide });

    manager.setTheme(PALETTES[2]!);
    expect(fake.removed).toHaveLength(0);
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

    // Lower metric panes are pinned to Normal (linear) with autoscale on —
    // never logarithmic, never pane 0.
    expect(fake.priceScaleApplies.length).toBeGreaterThan(0);
    expect(fake.priceScaleApplies.every((entry) =>
      entry.paneIndex >= 1 && entry.options.mode === PriceScaleMode.Normal && entry.options.autoScale === true,
    )).toBe(true);
  });

  it('re-asserts autoScale on every pane update so a reordered pane never renders blank', () => {
    const fake = chartFake();
    const manager = new IndicatorManager(fake.chart);
    // MACD first (appends cleanly), then DMI (the pane that must be moved into
    // its fixed slot). The library's global rightPriceScale option pollution
    // gives fresh panes the main pane's autoScale:false; without an explicit
    // autoScale:true the moved pane keeps a null price range and paints nothing.
    const withPane = (kind: 'macd' | 'dmi', enabled: boolean) =>
      DEFAULT_INDICATORS.map((indicator) => ({ ...indicator, enabled: indicator.kind === kind ? enabled : false }));
    manager.update(withPane('macd', true), bars);
    manager.update(withPane('macd', true).map((c) => (c.kind === 'dmi' ? { ...c, enabled: true } : c)), bars);

    const dmiPaneIndex = (fake.panes[1] as { paneIndex(): number }).paneIndex();
    expect(dmiPaneIndex).toBe(1); // DMI moved above MACD into the fixed slot
    const dmiApplies = fake.priceScaleApplies.filter((entry) => entry.paneIndex === 1);
    expect(dmiApplies.length).toBeGreaterThan(0);
    expect(dmiApplies.every((entry) => entry.options.autoScale === true && entry.options.mode === PriceScaleMode.Normal)).toBe(true);
  });
});

describe('IndicatorManager pane animations', () => {
  const configsFor = (rsiEnabled: boolean) =>
    DEFAULT_INDICATORS.map((indicator) => ({ ...indicator, enabled: indicator.kind === 'rsi' && rsiEnabled }));
  const configsAll = (enabled: Record<string, boolean>) =>
    DEFAULT_INDICATORS.map((indicator) => ({ ...indicator, enabled: enabled[indicator.kind] ?? false }));

  it('grows a new pane in from a sliver to its resting stretch factor', () => {
    vi.useFakeTimers();
    try {
      const fake = chartFake();
      const manager = new IndicatorManager(fake.chart);

      manager.update(configsFor(true), bars);
      const pane = fake.panes[1] as { getStretchFactor(): number };
      // First render places panes at full size — nothing animates on page load.
      expect(pane.getStretchFactor()).toBeCloseTo(0.65, 5);

      // Fully collapsed, then re-enabled: the fresh pane grows from a sliver.
      manager.update(configsFor(false), bars);
      vi.advanceTimersByTime(300);
      manager.update(configsFor(true), bars);
      const regrown = fake.panes[1] as unknown as { getStretchFactor(): number };
      expect(regrown.getStretchFactor()).toBeLessThan(0.1);

      vi.advanceTimersByTime(300);
      expect(regrown.getStretchFactor()).toBeCloseTo(0.65, 5);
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

  it('keeps a stable sibling pane in place while another pane collapses', () => {
    vi.useFakeTimers();
    try {
      const fake = chartFake();
      const manager = new IndicatorManager(fake.chart);
      const bothOn = configsAll({ rsi: true, dmi: true });
      const dmiOnly = configsAll({ rsi: false, dmi: true });

      manager.update(bothOn, bars);
      vi.advanceTimersByTime(300);
      const dmiPane = fake.panes[2];

      // RSI (pane 1) collapses; the DMI pane below must keep its element, not
      // be torn down and re-appended below the dying pane.
      manager.update(dmiOnly, bars);
      expect(fake.panes).toHaveLength(3);
      expect(fake.panes[2]).toBe(dmiPane);
      vi.advanceTimersByTime(300);
      expect(fake.panes).toHaveLength(2);
      expect(fake.panes[1]).toBe(dmiPane); // pulled up by the collapse, same element
    } finally {
      vi.useRealTimers();
    }
  });

  it('moves a newly added pane into the fixed order instead of appending it out of place', () => {
    const fake = chartFake();
    const manager = new IndicatorManager(fake.chart);

    manager.update(configsAll({ dmi: true }), bars);
    const dmiPane = fake.panes[1];

    // RSI is pane 2 in the fixed numbering, so it belongs ABOVE DMI (pane 3).
    manager.update(configsAll({ dmi: true, rsi: true }), bars);
    expect(fake.panes).toHaveLength(3);
    expect(fake.panes[1]).not.toBe(dmiPane); // the new RSI pane
    expect(fake.panes[2]).toBe(dmiPane);
  });
});
