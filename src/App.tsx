import { useEffect, useRef } from 'react';
import { ChartCanvas } from './chart/ChartCanvas';
import { type ChartCommands, useHotkeys } from './hotkeys/useHotkeys';
import { createWorkspaceRepository } from './storage';
import { bindWorkspacePersistence } from './storage/persistWorkspace';
import { useWorkspaceStore } from './store/workspaceStore';
import { SelectionBar } from './ui/SelectionBar';
import { Toolbar } from './ui/Toolbar';
import { Watchlist } from './ui/Watchlist';

export default function App() {
  const controllerRef = useRef<ChartCommands | null>(null);
  useHotkeys(controllerRef);

  // Local-first persistence. Swapping createWorkspaceRepository() for a hosted backend is the whole deploy step.
  useEffect(() => bindWorkspacePersistence(useWorkspaceStore, createWorkspaceRepository()), []);

  return (
    <div className="flex h-screen flex-col bg-zinc-950">
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <main className="relative min-h-0 min-w-0 flex-1">
          <SelectionBar />
          <ChartCanvas controllerRef={controllerRef} />
        </main>
        <Watchlist />
      </div>
      <footer className="border-t border-zinc-800 px-3 py-1 text-[11px] text-zinc-600">
        Charts by{' '}
        <a href="https://www.tradingview.com/" className="underline hover:text-zinc-400">
          TradingView
        </a>{' '}
        Lightweight Charts (Apache-2.0)
        <span className="ml-2">Stocks: Alpaca IEX · Crypto: Backpack · Bonds: FRED</span>
      </footer>
    </div>
  );
}
