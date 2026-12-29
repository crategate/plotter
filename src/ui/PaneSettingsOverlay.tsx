import { useEffect, useRef } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import { INDICATOR_LABELS, PANE_INDICATORS, type IndicatorConfig } from '../types/indicator';
import { Parameters } from './IndicatorMenu';
import { usePopEntrance } from './usePopEntrance';

/** Which indicator configs live on a chart pane: overlays on the candle pane, one fixed kind per lower pane. */
export function indicatorsForPane(paneIndex: number, indicators: readonly IndicatorConfig[]): IndicatorConfig[] {
  if (paneIndex <= 0) return indicators.filter((config) => config.kind === 'sma' || config.kind === 'ema' || config.kind === 'bollinger');
  const kind = [...PANE_INDICATORS].filter(({ kind: candidate }) => indicators.some((config) => config.kind === candidate && config.enabled))[paneIndex - 1]?.kind;
  return kind === undefined ? [] : indicators.filter((config) => config.kind === kind);
}

function paneLabel(paneIndex: number, indicators: readonly IndicatorConfig[]): string {
  if (paneIndex <= 0) return 'Main pane';
  const configs = indicatorsForPane(paneIndex, indicators);
  return configs.length > 0 ? INDICATOR_LABELS[configs[0]!.kind] : 'Pane';
}

/**
 * Mode-based UX: Ctrl+, toggles the settings of the pane under the
 * mouse (or the keyboard-focused one); Ctrl+J/K step focus between panes.
 * A floating panel over the chart, closed by Ctrl+, again, Escape or an
 * outside click.
 */
export function PaneSettingsOverlay() {
  const open = useWorkspaceStore((state) => state.paneSettingsOpen);
  const hovered = useWorkspaceStore((state) => state.hoveredPaneIndex);
  const focused = useWorkspaceStore((state) => state.focusedPaneIndex);
  const indicators = useWorkspaceStore((state) => state.indicators);
  const rootRef = useRef<HTMLDivElement>(null);
  usePopEntrance(rootRef, open);

  const paneIndex = hovered ?? focused;
  const paneIndicators = indicatorsForPane(paneIndex, indicators);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) useWorkspaceStore.getState().setPaneSettingsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') useWorkspaceStore.getState().setPaneSettingsOpen(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', escape);
    };
  }, [open]);

  if (!open || paneIndicators.length === 0) return null;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={`${paneLabel(paneIndex, indicators)} settings`}
      className="pl-pop absolute right-3 top-3 z-40 w-[300px] rounded-lg border border-[var(--pl-accent-border)] bg-[var(--pl-panel)] p-2 text-sm shadow-2xl"
    >
      <div className="mb-1 flex items-center px-1">
        <span className="text-xs font-medium text-[var(--pl-text)]">{paneLabel(paneIndex, indicators)}</span>
        <span className="ml-auto text-[10px] text-[var(--pl-muted)]">Ctrl+, close · Ctrl+J/K focus</span>
      </div>
      {paneIndicators.map((indicator) => (
        <div key={indicator.id} className="mb-1 rounded border border-[var(--pl-border)] p-2 last:mb-0">
          <div className="flex items-center gap-2">
            <input
              aria-label={`Enable ${INDICATOR_LABELS[indicator.kind]}`}
              type="checkbox"
              checked={indicator.enabled}
              onChange={() => useWorkspaceStore.getState().toggleIndicator(indicator.id)}
              className="accent-[var(--pl-accent)]"
            />
            <span className="text-xs text-[var(--pl-text)]">{INDICATOR_LABELS[indicator.kind]}</span>
            <button
              type="button"
              aria-label={`Remove ${INDICATOR_LABELS[indicator.kind]}`}
              onClick={() => useWorkspaceStore.getState().removeIndicator(indicator.id)}
              className="ml-auto text-[var(--pl-muted)] hover:text-[var(--pl-down)]"
            >
              ×
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2 pl-5">
            <Parameters indicator={indicator} update={useWorkspaceStore.getState().updateIndicator} />
          </div>
        </div>
      ))}
      {paneIndex <= 0 && (
        <div className="mt-1 flex gap-1 px-1">
          <button type="button" onClick={() => useWorkspaceStore.getState().addIndicator('sma')} className="rounded border border-[var(--pl-border)] px-1.5 py-0.5 text-[11px] text-[var(--pl-muted)] hover:text-[var(--pl-text)]">+ SMA</button>
          <button type="button" onClick={() => useWorkspaceStore.getState().addIndicator('ema')} className="rounded border border-[var(--pl-border)] px-1.5 py-0.5 text-[11px] text-[var(--pl-muted)] hover:text-[var(--pl-text)]">+ EMA</button>
        </div>
      )}
    </div>
  );
}
