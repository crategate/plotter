import { useEffect, useMemo, useState } from 'react';
import { datafeed } from '../data';
import { ASSET_CLASS_NAMES, INSTRUMENTS } from '../data/instruments';
import { hotkeyLabels, labelChord, type HotkeyAction } from '../hotkeys/keymap';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { ToolId } from '../types/drawing';
import { IndicatorMenu } from './IndicatorMenu';
import { SymbolLogo } from './SymbolLogo';
import { ThemeMenu } from './ThemeMenu';
import { TIMEFRAME_SLOTS, type AssetClass, type SymbolInfo } from '../types/market';

interface ToolItem {
  id: ToolId;
  label: string;
  action?: HotkeyAction;
  disabled?: string;
}

const TOOLS: readonly ToolItem[] = [
  { id: 'select', label: 'Select', action: 'tool_select' },
  { id: 'horizontal_line', label: 'H-Line', action: 'tool_horizontal_line' },
  { id: 'vertical_line', label: 'V-Line', action: 'tool_vertical_line' },
  { id: 'trendline', label: 'Trend', action: 'tool_trendline' },
  { id: 'fib_retracement', label: 'Fib', action: 'tool_fib_retracement' },
  { id: 'fib_timezone', label: 'Fib TZ', action: 'tool_fib_timezone' },
  { id: 'measure', label: 'Measure', action: 'tool_measure' },
  { id: 'harmonic_w', label: 'Harm W', action: 'tool_harmonic_w' },
  { id: 'harmonic_m', label: 'Harm M', action: 'tool_harmonic_m' },
];

const TIMEFRAMES = TIMEFRAME_SLOTS;
const GROUP_ORDER: readonly AssetClass[] = ['etf', 'stock', 'fx', 'crypto', 'bond'];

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
  if (activeTool === 'harmonic_w' || activeTool === 'harmonic_m') {
    return (
      <span>
        Pick candles: click or H/L (hold to speed up, Shift jumps), Space locks each point. Esc cancels.
      </span>
    );
  }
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
    <header className="flex flex-wrap items-center gap-2 border-b border-[var(--pl-border)] bg-[var(--pl-panel)] px-3 py-2 text-sm">
      <span className="mr-2 font-semibold tracking-tight text-[var(--pl-text)]">Plotter</span>

      <select
        aria-label="Symbol"
        value={symbol}
        onChange={(event) => useWorkspaceStore.getState().setSymbol(event.target.value)}
        className="rounded border border-[var(--pl-border)] bg-[var(--pl-bg)] px-2 py-1 text-[var(--pl-text)]"
      >
        {!symbols.some((candidate) => candidate.symbol === symbol) && <option value={symbol}>{symbol}</option>}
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

      <div className="flex overflow-hidden rounded border border-[var(--pl-border)]">
        {TIMEFRAMES.map((candidate, slot) => {
          const bondLocked = isBond && candidate !== '1D';
          return (
            <button
              key={candidate}
              type="button"
              disabled={bondLocked}
              title={bondLocked
                ? 'FRED Treasury yields are published daily'
                : `${candidate} chart (press ${slot + 1})`}
              onClick={() => useWorkspaceStore.getState().setTimeframe(candidate)}
              className={`px-2 py-1 disabled:cursor-not-allowed disabled:opacity-30 ${candidate === timeframe ? 'bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]' : 'text-[var(--pl-muted)] hover:text-[var(--pl-text)]'}`}
            >
              {candidate}
            </button>
          );
        })}
      </div>

      <div className="mx-1 h-5 w-px bg-[var(--pl-border)]" />

      <IndicatorMenu />

      <ThemeMenu />

      <div className="mx-1 h-5 w-px bg-[var(--pl-border)]" />

      {TOOLS.map((tool) => (
        <button
          key={tool.id}
          type="button"
          disabled={tool.disabled !== undefined}
          title={tool.disabled ?? (tool.action !== undefined ? tooltipFor(tool.label, tool.action) : tool.label)}
          onClick={() => useWorkspaceStore.getState().setActiveTool(tool.id)}
          className={`flex flex-col items-center rounded border px-1.5 py-0.5 leading-tight ${
            tool.id === activeTool
              ? 'border-[var(--pl-accent-border)] bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]'
              : 'border-[var(--pl-border)] text-[var(--pl-muted)] hover:text-[var(--pl-text)]'
          } disabled:cursor-not-allowed disabled:opacity-40`}
        >
          <span>{tool.label}</span>
          {tool.action !== undefined && <kbd className="text-[9px] text-[var(--pl-muted)]">{badgeFor(tool.action)}</kbd>}
        </button>
      ))}

      <button
        type="button"
        title={tooltipFor('Toggle magnet', 'toggle_magnet')}
        onClick={() => useWorkspaceStore.getState().toggleMagnet()}
        className={`flex flex-col items-center rounded border px-1.5 py-0.5 leading-tight ${
          magnetMode === 'on'
            ? 'border-[var(--pl-accent-border)] bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]'
            : 'border-[var(--pl-border)] text-[var(--pl-muted)] hover:text-[var(--pl-text)]'
        }`}
      >
        <span>Magnet</span>
        <kbd className="text-[9px] text-[var(--pl-muted)]">{badgeFor('toggle_magnet')}</kbd>
      </button>

      <div className="mx-1 h-5 w-px bg-[var(--pl-border)]" />

      <div className="flex overflow-hidden rounded border border-[var(--pl-border)]">
        <button
          type="button"
          disabled={!canUndo}
          title={tooltipFor('Undo', 'undo')}
          aria-label="Undo"
          onClick={() => useWorkspaceStore.getState().undo()}
          className="px-2 py-1 text-[var(--pl-muted)] hover:text-[var(--pl-text)] disabled:cursor-not-allowed disabled:opacity-35"
        >
          Undo
        </button>
        <button
          type="button"
          disabled={!canRedo}
          title={tooltipFor('Redo', 'redo')}
          aria-label="Redo"
          onClick={() => useWorkspaceStore.getState().redo()}
          className="border-l border-[var(--pl-border)] px-2 py-1 text-[var(--pl-muted)] hover:text-[var(--pl-text)] disabled:cursor-not-allowed disabled:opacity-35"
        >
          Redo
        </button>
      </div>

      <SymbolLogo symbol={symbol} className="h-8 w-8" />

      <span className="ml-auto hidden text-xs text-[var(--pl-muted)] xl:inline">
        <Hint />
      </span>

      <span
        className={`ml-auto text-xs xl:ml-2 ${persistenceStatus === 'error' ? 'font-medium text-[var(--pl-down)]' : 'text-[var(--pl-muted)]'}`}
      >
        {persistenceStatus === 'error' ? 'Save failed' : `${drawingCount} saved`}
      </span>

      <button
        type="button"
        title={tooltipFor('Watchlist', 'toggle_watchlist')}
        onClick={() => useWorkspaceStore.getState().toggleWatchlist()}
        className={`flex flex-col items-center rounded border px-1.5 py-0.5 leading-tight ${
          watchlistOpen
            ? 'border-[var(--pl-accent-border)] bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]'
            : 'border-[var(--pl-border)] text-[var(--pl-muted)] hover:text-[var(--pl-text)]'
        }`}
      >
        <span>Watchlist</span>
        <kbd className="text-[9px] text-[var(--pl-muted)]">{badgeFor('toggle_watchlist')}</kbd>
      </button>
    </header>
  );
}
