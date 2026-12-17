import { useEffect, useMemo, useState } from 'react';
import { datafeed } from '../data';
import { ASSET_CLASS_NAMES, INSTRUMENTS } from '../data/instruments';
import { hotkeyLabels, labelChord, type HotkeyAction } from '../hotkeys/keymap';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { ToolId } from '../types/drawing';
import { IndicatorMenu } from './IndicatorMenu';
import { TIMEFRAME_SECONDS, type AssetClass, type SymbolInfo, type Timeframe } from '../types/market';

interface ToolItem {
  id: ToolId;
  label: string;
  action?: HotkeyAction;
  disabled?: string;
}

const TOOLS: readonly ToolItem[] = [
  { id: 'select', label: 'Select', action: 'tool_select' },
  { id: 'horizontal_line', label: 'Horizontal Line', action: 'tool_horizontal_line' },
  { id: 'vertical_line', label: 'Vertical Line', action: 'tool_vertical_line' },
  { id: 'trendline', label: 'Trendline', action: 'tool_trendline' },
  { id: 'fib_retracement', label: 'Fib Retracement', action: 'tool_fib_retracement' },
  { id: 'fib_timezone', label: 'Fib Timezone', action: 'tool_fib_timezone' },
  { id: 'measure', label: 'Measure', action: 'tool_measure' },
  { id: 'harmonic_xabcd', label: 'Harmonic', action: 'tool_harmonic_xabcd' },
];

const TIMEFRAMES = Object.keys(TIMEFRAME_SECONDS) as Timeframe[];
const GROUP_ORDER: readonly AssetClass[] = ['etf', 'stock', 'crypto', 'bond'];

/** Primary chord shown on the button face; the full list goes in the tooltip. */
function badgeFor(action: HotkeyAction | undefined): string {
  if (action === undefined) return '';
  return hotkeyLabels(action)[0] ?? '';
}

function tooltipFor(label: string, action: HotkeyAction): string {
  return `${label} (${hotkeyLabels(action).join(' / ')})`;
}

function Hint() {
  const activeTool = useWorkspaceStore((state) => state.activeTool);
  const selectedId = useWorkspaceStore((state) => state.selectedDrawingId);
  if (activeTool === 'harmonic_xabcd') return <span>Click X, A, B, C, D to plot harmonic. Esc cancels.</span>;
  if (activeTool === 'horizontal_line' || activeTool === 'vertical_line') {
    return <span>Click once to place the line. Esc cancels.</span>;
  }
  if (activeTool === 'trendline') return <span>Click two points (hold Shift to lock angle). Esc cancels.</span>;
  if (activeTool !== 'select') return <span>Click to set the first point, click again to finish. Esc cancels.</span>;
  if (selectedId !== null) {
    return (
      <span>
        Drag line or handles. {labelChord('Mod+C')} copy, {labelChord('Mod+V')} paste, Shift+D duplicate, Del removes.
      </span>
    );
  }
  return <span>Pick a tool or press a hotkey.</span>;
}

export function Toolbar() {
  const symbol = useWorkspaceStore((state) => state.symbol);
  const timeframe = useWorkspaceStore((state) => state.timeframe);
  const isBond = INSTRUMENTS.find((instrument) => instrument.symbol === symbol)?.assetClass === 'bond';
  const activeTool = useWorkspaceStore((state) => state.activeTool);
  const magnetMode = useWorkspaceStore((state) => state.magnetMode);
  const watchlistOpen = useWorkspaceStore((state) => state.watchlistOpen);
  const canUndo = useWorkspaceStore((state) => state.past.length > 0);
  const canRedo = useWorkspaceStore((state) => state.future.length > 0);
  const drawingCount = useWorkspaceStore((state) => state.drawings.length);
  const persistenceStatus = useWorkspaceStore((state) => state.persistenceStatus);
  const [symbols, setSymbols] = useState<SymbolInfo[]>([]);

  useEffect(() => {
    let cancelled = false;
    void datafeed.getSymbols().then((list) => {
      if (!cancelled) setSymbols(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const groupedSymbols = useMemo(
    () =>
      GROUP_ORDER.map((assetClass) => ({
        assetClass,
        label: ASSET_CLASS_NAMES[assetClass],
        items: symbols.filter((item) => item.assetClass === assetClass),
      })).filter((group) => group.items.length > 0),
    [symbols],
  );

  return (
    <header className="flex flex-wrap items-center gap-2 border-b border-zinc-800 bg-zinc-950 px-3 py-2 text-sm">
      <span className="mr-2 font-semibold tracking-tight text-zinc-100">Plotter</span>

      <select
        aria-label="Symbol"
        value={symbol}
        onChange={(event) => useWorkspaceStore.getState().setSymbol(event.target.value)}
        className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
      >
        {groupedSymbols.map((group) => (
          <optgroup key={group.assetClass} label={group.label}>
            {group.items.map((candidate) => (
              <option key={candidate.symbol} value={candidate.symbol}>
                {candidate.symbol}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      <div className="flex overflow-hidden rounded border border-zinc-700">
        {TIMEFRAMES.map((candidate) => (
          <button
            key={candidate}
            type="button"
            disabled={isBond && candidate !== '1D'}
            title={isBond && candidate !== '1D' ? 'FRED Treasury yields are published daily' : undefined}
            onClick={() => useWorkspaceStore.getState().setTimeframe(candidate)}
            className={`px-2 py-1 disabled:cursor-not-allowed disabled:opacity-30 ${candidate === timeframe ? 'bg-sky-500/20 text-sky-300' : 'text-zinc-400 hover:text-zinc-100'}`}
          >
            {candidate}
          </button>
        ))}
      </div>

      <div className="mx-1 h-5 w-px bg-zinc-800" />

      <IndicatorMenu />

      <div className="mx-1 h-5 w-px bg-zinc-800" />

      {TOOLS.map((tool) => (
        <button
          key={tool.id}
          type="button"
          disabled={tool.disabled !== undefined}
          title={tool.disabled ?? (tool.action !== undefined ? tooltipFor(tool.label, tool.action) : tool.label)}
          onClick={() => useWorkspaceStore.getState().setActiveTool(tool.id)}
          className={`rounded border px-2 py-1 ${
            tool.id === activeTool
              ? 'border-sky-500/40 bg-sky-500/20 text-sky-300'
              : 'border-zinc-700 text-zinc-400 hover:text-zinc-100'
          } disabled:cursor-not-allowed disabled:opacity-40`}
        >
          {tool.label}
          {tool.action !== undefined && <kbd className="ml-1.5 text-[10px] text-zinc-500">{badgeFor(tool.action)}</kbd>}
        </button>
      ))}

      <button
        type="button"
        title={tooltipFor('Toggle magnet', 'toggle_magnet')}
        onClick={() => useWorkspaceStore.getState().toggleMagnet()}
        className={`rounded border px-2 py-1 ${
          magnetMode === 'on'
            ? 'border-amber-500/40 bg-amber-500/20 text-amber-300'
            : 'border-zinc-700 text-zinc-400 hover:text-zinc-100'
        }`}
      >
        Magnet
        <kbd className="ml-1.5 text-[10px] text-zinc-500">{badgeFor('toggle_magnet')}</kbd>
      </button>

      <div className="mx-1 h-5 w-px bg-zinc-800" />

      <div className="flex overflow-hidden rounded border border-zinc-700">
        <button
          type="button"
          disabled={!canUndo}
          title={tooltipFor('Undo', 'undo')}
          aria-label="Undo"
          onClick={() => useWorkspaceStore.getState().undo()}
          className="px-2 py-1 text-zinc-400 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-35"
        >
          Undo
        </button>
        <button
          type="button"
          disabled={!canRedo}
          title={tooltipFor('Redo', 'redo')}
          aria-label="Redo"
          onClick={() => useWorkspaceStore.getState().redo()}
          className="border-l border-zinc-700 px-2 py-1 text-zinc-400 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-35"
        >
          Redo
        </button>
      </div>

      <span className="ml-auto hidden text-xs text-zinc-500 xl:inline">
        <Hint />
      </span>

      <span
        className={`ml-auto text-xs xl:ml-2 ${persistenceStatus === 'error' ? 'font-medium text-rose-400' : 'text-zinc-600'}`}
      >
        {persistenceStatus === 'error' ? 'Save failed' : `${drawingCount} saved`}
      </span>

      <button
        type="button"
        title={tooltipFor('Watchlist', 'toggle_watchlist')}
        onClick={() => useWorkspaceStore.getState().toggleWatchlist()}
        className={`rounded border px-2 py-1 ${
          watchlistOpen
            ? 'border-sky-500/40 bg-sky-500/20 text-sky-300'
            : 'border-zinc-700 text-zinc-400 hover:text-zinc-100'
        }`}
      >
        Watchlist
        <kbd className="ml-1.5 text-[10px] text-zinc-500">{badgeFor('toggle_watchlist')}</kbd>
      </button>
    </header>
  );
}
