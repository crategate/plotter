import { useEffect, useRef, useState } from 'react';
import { hotkeyLabels } from '../hotkeys/keymap';
import { useWorkspaceStore } from '../store/workspaceStore';
import { usePopEntrance } from './usePopEntrance';
import { PALETTES, paletteFor, type ChartPalette } from '../theme/palettes';

function Swatches({ palette }: { palette: ChartPalette }) {
  return (
    <span className="flex shrink-0 overflow-hidden rounded border border-[var(--pl-border)]">
      <span className="h-4 w-6" style={{ background: palette.bg }} title="background" />
      <span className="h-4 w-3" style={{ background: palette.up }} title="up" />
      <span className="h-4 w-3" style={{ background: palette.down }} title="down" />
      <span className="h-4 w-3" style={{ background: palette.accent }} title="accent" />
    </span>
  );
}

/** Toolbar dropdown: pick a palette, toggle daily rotation, open the gallery. */
export function ThemeMenu() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  usePopEntrance(panelRef, open);
  const themeId = useWorkspaceStore((state) => state.themeId);
  const themeRotation = useWorkspaceStore((state) => state.themeRotation);
  const active = paletteFor(themeId);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        title={`Theme (${hotkeyLabels('theme_next')[0] ?? ''} cycles)`}
        onClick={() => setOpen((value) => !value)}
        className={`flex items-center gap-1.5 rounded border px-2 py-1 ${
          open ? 'border-[var(--pl-accent-border)] bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]' : 'border-[var(--pl-border)] text-[var(--pl-muted)] hover:text-[var(--pl-text)]'
        }`}
      >
        <span className="inline-block h-3 w-3 rounded-sm" style={{ background: active.accent }} />
        {active.name}
      </button>
      {open && (
        <div ref={panelRef} className="pl-pop absolute left-0 top-full z-50 mt-2 w-[360px] overflow-y-auto rounded-lg border border-[var(--pl-border)] bg-[var(--pl-panel)] p-2 shadow-2xl">
          {PALETTES.map((palette) => (
            <button
              key={palette.id}
              type="button"
              title={palette.note}
              onClick={() => {
                useWorkspaceStore.getState().setTheme(palette.id);
                setOpen(false);
              }}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs ${
                palette.id === active.id
                  ? 'bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]'
                  : 'text-[var(--pl-text)] hover:bg-[var(--pl-panel-hover)]'
              }`}
            >
              <Swatches palette={palette} />
              <span className="font-medium">{palette.name}</span>
              {palette.id === active.id && <span className="ml-auto text-[10px] text-[var(--pl-muted)]">active</span>}
            </button>
          ))}
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--pl-border)] px-1 pt-2">
            <label className="flex items-center gap-1.5 text-[11px] text-[var(--pl-muted)]">
              <input
                type="checkbox"
                checked={themeRotation}
                onChange={() => useWorkspaceStore.getState().toggleThemeRotation()}
                className="accent-[var(--pl-accent)]"
              />
              New theme daily
            </label>
            <a
              href="/?gallery=1"
              target="_blank"
              rel="noreferrer"
              className="rounded px-1.5 py-0.5 text-[11px] text-[var(--pl-accent)] hover:bg-[var(--pl-accent-soft)]"
            >
              Open gallery ↗
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
