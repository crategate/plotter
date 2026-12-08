import { useEffect, useState } from 'react';
import { datafeed } from '../data';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { ToolId } from '../types/drawing';
import { TIMEFRAME_SECONDS, type Timeframe } from '../types/market';

const TOOLS: { id: ToolId; label: string; hotkey: string; disabled?: string }[] = [
  { id: 'select', label: 'Select', hotkey: 'V' },
  { id: 'trendline', label: 'Trendline', hotkey: 'T' },
  { id: 'fib_retracement', label: 'Fib Retracement', hotkey: 'F' },
  { id: 'fib_timezone', label: 'Fib Timezone', hotkey: 'Shift+F' },
  { id: 'measure', label: 'Measure', hotkey: 'M' },
  // The harmonic plotter is not interactive yet. Its validator math is in src/drawings/harmonics.ts.
  { id: 'harmonic_xabcd', label: 'Harmonic', hotkey: '', disabled: 'Not built yet' },
];

const TIMEFRAMES = Object.keys(TIMEFRAME_SECONDS) as Timeframe[];

function Hint() {
  const activeTool = useWorkspaceStore((state) => state.activeTool);
  const selectedId = useWorkspaceStore((state) => state.selectedDrawingId);
  if (activeTool !== 'select') return <span>Click to set the first point, click again to finish. Esc cancels.</span>;
  if (selectedId !== null) return <span>Drag the line or its endpoints. Delete removes it.</span>;
  return <span>Pick a tool or press a hotkey.</span>;
}

export function Toolbar() {
  const symbol = useWorkspaceStore((state) => state.symbol);
  const timeframe = useWorkspaceStore((state) => state.timeframe);
  const activeTool = useWorkspaceStore((state) => state.activeTool);
  const magnetMode = useWorkspaceStore((state) => state.magnetMode);
  const drawingCount = useWorkspaceStore((state) => state.drawings.length);
  const [symbols, setSymbols] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void datafeed.getSymbols().then((list) => {
      if (!cancelled) setSymbols(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <header className="flex flex-wrap items-center gap-2 border-b border-zinc-800 bg-zinc-950 px-3 py-2 text-sm">
      <span className="mr-2 font-semibold tracking-tight text-zinc-100">Plotter</span>

      <select
        aria-label="Symbol"
        value={symbol}
        onChange={(event) => useWorkspaceStore.getState().setSymbol(event.target.value)}
        className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
      >
        {symbols.map((candidate) => (
          <option key={candidate} value={candidate}>
            {candidate}
          </option>
        ))}
      </select>

      <div className="flex overflow-hidden rounded border border-zinc-700">
        {TIMEFRAMES.map((candidate) => (
          <button
            key={candidate}
            type="button"
            onClick={() => useWorkspaceStore.getState().setTimeframe(candidate)}
            className={`px-2 py-1 ${candidate === timeframe ? 'bg-sky-500/20 text-sky-300' : 'text-zinc-400 hover:text-zinc-100'}`}
          >
            {candidate}
          </button>
        ))}
      </div>

      <div className="mx-1 h-5 w-px bg-zinc-800" />

      {TOOLS.map((tool) => (
        <button
          key={tool.id}
          type="button"
          disabled={tool.disabled !== undefined}
          title={tool.disabled ?? `Hotkey: ${tool.hotkey}`}
          onClick={() => useWorkspaceStore.getState().setActiveTool(tool.id)}
          className={`rounded border px-2 py-1 ${
            tool.id === activeTool
              ? 'border-sky-500/40 bg-sky-500/20 text-sky-300'
              : 'border-zinc-700 text-zinc-400 hover:text-zinc-100'
          } disabled:cursor-not-allowed disabled:opacity-40`}
        >
          {tool.label}
          <kbd className="ml-1.5 text-[10px] text-zinc-500">{tool.hotkey}</kbd>
        </button>
      ))}

      <button
        type="button"
        title="Hotkey: G"
        onClick={() => useWorkspaceStore.getState().toggleMagnet()}
        className={`rounded border px-2 py-1 ${
          magnetMode === 'on' ? 'border-amber-500/40 bg-amber-500/20 text-amber-300' : 'border-zinc-700 text-zinc-400 hover:text-zinc-100'
        }`}
      >
        Magnet
        <kbd className="ml-1.5 text-[10px] text-zinc-500">G</kbd>
      </button>

      <span className="ml-auto hidden text-xs text-zinc-500 md:inline">
        <Hint /> <span className="ml-3 text-zinc-600">{drawingCount} saved</span>
      </span>
    </header>
  );
}
