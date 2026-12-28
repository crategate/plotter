import { useEffect, useRef } from 'react';
import { ChartCanvas } from './chart/ChartCanvas';
import { INSTRUMENTS } from './data/instruments';
import { type ChartCommands, useHotkeys } from './hotkeys/useHotkeys';
import { createWorkspaceRepository } from './storage';
import { bindWorkspacePersistence } from './storage/persistWorkspace';
import { useWorkspaceStore } from './store/workspaceStore';
import { applyThemeVars, paletteFor } from './theme/palettes';
import { SelectionBar } from './ui/SelectionBar';
import { Toolbar } from './ui/Toolbar';
import { Watchlist } from './ui/Watchlist';

export default function App() {
  const controllerRef = useRef<ChartCommands | null>(null);
  useHotkeys(controllerRef);

  // Theme vars live on <html>; this re-applies on every theme change and drives daily rotation.
  useEffect(() => {
    const apply = (themeId: string) => applyThemeVars(document.documentElement, paletteFor(themeId));
    apply(useWorkspaceStore.getState().themeId);
    const unsubscribe = useWorkspaceStore.subscribe((state, prev) => {
      if (state.themeId !== prev.themeId) apply(state.themeId);
    });
    let lastDay = new Date().toDateString();
    const timer = setInterval(() => {
      const today = new Date().toDateString();
      const state = useWorkspaceStore.getState();
      if (state.themeRotation && today !== lastDay) {
        lastDay = today;
        state.advanceDailyTheme();
      } else {
        lastDay = today;
      }
    }, 60_000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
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
      <footer className="border-t border-[var(--pl-border)] px-3 py-1 text-[11px] text-[var(--pl-muted)]">
        Charts by{' '}
        <a href="https://www.tradingview.com/" className="underline hover:text-[var(--pl-text)]">
          TradingView
        </a>{' '}
        Lightweight Charts (Apache-2.0)
        <span className="ml-2">Stocks: Alpaca IEX · Crypto: Backpack · Bonds: FRED</span>
      </footer>
    </div>
  );
}
