import { useEffect, useRef, type CSSProperties } from 'react';
import { registerDevAction } from '../devtools/devPanelStore';
import { previewBankSwitch } from './bankMotion';
import { useInterlockBank } from './interlock';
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
  const tfBankRef = useRef<HTMLDivElement>(null);
  useInterlockBank(tfBankRef, timeframe);
  useEffect(() => registerDevAction('buttons.replay', () => {
    document.querySelectorAll<HTMLElement>('[data-interlock]').forEach((bank) => previewBankSwitch(bank));
  }), []);

  return (
    <div className="pl-console flex items-center gap-2 border-b border-line px-3 py-1 text-title">
      <div
        ref={tfBankRef}
        data-interlock
        role="group"
        aria-label="Timeframe"
        className="pl-key-bank"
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
              className={`pl-key w-11 min-w-0 justify-center whitespace-nowrap px-1 py-0.5 disabled:cursor-not-allowed disabled:opacity-30 ${candidate === timeframe ? 'font-semibold' : ''}`}
            >
              {candidate}
            </button>
          );
        })}
      </div>
    </div>
  );
}
