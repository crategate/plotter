import { CandlestickSeries, LineSeries, createChart, type Logical, type ISeriesApi } from 'lightweight-charts';
import { useEffect, useMemo, useRef } from 'react';
import {
  createAxisLineDrawing,
  createTwoAnchorDrawing,
  type AnchorPair,
  type Drawing,
} from '../types/drawing';
import type { Candle } from '../types/market';
import { DrawingsPrimitive } from '../chart/primitives/DrawingsPrimitive';
import { candleThemeOptions, chartBackdrop, chartThemeOptions } from '../chart/ChartCanvas';
import { generateMockBars } from '../data/mockDatafeed';
import { indicatorColorsFor, PALETTES, paletteFor, type ChartPalette } from '../theme/palettes';

const GALLERY_SCOPE = { symbol: 'BTCUSD', workspaceId: 'gallery', ownerId: 'local' };

const WATCHLIST_ROWS = [
  { symbol: 'NVDA', price: '137.42', changePercent: 1.24 },
  { symbol: 'GME', price: '21.08', changePercent: -0.87 },
  { symbol: 'BTCUSD', price: '67,412', changePercent: 2.41 },
  { symbol: 'SPY', price: '581.10', changePercent: -0.32 },
];

function simpleMovingAverage(bars: readonly Candle[], period: number): { time: Candle['time']; value: number }[] {
  return bars.map((bar, index) => {
    if (index < period - 1) return { time: bar.time, value: Number.NaN };
    let sum = 0;
    for (let cursor = index - period + 1; cursor <= index; cursor++) sum += bars[cursor]!.close;
    return { time: bar.time, value: sum / period };
  });
}

/** Static trendline + fib + horizontal line, so every card shows fills, strokes and labels. */
function sampleDrawings(bars: Candle[]): Drawing[] {
  const prices = bars.flatMap((bar) => [bar.high, bar.low]);
  const high = Math.max(...prices);
  const low = Math.min(...prices);
  const trendPair: AnchorPair = [
    { time: bars[15]!.time, price: low * 1.04 },
    { time: bars[95]!.time, price: high * 0.86 },
  ];
  const fibPair: AnchorPair = [
    { time: bars[100]!.time, price: high * 0.99 },
    { time: bars[135]!.time, price: low * 1.05 },
  ];
  return [
    createTwoAnchorDrawing('trendline', trendPair, GALLERY_SCOPE),
    createTwoAnchorDrawing('fib_retracement', fibPair, GALLERY_SCOPE),
    createAxisLineDrawing('horizontal_line', { time: bars[60]!.time, price: (high + low) / 2 }, GALLERY_SCOPE),
  ];
}

function Legend({ last, previous, palette }: { last: Candle; previous: Candle; palette: ChartPalette }) {
  const rising = last.close >= previous.close;
  const color = rising ? palette.up : palette.down;
  const colors = indicatorColorsFor(palette);
  const format = (value: number): string => value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return (
    <div className="pointer-events-none absolute left-2 top-1.5 text-caption font-medium text-ink">
      BTCUSD · 1h ·{' '}
      <span style={{ color }}>
        O <span className="tabular-nums">{format(last.open)}</span> H <span className="tabular-nums">{format(last.high)}</span> L{' '}
        <span className="tabular-nums">{format(last.low)}</span> C <span className="tabular-nums">{format(last.close)}</span>
      </span>
      <span className="ml-2" style={{ color: colors.maFast }}>MA 20</span>
      <span className="ml-1.5" style={{ color: colors.maMid }}>MA 50</span>
    </div>
  );
}

function ThemeCard({ palette, standalone }: { palette: ChartPalette; standalone: boolean }) {
  const chartHostRef = useRef<HTMLDivElement>(null);
  const bars = useMemo(() => generateMockBars('BTCUSD', '1h', 140), []);

  useEffect(() => {
    const chartHost = chartHostRef.current;
    if (chartHost === null) return;

    const chart = createChart(chartHost, {
      autoSize: true,
      ...chartThemeOptions(palette),
    });
    const series: ISeriesApi<'Candlestick'> = chart.addSeries(CandlestickSeries, {
      ...candleThemeOptions(palette),
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    });
    const colors = indicatorColorsFor(palette);
    const maFast = chart.addSeries(LineSeries, {
      color: colors.maFast,
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      title: 'MA 20',
    });
    maFast.setData(simpleMovingAverage(bars, 20).filter((point) => Number.isFinite(point.value)));
    const maMid = chart.addSeries(LineSeries, {
      color: colors.maMid,
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      title: 'MA 50',
    });
    maMid.setData(simpleMovingAverage(bars, 50).filter((point) => Number.isFinite(point.value)));

    const primitive = new DrawingsPrimitive();
    series.attachPrimitive(primitive);
    primitive.setTheme(palette);
    primitive.setDrawings(sampleDrawings(bars));
    series.setData(bars);
    chart.timeScale().setVisibleLogicalRange({ from: 8 as Logical, to: 132 as Logical });

    return () => {
      series.detachPrimitive(primitive);
      chart.remove();
    };
  }, [palette, bars]);

  return (
    <div
      className={`flex flex-col overflow-hidden bg-canvas ${
        standalone ? 'h-screen w-screen' : 'h-[430px] rounded-soft border border-line'
      }`}
    >
      <div className="flex items-center gap-2 border-b border-line bg-panel px-2.5 py-1.5 text-caption">
        <span className="font-semibold tracking-tight text-ink">Plotter</span>
        <span className="rounded-tight border border-line bg-canvas px-1.5 py-0.5 font-medium text-ink">BTCUSD</span>
        <div className="flex overflow-hidden rounded-tight border border-line">
          {['15m', '1h', '4h', '1D'].map((timeframe) => (
            <span
              key={timeframe}
              className={`px-1.5 py-0.5 ${
                timeframe === '1h' ? 'bg-accent-soft text-accent' : 'text-dim'
              }`}
            >
              {timeframe}
            </span>
          ))}
        </div>
        <span className="rounded-tight border border-line px-1.5 py-0.5 text-dim">Indicators</span>
        <span className="ml-auto text-dim">12 saved</span>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex w-9 shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-2 text-micro font-medium">
          {['V', 'H', 'T', 'F', 'M', 'X'].map((glyph, index) => (
            <span
              key={glyph}
              className={`grid h-6 w-6 place-items-center rounded-tight ${
                index === 2 ? 'bg-accent-soft text-accent' : 'text-dim'
              }`}
            >
              {glyph}
            </span>
          ))}
        </div>

        <div className="relative min-w-0 flex-1">
          <div ref={chartHostRef} className="h-full w-full" style={{ background: chartBackdrop(palette) }} />
          <Legend last={bars.at(-1)!} previous={bars.at(-2)!} palette={palette} />
        </div>

        <div className="w-36 shrink-0 border-l border-line bg-panel text-micro">
          <div className="border-b border-line px-2 py-1.5 font-semibold uppercase tracking-wider text-dim">
            Watchlist
          </div>
          {WATCHLIST_ROWS.map((row) => {
            const rising = row.changePercent >= 0;
            const active = row.symbol === 'BTCUSD';
            return (
              <div
                key={row.symbol}
                className={`flex items-center justify-between gap-1 px-2 py-1.5 ${
                  active ? 'bg-accent-soft' : ''
                }`}
              >
                <span className={`font-medium ${active ? 'text-accent' : 'text-ink'}`}>{row.symbol}</span>
                <span className="tabular-nums text-ink">{row.price}</span>
                <span
                  className="w-10 text-right tabular-nums"
                  style={{ color: rising ? palette.up : palette.down }}
                >
                  {rising ? '+' : ''}
                  {row.changePercent.toFixed(2)}%
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {!standalone && (
        <div className="flex items-baseline gap-2 border-t border-line bg-panel px-2.5 py-1.5 text-caption">
          <span className="font-medium text-ink">{palette.name}</span>
          <span className="truncate text-dim">{palette.note}</span>
          <span className="ml-auto font-mono text-micro text-dim">{palette.id}</span>
        </div>
      )}
    </div>
  );
}

/** One full mockup card per palette: fixed app chrome, themed chart content. */
export function ThemeGallery() {
  const only = useMemo(() => new URLSearchParams(window.location.search).get('only'), []);
  if (only !== null) return <ThemeCard palette={paletteFor(only)} standalone />;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-panel px-5 py-4">
        <h1 className="text-lg font-semibold tracking-tight">Chart theme renderings — {PALETTES.length} looks</h1>
        <p className="mt-1 max-w-3xl text-body text-dim">
          Each card shows how that palette themes the chart itself — background, grid, candles, moving averages,
          fib fills and drawings — against the fixed app chrome. Tell me which ids you want kept. Append{' '}
          <code className="rounded-tight bg-accent-soft px-1">?only=&lt;id&gt;</code> to see one full-screen.
        </p>
      </header>
      <main className="grid gap-4 p-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(540px, 1fr))' }}>
        {PALETTES.map((palette) => (
          <ThemeCard key={palette.id} palette={palette} standalone={false} />
        ))}
      </main>
    </div>
  );
}
