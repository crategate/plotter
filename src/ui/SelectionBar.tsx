import { useEffect, useRef, useState } from 'react';
import { matchPatterns } from '../drawings/harmonics';
import { labelChord } from '../hotkeys/keymap';
import { usePopEntrance } from './usePopEntrance';
import { useWorkspaceStore } from '../store/workspaceStore';
import { paletteFor } from '../theme/palettes';
import { type DrawingKind, type DrawingStyle } from '../types/drawing';

const KIND_LABELS: Record<DrawingKind, string> = {
  horizontal_line: 'Horizontal Line',
  vertical_line: 'Vertical Line',
  trendline: 'Trendline',
  fib_retracement: 'Fib Retracement',
  fib_timezone: 'Fib Timezone',
  measure: 'Measure',
  harmonic_xabcd: 'Harmonic XABCD',
};

/** Fixed swatch set, TradingView-style: absolute colors that work on every theme. */
const SWATCHES: readonly (string | null)[] = [
  null,
  '#2962ff',
  '#26a69a',
  '#ef5350',
  '#fbbf24',
  '#ff9800',
  '#e91e63',
  '#ab47bc',
  '#00bcd4',
  '#ffffff',
  '#787b86',
];

type StyleChannel = 'line' | 'fill' | 'text';

/** Drawings with shaded areas expose fill + opacity controls. */
function hasFillArea(kind: DrawingKind): boolean {
  return kind === 'fib_retracement' || kind === 'harmonic_xabcd' || kind === 'measure';
}

/** Drawings with text labels expose a text color control. */
function hasLabels(kind: DrawingKind): boolean {
  return hasFillArea(kind) || kind === 'fib_timezone';
}

const DEFAULT_FILL_OPACITY: Record<DrawingKind, number> = {
  horizontal_line: 0,
  vertical_line: 0,
  trendline: 0,
  fib_retracement: 0,
  fib_timezone: 0,
  measure: 0.18,
  harmonic_xabcd: 0.16,
};

interface SwatchButtonProps {
  label: string;
  title: string;
  color: string;
  active: boolean;
  onOpen(): void;
}

function SwatchButton({ label, title, color, active, onOpen }: SwatchButtonProps) {
  return (
    <button
      type="button"
      title={title}
      onClick={onOpen}
      className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${
        active ? 'border-[var(--pl-accent-border)] bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]' : 'border-[var(--pl-border)] text-[var(--pl-muted)] hover:text-[var(--pl-text)]'
      }`}
    >
      <span className="inline-block h-3 w-3 rounded-sm border border-[var(--pl-border)]" style={{ background: color }} />
      {label}
    </button>
  );
}

interface StylePanelProps {
  channel: StyleChannel;
  /** The channel's override, or null when it follows the theme. */
  value: string | null;
  onPick(color: string | null): void;
}

function StylePanel({ channel, value, onPick }: StylePanelProps) {
  return (
    <div className="absolute left-1/2 top-full z-30 mt-1 -translate-x-1/2 rounded-md border border-[var(--pl-border)] bg-[var(--pl-panel)] p-2 shadow-xl">
      <div className="grid grid-cols-6 gap-1">
        {SWATCHES.map((swatch) => (
          <button
            key={swatch ?? 'auto'}
            type="button"
            title={swatch === null ? 'Follow theme' : swatch}
            onClick={() => onPick(swatch)}
            className={`h-6 w-6 rounded border ${
              swatch === value ? 'border-[var(--pl-accent)] ring-1 ring-[var(--pl-accent)]' : 'border-[var(--pl-border)]'
            }`}
            style={swatch === null ? undefined : { background: swatch }}
          >
            {swatch === null && <span className="text-[10px] text-[var(--pl-muted)]">A</span>}
          </button>
        ))}
      </div>
      <div className="mt-1 text-center text-[10px] text-[var(--pl-muted)]">{channel} color — A follows the theme</div>
    </div>
  );
}

/**
 * Floating TradingView-style bar shown only when a drawing on the active symbol
 * is selected. Style overrides win over the theme; the Auto swatch hands a
 * channel back to the palette, and Reset clears every override.
 */
export function SelectionBar() {
  const themeId = useWorkspaceStore((state) => state.themeId);
  const symbol = useWorkspaceStore((state) => state.symbol);
  const selectedId = useWorkspaceStore((state) => state.selectedDrawingId);
  const drawing = useWorkspaceStore((state) =>
    selectedId === null
      ? undefined
      : state.drawings.find((candidate) => candidate.id === selectedId && candidate.symbol === symbol),
  );
  const [panel, setPanel] = useState<StyleChannel | null>(null);
  // Local opacity while the slider is being dragged, so one drag is one undo step.
  const [liveOpacity, setLiveOpacity] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const closeOnOutsidePointer = (event: PointerEvent): void => {
    if (!rootRef.current?.contains(event.target as Node)) setPanel(null);
  };
  useEffect(() => {
    if (panel === null) return;
    window.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => window.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [panel]);

  usePopEntrance(rootRef, drawing !== undefined);

  if (drawing === undefined) return null;

  const store = useWorkspaceStore.getState();
  const palette = paletteFor(themeId);
  const style = drawing.style;
  const fillKind = hasFillArea(drawing.kind);
  const labelKind = hasLabels(drawing.kind);
  const fillOpacity = Math.round((style?.fillOpacity ?? DEFAULT_FILL_OPACITY[drawing.kind]) * 100);
  const overrides: Record<StyleChannel, string | null> = {
    line: style?.line ?? null,
    fill: style?.fill ?? null,
    text: style?.text ?? null,
  };
  const followColors: Record<StyleChannel, string> = {
    line: palette.accent,
    fill: palette.accent2 ?? palette.accent,
    text: palette.text,
  };

  const harmonicMatches =
    drawing.kind === 'harmonic_xabcd'
      ? matchPatterns(drawing.anchors)
          .filter((match) => match.complete)
          .map((match) => match.name)
      : [];

  const apply = (patch: Partial<DrawingStyle> | null) => store.updateDrawingStyle(drawing.id, patch);
  const commitOpacity = (): void => {
    if (liveOpacity === null) return;
    apply({ fillOpacity: liveOpacity / 100 });
    setLiveOpacity(null);
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center">
      <div
        ref={rootRef}
        role="toolbar"
        aria-label="Selected drawing"
        className="pl-pop pointer-events-auto relative flex items-center gap-1.5 rounded-md border border-[var(--pl-border)] bg-[var(--pl-panel)]/95 px-2.5 py-1 text-xs text-[var(--pl-text)] shadow-lg backdrop-blur"
      >
        <span className="font-medium text-[var(--pl-text)]">{KIND_LABELS[drawing.kind]}</span>

        {drawing.kind === 'harmonic_xabcd' && harmonicMatches.length > 0 && (
          <span className="rounded bg-[var(--pl-up-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--pl-up)]">
            {harmonicMatches.join(' / ')}
          </span>
        )}

        {drawing.kind === 'trendline' && (
          <>
            <div className="mx-0.5 h-4 w-px bg-[var(--pl-border)]" />
            <button
              type="button"
              onClick={() => store.updateTrendline(drawing.id, { extendLeft: !drawing.extendLeft })}
              className={`rounded border px-1.5 py-0.5 ${
                drawing.extendLeft
                  ? 'border-[var(--pl-accent-border)] bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]'
                  : 'border-[var(--pl-border)] text-[var(--pl-muted)] hover:text-[var(--pl-text)]'
              }`}
            >
              Extend L
            </button>
            <button
              type="button"
              onClick={() => store.updateTrendline(drawing.id, { extendRight: !drawing.extendRight })}
              className={`rounded border px-1.5 py-0.5 ${
                drawing.extendRight
                  ? 'border-[var(--pl-accent-border)] bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]'
                  : 'border-[var(--pl-border)] text-[var(--pl-muted)] hover:text-[var(--pl-text)]'
              }`}
            >
              Extend R
            </button>
          </>
        )}

        <div className="mx-0.5 h-4 w-px bg-[var(--pl-border)]" />

        <SwatchButton label="Line" title="Line color" color={overrides.line ?? followColors.line} active={overrides.line !== null} onOpen={() => setPanel(panel === 'line' ? null : 'line')} />
        {fillKind && <SwatchButton label="Fill" title="Fill color" color={overrides.fill ?? followColors.fill} active={overrides.fill !== null} onOpen={() => setPanel(panel === 'fill' ? null : 'fill')} />}
        {labelKind && <SwatchButton label="Text" title="Label text color" color={overrides.text ?? followColors.text} active={overrides.text !== null} onOpen={() => setPanel(panel === 'text' ? null : 'text')} />}

        {panel !== null && (
          <StylePanel channel={panel} value={overrides[panel]} onPick={(color) => { apply({ [panel]: color ?? undefined }); setPanel(null); }} />
        )}

        {fillKind && (
          <label className="flex items-center gap-1 text-[10px] text-[var(--pl-muted)]" title="Fill opacity">
            <input
              type="range"
              min={0}
              max={90}
              step={5}
              value={liveOpacity ?? fillOpacity}
              aria-label="Fill opacity percent"
              onChange={(event) => setLiveOpacity(Number(event.target.value))}
              onPointerUp={commitOpacity}
              onKeyUp={commitOpacity}
              className="w-16 accent-[var(--pl-accent)]"
            />
            {liveOpacity ?? fillOpacity}%
          </label>
        )}

        <label className="flex items-center gap-1 text-[10px] text-[var(--pl-muted)]" title="Line width">
          W
          <input
            type="range"
            min={1}
            max={4}
            step={1}
            value={style?.lineWidth ?? 1}
            aria-label="Line width"
            onChange={(event) => apply({ lineWidth: Number(event.target.value) })}
            className="w-12 accent-[var(--pl-accent)]"
          />
        </label>

        {style !== undefined && (
          <button
            type="button"
            title="Reset to theme colors"
            onClick={() => apply(null)}
            className="rounded px-1.5 py-0.5 text-[11px] text-[var(--pl-muted)] hover:text-[var(--pl-text)]"
          >
            Reset
          </button>
        )}

        <div className="mx-0.5 h-4 w-px bg-[var(--pl-border)]" />

        <button
          type="button"
          title={`Copy (${labelChord('Mod+C')})`}
          onClick={() => store.copySelected()}
          className="rounded px-1.5 py-0.5 text-[var(--pl-muted)] hover:bg-[var(--pl-panel-hover)] hover:text-[var(--pl-text)]"
        >
          Copy
        </button>
        <button
          type="button"
          title="Duplicate (Shift+D)"
          onClick={() => store.duplicateSelected()}
          className="rounded px-1.5 py-0.5 text-[var(--pl-muted)] hover:bg-[var(--pl-panel-hover)] hover:text-[var(--pl-text)]"
        >
          Duplicate
        </button>
        <button
          type="button"
          title="Delete (Delete / Backspace)"
          onClick={() => store.removeDrawing(drawing.id)}
          className="rounded px-1.5 py-0.5 text-[var(--pl-down)] hover:bg-[var(--pl-down-soft)]"
        >
          Delete
        </button>
      </div>
    </div>
  );
}
