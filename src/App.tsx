import { useEffect, useRef } from 'react';
import { ChartCanvas } from './chart/ChartCanvas';
import { isValidMarketSymbol } from './data/instruments';
import { type ChartCommands, useHotkeys } from './hotkeys/useHotkeys';
import { chartStateFromQuery, chartTitle, chartUrlQuery } from './types/market';
import { createWorkspaceRepository } from './storage';
import { bindWorkspacePersistence } from './storage/persistWorkspace';
import { useWorkspaceStore } from './store/workspaceStore';
import { SelectionBar } from './ui/SelectionBar';
import { PaneSettingsOverlay } from './ui/PaneSettingsOverlay';
import { TimeframeBar } from './ui/TimeframeBar';
import { useSymbolFavicon } from './ui/SymbolLogo';
import { TimeframeBleed } from './ui/TimeframeBleed';
import { Toolbar } from './ui/Toolbar';
import { Watchlist } from './ui/Watchlist';
import { RadialTradeMenu } from './ui/RadialTradeMenu';
import { DeveloperPanel } from './devtools/DeveloperPanel';

// Capture the boot URL once per page load. StrictMode re-runs effects after the
// URL-sync effect has already replaced location.search with store defaults.
const BOOT_QUERY = new URLSearchParams(window.location.search);
const BOOT_CHART_STATE = chartStateFromQuery(BOOT_QUERY);
const BOOT_SYMBOL = BOOT_CHART_STATE?.symbol ?? BOOT_QUERY.get('symbol');
const BOOT_TIMEFRAME = BOOT_CHART_STATE?.timeframe;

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

  useSymbolFavicon(symbol);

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
    return bindWorkspacePersistence(useWorkspaceStore, createWorkspaceRepository(), 400, window, () => {
      // ?symbol=NVDA&tf=1m boots a tab straight onto that chart, so every
      // Firefox tab carries its own independent chart state.
      if (BOOT_SYMBOL !== null && isValidMarketSymbol(BOOT_SYMBOL)) {
        useWorkspaceStore.getState().setSymbol(BOOT_SYMBOL);
      }
      if (BOOT_TIMEFRAME !== undefined) useWorkspaceStore.getState().setTimeframe(BOOT_TIMEFRAME);
    });
  }, []);

  // Keep the URL pinned to the chart this tab shows, so tabs stay independent.
  useEffect(() => {
    window.history.replaceState(null, '', chartUrlQuery(symbol, timeframe));
  }, [symbol, timeframe]);

  return (
    <div className="flex h-screen flex-col bg-canvas text-ink">
      <Toolbar />
      <TimeframeBleed />
      <div className="flex min-h-0 flex-1">
        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <TimeframeBar />
          <div className="relative min-h-0 min-w-0 flex-1">
            <SelectionBar />
            <ChartCanvas controllerRef={controllerRef} />
            <PaneSettingsOverlay />
          </div>
        </main>
        <Watchlist />
      </div>
      <DeveloperPanel />
      <RadialTradeMenu />
    </div>
  );
}
