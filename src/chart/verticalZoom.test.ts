import { describe, expect, it, vi } from 'vitest';
import { PriceScaleMode, type IChartApi, type IPriceScaleApi, type IRange } from 'lightweight-charts';
import { VerticalZoomController, zoomRangeAround, resetZoomCalibration, setDisplayedRange } from './verticalZoom';

describe('vertical zoom range', () => {
  it('zooms around the cursor price instead of jumping to the center', () => {
    const result = zoomRangeAround({ from: 0, to: 100 }, 0.25, -100);
    expect(result.from).toBeCloseTo(10.4467, 3);
    expect(result.to).toBeCloseTo(96.5176, 3);
  });

  it('rejects empty ranges and limits pathological wheel deltas', () => {
    expect(zoomRangeAround({ from: 1, to: 1 }, 0.5, -100)).toEqual({ from: 1, to: 1 });
    const zoomedOut = zoomRangeAround({ from: 0, to: 100 }, 0.5, 100_000);
    expect(zoomedOut).toEqual({ from: -450, to: 550 });
  });
});

/**
 * Mirrors the real 5.3.0 API asymmetry: setVisibleRange stores its argument
 * RAW (log-domain on log scales), getVisibleRange converts the stored range
 * into displayed prices. Passing real prices to setVisibleRange on a log
 * scale displays 10^price — the bug the calibration exists to fix.
 */
function fakePriceScale(options: { mode: PriceScaleMode; initialDisplayed: IRange<number> }): IPriceScaleApi {
  const fromLog = (s: number): number => (options.mode === PriceScaleMode.Logarithmic ? 10 ** (s - 4) - 1e-4 : s);
  const toLog = (p: number): number => (options.mode === PriceScaleMode.Logarithmic ? Math.log10(p + 1e-4) + 4 : p);
  let stored: IRange<number> = { from: toLog(options.initialDisplayed.from), to: toLog(options.initialDisplayed.to) };
  return {
    width: () => 20,
    options: () => ({ mode: options.mode }),
    setAutoScale: vi.fn(),
    setVisibleRange: vi.fn((range: IRange<number>) => {
      stored = { ...range };
    }),
    getVisibleRange: vi.fn(() => ({ from: fromLog(stored.from), to: fromLog(stored.to) })),
  } as unknown as IPriceScaleApi;
}

describe('setDisplayedRange', () => {
  it('lands the DISPLAYED range on the target on a logarithmic scale (stores log-domain values)', () => {
    const scale = fakePriceScale({ mode: PriceScaleMode.Logarithmic, initialDisplayed: { from: 95, to: 127 } });
    const chart = {} as IChartApi;
    const target = { from: 97.23, to: 124.77 };
    setDisplayedRange(chart, 0, scale, target);
    const displayed = scale.getVisibleRange();
    expect(displayed?.from).toBeCloseTo(target.from, 2);
    expect(displayed?.to).toBeCloseTo(target.to, 2);
    // A second zoom reuses the calibration — still exact.
    setDisplayedRange(chart, 0, scale, { from: 99, to: 121 });
    const second = scale.getVisibleRange();
    expect(second?.from).toBeCloseTo(99, 2);
    expect(second?.to).toBeCloseTo(121, 2);
    resetZoomCalibration(chart);
  });

  it('calibrates a shifted log formula (sub-1 price data) rather than assuming the default', () => {
    // Sub-1 data range switches lwc's log formula: fromLog(s) = 10^(s-5) - 1e-5.
    const scale = fakePriceScale({ mode: PriceScaleMode.Logarithmic, initialDisplayed: { from: 0.55, to: 0.95 } });
    // Poison the fake with the shifted formula: re-wrap getVisibleRange.
    const shifted = scale as unknown as {
      getVisibleRange: ReturnType<typeof vi.fn>;
      setVisibleRange: ReturnType<typeof vi.fn>;
    };
    shifted.getVisibleRange.mockImplementation(() => {
      const raw = shifted.setVisibleRange.mock.calls.at(-1)?.[0] as IRange<number>;
      return { from: 10 ** (raw.from - 5) - 1e-5, to: 10 ** (raw.to - 5) - 1e-5 };
    });
    const chart = {} as IChartApi;
    const target = { from: 0.6, to: 0.9 };
    setDisplayedRange(chart, 0, scale, target);
    const displayed = scale.getVisibleRange();
    expect(displayed?.from).toBeCloseTo(target.from, 3);
    expect(displayed?.to).toBeCloseTo(target.to, 3);
    resetZoomCalibration(chart);
  });

  it('is a passthrough on linear scales', () => {
    const scale = fakePriceScale({ mode: PriceScaleMode.Normal, initialDisplayed: { from: 0, to: 100 } });
    const chart = {} as IChartApi;
    setDisplayedRange(chart, 0, scale, { from: 20, to: 80 });
    expect(scale.setVisibleRange).toHaveBeenCalledWith({ from: 20, to: 80 });
    expect(scale.getVisibleRange()).toEqual({ from: 20, to: 80 });
    resetZoomCalibration(chart);
  });
});

describe('VerticalZoomController', () => {
  function setup(scales: IPriceScaleApi[]) {
    let listener: ((event: WheelEvent) => void) | undefined;
    const container = {
      addEventListener: vi.fn((_type, handler) => { listener = handler; }),
      removeEventListener: vi.fn(),
    } as unknown as HTMLElement;
    const panes = [0, 1].map((index) => ({
      getHTMLElement: () => ({
        getBoundingClientRect: () => ({ left: 0, right: 100, top: index * 100, bottom: (index + 1) * 100, width: 100, height: 100 }),
      }),
    }));
    const chart = {
      panes: () => panes,
      priceScale: (_id: string, index: number) => scales[index],
    } as unknown as IChartApi;
    const controller = new VerticalZoomController(container, chart);
    controller.attach();
    return {
      controller,
      container,
      dispatch: (options: { x: number; y: number; shift?: boolean }) => {
        const event = {
          shiftKey: options.shift ?? true,
          clientX: options.x,
          clientY: options.y,
          deltaY: -100,
          deltaX: 0,
          deltaMode: 0,
          preventDefault: vi.fn(),
          stopPropagation: vi.fn(),
        } as unknown as WheelEvent;
        listener?.(event);
        return event;
      },
    };
  }

  it('zooms only the hovered pane, including its right metric axis', () => {
    const scales = [
      fakePriceScale({ mode: PriceScaleMode.Normal, initialDisplayed: { from: 0, to: 100 } }),
      fakePriceScale({ mode: PriceScaleMode.Normal, initialDisplayed: { from: -1, to: 1 } }),
    ];
    const fake = setup(scales);
    const event = fake.dispatch({ x: 115, y: 150 });
    expect(event.preventDefault).toHaveBeenCalled();
    expect(scales[0].setVisibleRange).not.toHaveBeenCalled();
    expect(scales[1].setAutoScale).toHaveBeenCalledExactlyOnceWith(false);
    expect(scales[1].setVisibleRange).toHaveBeenCalledOnce();
  });

  it('leaves ordinary horizontal wheel zoom untouched', () => {
    const scales = [
      fakePriceScale({ mode: PriceScaleMode.Normal, initialDisplayed: { from: 0, to: 100 } }),
      fakePriceScale({ mode: PriceScaleMode.Normal, initialDisplayed: { from: -1, to: 1 } }),
    ];
    const fake = setup(scales);
    const event = fake.dispatch({ x: 50, y: 50, shift: false });
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(scales[0].setVisibleRange).not.toHaveBeenCalled();
    expect(scales[1].setVisibleRange).not.toHaveBeenCalled();
  });

  it('zooms a logarithmic pane to real prices instead of exploding them', () => {
    const main = fakePriceScale({ mode: PriceScaleMode.Logarithmic, initialDisplayed: { from: 95, to: 127 } });
    const fake = setup([main, fakePriceScale({ mode: PriceScaleMode.Normal, initialDisplayed: { from: -1, to: 1 } })]);
    fake.dispatch({ x: 50, y: 50 });
    const displayed = main.getVisibleRange();
    const expected = zoomRangeAround({ from: 95, to: 127 }, 0.5, -100);
    expect(displayed?.from).toBeCloseTo(expected.from, 1);
    expect(displayed?.to).toBeCloseTo(expected.to, 1);
  });
});
