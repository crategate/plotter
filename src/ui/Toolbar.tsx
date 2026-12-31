import { useEffect, useMemo, useRef, useState } from 'react';
import { useInterlockBank } from './interlock';
import { datafeed } from '../data';
import { ASSET_CLASS_NAMES } from '../data/instruments';
import { hotkeyLabels, labelChord, type HotkeyAction } from '../hotkeys/keymap';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { ToolId } from '../types/drawing';
import { IndicatorMenu } from './IndicatorMenu';
import { ToolIcon } from './toolIcons';
import { SymbolLogo } from './SymbolLogo';
import { ThemeMenu } from './ThemeMenu';
import type { AssetClass, SymbolInfo } from '../types/market';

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
  { id: 'fib_channel', label: 'Fib Ch', action: 'tool_fib_channel' },
  { id: 'measure', label: 'Measure', action: 'tool_measure' },
  { id: 'harmonic_w', label: 'Harm W', action: 'tool_harmonic_w' },
  { id: 'harmonic_m', label: 'Harm M', action: 'tool_harmonic_m' },
];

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
  if (activeTool === 'fib_channel') return <span>Click bottom-left, then the far-right end of the baseline, then lift to set channel height. Esc cancels.</span>;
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
  const activeTool = useWorkspaceStore((state) => state.activeTool);
  const magnetMode = useWorkspaceStore((state) => state.magnetMode);
  const logScale = useWorkspaceStore((state) => state.logScale);
  const watchlistOpen = useWorkspaceStore((state) => state.watchlistOpen);
  const canUndo = useWorkspaceStore((state) => state.past.length > 0);
  const canRedo = useWorkspaceStore((state) => state.future.length > 0);
  const drawingCount = useWorkspaceStore((state) => state.drawings.length);
  const persistenceStatus = useWorkspaceStore((state) => state.persistenceStatus);
  const [symbols, setSymbols] = useState<SymbolInfo[]>([]);
  const toolsBankRef = useRef<HTMLDivElement>(null);
  useInterlockBank(toolsBankRef, activeTool);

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
    <header className="pl-toolbar pl-console flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-title">
      <span className="mr-2 font-semibold tracking-tight text-ink">Plotter</span>

      <select
        aria-label="Symbol"
        value={symbol}
        onChange={(event) => useWorkspaceStore.getState().setSymbol(event.target.value)}
        className="rounded-tight border border-line bg-canvas px-2 py-1 text-ink"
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

      <div className="mx-1 h-5 w-px bg-[var(--pl-border)]" />

      <IndicatorMenu />

      <ThemeMenu />

      <button
        type="button"
        aria-pressed={logScale}
        data-on={logScale}
        title="Toggle logarithmic price scale (main chart only — RSI, ADX and MACD stay linear)"
        onClick={() => useWorkspaceStore.getState().toggleLogScale()}
        className="pl-key px-2 py-1 leading-tight"
      >
        <span className="pl-lamp mr-1" data-on={logScale} aria-hidden="true" />
        {logScale ? 'Log' : 'Linear'}
      </button>

      <div className="mx-1 h-5 w-px bg-[var(--pl-border)]" />

      <div ref={toolsBankRef} data-interlock className="pl-key-bank" role="group" aria-label="Drawing tools">
        {TOOLS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            disabled={tool.disabled !== undefined}
            title={tool.disabled ?? (tool.action !== undefined ? tooltipFor(tool.label, tool.action) : tool.label)}
            data-on={tool.id === activeTool}
            aria-pressed={tool.id === activeTool}
            onClick={() => useWorkspaceStore.getState().setActiveTool(tool.id)}
            className="pl-key flex w-20 min-w-0 flex-col items-center px-1 py-0.5 leading-tight disabled:opacity-40"
          >
            <span className="flex items-center gap-1 whitespace-nowrap"><ToolIcon id={tool.id} />{tool.label}</span>
            {tool.action !== undefined && <kbd>{badgeFor(tool.action)}</kbd>}
          </button>
        ))}
      </div>

      <button
        type="button"
        title={tooltipFor('Toggle magnet', 'toggle_magnet')}
        aria-pressed={magnetMode === 'on'}
        data-on={magnetMode === 'on'}
        onClick={() => useWorkspaceStore.getState().toggleMagnet()}
        className="pl-key flex flex-col px-1.5 py-0.5 leading-tight"
      >
        <span>Magnet</span>
        <kbd>{badgeFor('toggle_magnet')}</kbd>
      </button>

      <div className="mx-1 h-5 w-px bg-[var(--pl-border)]" />

      <div className="pl-key-bank" role="group" aria-label="Edit history">
        <button
          type="button"
          disabled={!canUndo}
          title={tooltipFor('Undo', 'undo')}
          aria-label="Undo"
          onClick={() => useWorkspaceStore.getState().undo()}
          className="pl-key px-2 py-1 disabled:opacity-35"
        >
          Undo
        </button>
        <button
          type="button"
          disabled={!canRedo}
          title={tooltipFor('Redo', 'redo')}
          aria-label="Redo"
          onClick={() => useWorkspaceStore.getState().redo()}
          className="pl-key px-2 py-1 disabled:opacity-35"
        >
          Redo
        </button>
      </div>

      <SymbolLogo symbol={symbol} className="h-8 w-8" />

      <span className="ml-auto hidden text-body text-dim xl:inline">
        <Hint />
      </span>

      <span
        className={`ml-auto text-body xl:ml-2 ${persistenceStatus === 'error' ? 'font-medium text-bear' : 'text-dim'}`}
      >
        {persistenceStatus === 'error' ? 'Save failed' : `${drawingCount} saved`}
      </span>

      <button
        type="button"
        title={tooltipFor('Watchlist', 'toggle_watchlist')}
        aria-pressed={watchlistOpen}
        data-on={watchlistOpen}
        onClick={() => useWorkspaceStore.getState().toggleWatchlist()}
        className="pl-key flex flex-col px-1.5 py-0.5 leading-tight"
      >
        <span>Watchlist</span>
        <kbd>{badgeFor('toggle_watchlist')}</kbd>
      </button>
    </header>
  );
}
