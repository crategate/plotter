import { useEffect, useRef } from 'react';
import { ChartCanvas } from './chart/ChartCanvas';
import { INSTRUMENTS } from './data/instruments';
import { type ChartCommands, useHotkeys } from './hotkeys/useHotkeys';
import { chartTitle } from './types/market';
import { createWorkspaceRepository } from './storage';
import { bindWorkspacePersistence } from './storage/persistWorkspace';
import { useWorkspaceStore } from './store/workspaceStore';
import { SelectionBar } from './ui/SelectionBar';
import { Toolbar } from './ui/Toolbar';
import { Watchlist } from './ui/Watchlist';

export default function App() {
  const controllerRef = useRef<ChartCommands | null>(null);
  useHotkeys(controllerRef);
  const symbol = useWorkspaceStore((state) => state.symbol);
  const timeframe = useWorkspaceStore((state) => state.timeframe);

  // The Firefox tab strip reads the document title, so the ticker + chart label
  // are the whole title: "GME 1M". No suffix, no punctuation.
  useEffect(() => {
    document.title = chartTitle(symbol, timeframe);
  }, [symbol, timeframe]);

  // Daily rotation ticks over at 03:00 local time. The chart itself re-themes via ChartCanvas.
  useEffect(() => {
    const bucketOf = (): string => new Date(Date.now() - 3 * 3_600_000).toDateString();
    let lastBucket = bucketOf();
    const timer = setInterval(() => {
      const bucket = bucketOf();
      const state = useWorkspaceStore.getState();
      if (state.themeRotation && bucket !== lastBucket) state.advanceDailyTheme();
      lastBucket = bucket;
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  // Local-first persistence. Swapping createWorkspaceRepository() for a hosted backend is the whole deploy step.
  useEffect(() => {
    const symbolParam = new URLSearchParams(window.location.search).get('symbol');
    return bindWorkspacePersistence(useWorkspaceStore, createWorkspaceRepository(), 400, window, () => {
      // ?symbol=NVDA boots a window straight onto a chart, so the hotkey can open two symbols at once.
      if (symbolParam !== null && INSTRUMENTS.some((instrument) => instrument.symbol === symbolParam)) {
        useWorkspaceStore.getState().setSymbol(symbolParam);
      }
    });
  }, []);

  return (
    <div className="flex h-screen flex-col bg-[var(--pl-bg)] text-[var(--pl-text)]">
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <main className="relative min-h-0 min-w-0 flex-1">
          <SelectionBar />
          <ChartCanvas controllerRef={controllerRef} />
        </main>
        <Watchlist />
      </div>
    </div>
  );
}
