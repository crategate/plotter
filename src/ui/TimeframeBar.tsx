import { INSTRUMENTS } from '../data/instruments';
import { useWorkspaceStore } from '../store/workspaceStore';
import { TIMEFRAME_SLOTS } from '../types/market';

/**
 * The timeframe slots, docked right above the chart instead of the toolbar —
 * they sit next to the candles they switch. `data-tf` marks the buttons for
 * the TimeframeBleed overlay, which no longer searches `header button`.
 */
export function TimeframeBar() {
  const symbol = useWorkspaceStore((state) => state.symbol);
  const timeframe = useWorkspaceStore((state) => state.timeframe);
  const isBond = INSTRUMENTS.find((instrument) => instrument.symbol === symbol)?.assetClass === 'bond';

  return (
    <div className="flex items-center gap-2 border-b border-[var(--pl-border)] bg-[var(--pl-panel)] px-3 py-1 text-sm">
      <div className="flex overflow-hidden rounded border border-[var(--pl-border)]">
        {TIMEFRAME_SLOTS.map((candidate, slot) => {
          const bondLocked = isBond && candidate !== '1D';
          return (
            <button
              key={candidate}
              type="button"
              data-tf={candidate}
              disabled={bondLocked}
              title={bondLocked
                ? 'FRED Treasury yields are published daily'
                : `${candidate} chart (press ${slot + 1})`}
              onClick={() => useWorkspaceStore.getState().setTimeframe(candidate)}
              className={`px-2 py-0.5 disabled:cursor-not-allowed disabled:opacity-30 ${candidate === timeframe ? 'bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]' : 'text-[var(--pl-muted)] hover:text-[var(--pl-text)]'}`}
            >
              {candidate}
            </button>
          );
        })}
      </div>
    </div>
  );
}
