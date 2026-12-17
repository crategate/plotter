import { matchPatterns } from '../drawings/harmonics';
import { labelChord } from '../hotkeys/keymap';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { DrawingKind } from '../types/drawing';

const KIND_LABELS: Record<DrawingKind, string> = {
  horizontal_line: 'Horizontal Line',
  vertical_line: 'Vertical Line',
  trendline: 'Trendline',
  fib_retracement: 'Fib Retracement',
  fib_timezone: 'Fib Timezone',
  measure: 'Measure',
  harmonic_xabcd: 'Harmonic XABCD',
};

/**
 * Floating TradingView-style bar shown only when a drawing on the active symbol
 * is selected. Subscribes only to durable store state (never pointermove).
 */
export function SelectionBar() {
  const symbol = useWorkspaceStore((state) => state.symbol);
  const selectedId = useWorkspaceStore((state) => state.selectedDrawingId);
  const drawing = useWorkspaceStore((state) =>
    selectedId === null
      ? undefined
      : state.drawings.find((candidate) => candidate.id === selectedId && candidate.symbol === symbol),
  );

  if (drawing === undefined) return null;

  const store = useWorkspaceStore.getState();
  const harmonicMatches =
    drawing.kind === 'harmonic_xabcd'
      ? matchPatterns(drawing.anchors)
          .filter((match) => match.complete)
          .map((match) => match.name)
      : [];

  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center">
      <div
        role="toolbar"
        aria-label="Selected drawing"
        className="pointer-events-auto flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900/95 px-2.5 py-1 text-xs text-zinc-200 shadow-lg backdrop-blur"
      >
        <span className="font-medium text-zinc-100">{KIND_LABELS[drawing.kind]}</span>

        {drawing.kind === 'harmonic_xabcd' && harmonicMatches.length > 0 && (
          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300">
            {harmonicMatches.join(' / ')}
          </span>
        )}

        {drawing.kind === 'trendline' && (
          <>
            <div className="mx-0.5 h-4 w-px bg-zinc-700" />
            <button
              type="button"
              onClick={() => store.updateTrendline(drawing.id, { extendLeft: !drawing.extendLeft })}
              className={`rounded border px-1.5 py-0.5 ${
                drawing.extendLeft
                  ? 'border-sky-500/50 bg-sky-500/20 text-sky-300'
                  : 'border-zinc-700 text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Extend L
            </button>
            <button
              type="button"
              onClick={() => store.updateTrendline(drawing.id, { extendRight: !drawing.extendRight })}
              className={`rounded border px-1.5 py-0.5 ${
                drawing.extendRight
                  ? 'border-sky-500/50 bg-sky-500/20 text-sky-300'
                  : 'border-zinc-700 text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Extend R
            </button>
          </>
        )}

        <div className="mx-0.5 h-4 w-px bg-zinc-700" />

        <button
          type="button"
          title={`Copy (${labelChord('Mod+C')})`}
          onClick={() => store.copySelected()}
          className="rounded px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          Copy
        </button>
        <button
          type="button"
          title="Duplicate (Shift+D)"
          onClick={() => store.duplicateSelected()}
          className="rounded px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          Duplicate
        </button>
        <button
          type="button"
          title="Delete (Delete / Backspace)"
          onClick={() => store.removeDrawing(drawing.id)}
          className="rounded px-1.5 py-0.5 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300"
        >
          Delete
        </button>
      </div>
    </div>
  );
}
