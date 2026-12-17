import { describe, expect, it, vi } from 'vitest';
import type { IChartApi, IPriceScaleApi } from 'lightweight-charts';
import { VerticalZoomController, zoomRangeAround } from './verticalZoom';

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

describe('VerticalZoomController', () => {
  function setup() {
    let listener: ((event: WheelEvent) => void) | undefined;
    const container = {
      addEventListener: vi.fn((_type, handler) => { listener = handler; }),
      removeEventListener: vi.fn(),
    } as unknown as HTMLElement;
    const ranges = [{ from: 0, to: 100 }, { from: -1, to: 1 }];
    const scales = ranges.map((range) => ({
      width: vi.fn(() => 20),
      getVisibleRange: vi.fn(() => range),
      setAutoScale: vi.fn(),
      setVisibleRange: vi.fn(),
    }));
    const panes = [0, 1].map((index) => ({
      getHTMLElement: () => ({
        getBoundingClientRect: () => ({ left: 0, right: 100, top: index * 100, bottom: (index + 1) * 100 }),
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
      scales: scales as unknown as IPriceScaleApi[],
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
    const fake = setup();
    const event = fake.dispatch({ x: 115, y: 150 });
    expect(event.preventDefault).toHaveBeenCalled();
    expect(fake.scales[0].setVisibleRange).not.toHaveBeenCalled();
    expect(fake.scales[1].setAutoScale).toHaveBeenCalledExactlyOnceWith(false);
    expect(fake.scales[1].setVisibleRange).toHaveBeenCalledOnce();
  });

  it('leaves ordinary horizontal wheel zoom untouched', () => {
    const fake = setup();
    const event = fake.dispatch({ x: 50, y: 50, shift: false });
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(fake.scales[0].setVisibleRange).not.toHaveBeenCalled();
    expect(fake.scales[1].setVisibleRange).not.toHaveBeenCalled();
  });
});
