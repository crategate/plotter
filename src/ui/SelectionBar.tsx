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
  fib_channel: 'Fib Channel',
  fib_speed_fan: 'Fib Speed Fan',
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
  return hasFillArea(kind) || kind === 'fib_timezone' || kind === 'fib_speed_fan';
}

const DEFAULT_FILL_OPACITY: Record<DrawingKind, number> = {
  horizontal_line: 0,
  vertical_line: 0,
  trendline: 0,
  fib_retracement: 0,
  fib_timezone: 0,
  fib_channel: 0,
  fib_speed_fan: 0,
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
      className={`flex items-center gap-1 rounded-tight border px-1.5 py-0.5 text-caption ${
        active ? 'border-accent-line bg-accent-soft text-accent' : 'border-line text-dim hover:text-ink'
      }`}
    >
      <span className="inline-block h-3 w-3 rounded-tight border border-line" style={{ background: color }} />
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
    <div className="absolute left-1/2 top-full z-30 mt-1 -translate-x-1/2 rounded-soft border border-line bg-panel p-2 shadow-elev">
      <div className="grid grid-cols-6 gap-1">
        {SWATCHES.map((swatch) => (
          <button
            key={swatch ?? 'auto'}
            type="button"
            title={swatch === null ? 'Follow theme' : swatch}
            onClick={() => onPick(swatch)}
            className={`h-6 w-6 rounded-tight border ${
              swatch === value ? 'border-accent ring-1 ring-accent' : 'border-line'
            }`}
            style={swatch === null ? undefined : { background: swatch }}
          >
            {swatch === null && <span className="text-micro text-dim">A</span>}
          </button>
        ))}
      </div>
      <div className="mt-1 text-center text-micro text-dim">{channel} color — A follows the theme</div>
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
  const [liveDrawingOpacity, setLiveDrawingOpacity] = useState<number | null>(null);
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
  const drawingOpacity = Math.round((style?.opacity ?? 1) * 100);
  const commitDrawingOpacity = (): void => {
    if (liveDrawingOpacity === null) return;
    apply({ opacity: liveDrawingOpacity / 100 });
    setLiveDrawingOpacity(null);
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center">
      <div
        ref={rootRef}
        role="toolbar"
        aria-label="Selected drawing"
        className="pl-pop pointer-events-auto relative flex items-center gap-1.5 rounded-soft border border-line bg-panel/95 px-2.5 py-1 text-body text-ink shadow-elev backdrop-blur"
      >
        <span className="font-medium text-ink">{KIND_LABELS[drawing.kind]}</span>

        {drawing.kind === 'harmonic_xabcd' && harmonicMatches.length > 0 && (
          <span className="rounded-tight bg-[var(--pl-up-soft)] px-1.5 py-0.5 text-caption font-medium text-bull">
            {harmonicMatches.join(' / ')}
          </span>
        )}

        {(drawing.kind === 'trendline' || drawing.kind === 'fib_channel') && (
          <>
            <div className="mx-0.5 h-4 w-px bg-[var(--pl-border)]" />
            <button
              type="button"
              onClick={() => store.updateTrendline(drawing.id, { extendLeft: !drawing.extendLeft })}
              className={`rounded-tight border px-1.5 py-0.5 ${
                drawing.extendLeft
                  ? 'border-accent-line bg-accent-soft text-accent'
                  : 'border-line text-dim hover:text-ink'
              }`}
            >
              Extend L
            </button>
            <button
              type="button"
              onClick={() => store.updateTrendline(drawing.id, { extendRight: !drawing.extendRight })}
              className={`rounded-tight border px-1.5 py-0.5 ${
                drawing.extendRight
                  ? 'border-accent-line bg-accent-soft text-accent'
                  : 'border-line text-dim hover:text-ink'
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
          <label className="flex items-center gap-1 text-micro text-dim" title="Fill opacity">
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
              className="pl-fader w-16"
            />
            {liveOpacity ?? fillOpacity}%
          </label>
        )}

        <label className="flex items-center gap-1 text-micro text-dim" title="Drawing opacity — also applies to the next drawing you draw">
          Op
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            value={liveDrawingOpacity ?? drawingOpacity}
            aria-label="Drawing opacity percent"
            onChange={(event) => setLiveDrawingOpacity(Number(event.target.value))}
            onPointerUp={commitDrawingOpacity}
            onKeyUp={commitDrawingOpacity}
            className="pl-fader w-14"
          />
          <span className="tabular-nums">{liveDrawingOpacity ?? drawingOpacity}%</span>
        </label>

        <label className="flex items-center gap-1 text-micro text-dim" title="Line width">
          W
          <input
            type="range"
            min={1}
            max={4}
            step={1}
            value={style?.lineWidth ?? 1}
            aria-label="Line width"
            onChange={(event) => apply({ lineWidth: Number(event.target.value) })}
            className="pl-fader w-12"
          />
        </label>

        {style !== undefined && (
          <button
            type="button"
            title="Reset to theme colors"
            onClick={() => apply(null)}
            className="rounded-tight px-1.5 py-0.5 text-caption text-dim hover:text-ink"
          >
            Reset
          </button>
        )}

        <div className="mx-0.5 h-4 w-px bg-[var(--pl-border)]" />

        <button
          type="button"
          title={`Copy (${labelChord('Mod+C')})`}
          onClick={() => store.copySelected()}
          className="rounded-tight px-1.5 py-0.5 text-dim hover:bg-raised hover:text-ink"
        >
          Copy
        </button>
        <button
          type="button"
          title="Duplicate (Shift+D)"
          onClick={() => store.duplicateSelected()}
          className="rounded-tight px-1.5 py-0.5 text-dim hover:bg-raised hover:text-ink"
        >
          Duplicate
        </button>
        <button
          type="button"
          title="Delete (Delete / Backspace)"
          onClick={() => store.removeDrawing(drawing.id)}
          className="rounded-tight px-1.5 py-0.5 text-bear hover:bg-[var(--pl-down-soft)]"
        >
          Delete
        </button>
      </div>
    </div>
  );
}
