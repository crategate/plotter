import { useEffect, useRef } from 'react';
import { ChartCanvas } from './chart/ChartCanvas';
import { type ChartCommands, useHotkeys } from './hotkeys/useHotkeys';
import { LocalStorageWorkspaceRepository } from './storage/localStorageRepository';
import { bindWorkspacePersistence } from './storage/persistWorkspace';
import { useWorkspaceStore } from './store/workspaceStore';
import { Toolbar } from './ui/Toolbar';

export default function App() {
  const controllerRef = useRef<ChartCommands | null>(null);
  useHotkeys(controllerRef);

  // Local-first persistence. Swapping this one binding for a remote repository is the whole deploy step.
  useEffect(
    () => bindWorkspacePersistence(useWorkspaceStore, new LocalStorageWorkspaceRepository()),
    [],
  );

  return (
    <div className="flex h-screen flex-col bg-zinc-950">
      <Toolbar />
      <main className="relative min-h-0 flex-1">
        <ChartCanvas controllerRef={controllerRef} />
      </main>
      <footer className="border-t border-zinc-800 px-3 py-1 text-[11px] text-zinc-600">
        Charts by{' '}
        <a href="https://www.tradingview.com/" className="underline hover:text-zinc-400">
          TradingView
        </a>{' '}
        Lightweight Charts (Apache-2.0)
      </footer>
    </div>
  );
}
