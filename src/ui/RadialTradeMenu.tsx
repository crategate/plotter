import { useEffect, useReducer, useState } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import { dryRunExecutor } from '../trading/executor';
import { SIDE_LABEL, formatUsd } from '../trading/platforms';
import {
  buildTicket,
  initRadialState,
  pickCount,
  pickTrail,
  radialReducer,
  sectorClipPath,
  sectorLabelPos,
} from '../trading/radialMenu';
import type { PlatformId, TradeSide } from '../types/trading';

/**
 * Brand marks for the platform ring — simple monogram chips (logo imagery,
 * not chrome, so brand hues are data like ThemeMenu swatches). Swap in real
 * vector marks when the adapters land.
 */
const PLATFORM_BRAND: Record<PlatformId, { color: string; letter: string }> = {
  fidelity: { color: '#3f9e4d', letter: 'F' },
  jupiter: { color: '#5fd4a5', letter: 'J' },
  phoenix: { color: '#f2803b', letter: 'P' },
  hyperliquid: { color: '#6fe3cd', letter: 'H' },
};

function PlatformMark({ id, size }: { id: PlatformId; size: number }) {
  const { color, letter } = PLATFORM_BRAND[id];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="6" fill={color} />
      <text x="12" y="13" textAnchor="middle" dominantBaseline="middle" fontWeight="700" fontSize="13" fill="#10141a">
        {letter}
      </text>
    </svg>
  );
}

/** Bull/bear phosphor tone for a direction readout. */
function sideTone(side: TradeSide | undefined): 'bull' | 'bear' | undefined {
  if (side === undefined) return undefined;
  return side === 'long' || side === 'buy' ? 'bull' : 'bear';
}

/**
 * CS2-style radial buy menu (Shift+T). One ring per decision — platform,
 * contract, size, leverage (perps), direction — with the hovered option
 * rendered big in the middle; the last pick arms the center FIRE readout.
 * Flow logic lives in src/trading/radialMenu.ts (pure, unit-tested).
 */
export function RadialTradeMenu() {
  const open = useWorkspaceStore((state) => state.tradeMenuOpen);
  const [state, dispatch] = useReducer(radialReducer, undefined, initRadialState);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // Fresh flow every time the menu opens.
  useEffect(() => {
    if (open) {
      dispatch({ type: 'reset' });
      setHoveredId(null);
    }
  }, [open]);

  // Capture-phase keys while open: Esc walks back a ring (closing once the
  // flow is empty), Shift+T closes, and everything else is swallowed so chart
  // hotkeys never fire underneath the menu.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      event.stopPropagation();
      if (event.key === 'Escape' && !event.repeat) {
        if (pickCount(state.picks) === 0) useWorkspaceStore.getState().setTradeMenuOpen(false);
        else dispatch({ type: 'back' });
      } else if (event.shiftKey && event.code === 'KeyT') {
        useWorkspaceStore.getState().setTradeMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, state.picks]);

  const ring = state.ring;
  const armed = ring === null;
  const hovered = ring?.options.find((option) => option.id === hoveredId) ?? null;
  const trail = pickTrail(state.picks);

  const fire = (): void => {
    const store = useWorkspaceStore.getState();
    const ticket = buildTicket(state.picks, store.symbol);
    if (ticket === null) return;
    store.recordTrade(ticket);
    void dryRunExecutor.execute(ticket);
    store.setTradeMenuOpen(false);
  };

  const bigLine = armed ? 'FIRE' : hovered !== null ? hovered.centerLabel : (ring?.title ?? '');
  const metaLine = armed
    ? [SIDE_LABEL[state.picks.side ?? 'long'], formatUsd(state.picks.sizeUsd ?? 0), state.picks.leverage !== undefined && state.picks.leverage > 1 ? `${state.picks.leverage}x` : '']
        .filter(Boolean)
        .join(' · ')
    : hovered !== null
      ? hovered.centerMeta
      : 'Hover a slot';
  const tone = armed ? undefined : sideTone(hovered?.pick.side);

  return (
    <div className="pl-radial" data-open={open}>
      <div className="pl-radial-stack">
        <div key={ring?.id ?? 'armed'} className="pl-radial-title" aria-hidden={!open}>
          {armed ? 'Armed' : ring.title}
        </div>
        <div className="pl-radial-plate" role="dialog" aria-label="Trade execution">
          <div
            key={ring?.id ?? 'armed-ring'}
            className="pl-radial-ring"
            onPointerLeave={() => setHoveredId(null)}
          >
            {ring?.options.map((option, index) => {
              const pos = sectorLabelPos(index, ring.options.length);
              return (
                <button
                  key={option.id}
                  type="button"
                  className="pl-radial-seg"
                  style={{ clipPath: sectorClipPath(index, ring.options.length) }}
                  onPointerEnter={() => setHoveredId(option.id)}
                  onFocus={() => setHoveredId(option.id)}
                  onBlur={() => setHoveredId(null)}
                  onClick={() => {
                    dispatch({ type: 'pick', optionId: option.id });
                    setHoveredId(null);
                  }}
                  aria-label={option.label}
                >
                  <span className="pl-radial-seg-label" style={{ left: pos.x, top: pos.y }}>
                    {ring.id === 'platform' && <PlatformMark id={option.id as PlatformId} size={18} />}
                    {option.label}
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="pl-radial-core"
            data-fire={armed}
            onClick={armed ? fire : undefined}
            aria-label={armed ? 'Fire trade' : 'Trade summary'}
          >
            <span key={hovered?.id ?? (armed ? 'armed' : ring?.id)} className="pl-radial-readout" data-tone={tone}>
              {ring?.id === 'platform' && hovered !== null && <PlatformMark id={hovered.id as PlatformId} size={52} />}
              <span className="pl-radial-big">{bigLine}</span>
              <span className="pl-radial-readout-meta">{metaLine}</span>
            </span>
          </button>
        </div>
        <div className="pl-radial-trail">
          {trail.length > 0 && (
            <span key={trail.length} className="pl-radial-trail-picks">
              {trail.join(' · ')}
            </span>
          )}
          <span className="pl-radial-trail-hint">Esc back · Shift+T close</span>
        </div>
      </div>
    </div>
  );
}
