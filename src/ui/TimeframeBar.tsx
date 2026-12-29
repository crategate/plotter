import type { CSSProperties } from 'react';
import { INSTRUMENTS } from '../data/instruments';
import { paletteFor } from '../theme/palettes';
import { useWorkspaceStore } from '../store/workspaceStore';
import { TIMEFRAME_SLOTS } from '../types/market';

/**
 * The timeframe slots, docked right above the chart instead of the toolbar —
 * they sit next to the candles they switch. `data-tf` marks the buttons for
 * the TimeframeBleed overlay. The selector follows the active chart palette.
 */
export function TimeframeBar() {
  const symbol = useWorkspaceStore((state) => state.symbol);
  const timeframe = useWorkspaceStore((state) => state.timeframe);
  const themeId = useWorkspaceStore((state) => state.themeId);
  const palette = paletteFor(themeId);
  const isBond = INSTRUMENTS.find((instrument) => instrument.symbol === symbol)?.assetClass === 'bond';

  return (
    <div className="flex items-center gap-2 border-b border-[var(--pl-border)] bg-[var(--pl-panel)] px-3 py-1 text-sm">
      <div
        className="flex overflow-hidden rounded border"
        style={{
          '--tf-accent': palette.accent,
          '--tf-accent-soft': `color-mix(in srgb, ${palette.accent} 24%, transparent)`,
          '--tf-muted': `color-mix(in srgb, ${palette.text} 62%, transparent)`,
          borderColor: `color-mix(in srgb, ${palette.accent} 42%, ${palette.border})`,
        } as CSSProperties}
      >
        {TIMEFRAME_SLOTS.map((candidate, slot) => {
          const bondLocked = isBond && candidate !== '1D';
          return (
            <button
              key={candidate}
              type="button"
              data-tf={candidate}
              data-on={candidate === timeframe || undefined}
              disabled={bondLocked}
              title={bondLocked
                ? 'FRED Treasury yields are published daily'
                : `${candidate} chart (press ${slot + 1})`}
              onClick={() => useWorkspaceStore.getState().setTimeframe(candidate)}
              className={`pl-tf-btn px-2 py-0.5 disabled:cursor-not-allowed disabled:opacity-30 ${candidate === timeframe ? 'bg-[var(--tf-accent-soft)] font-semibold text-[var(--tf-accent)]' : 'text-[var(--tf-muted)] hover:text-[var(--tf-accent)]'}`}
            >
              {candidate}
            </button>
          );
        })}
      </div>
    </div>
  );
}
