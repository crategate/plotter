import { useEffect, useReducer, useState, type CSSProperties } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import { executorFor } from '../trading/executor';
import { formatGauge, gaugeAngleOf, gaugeTone, gaugeValueAtAngle, tpslTone } from '../trading/gauge';
import { formatUsd, platformFor, requiresWallet, SIDE_LABEL, TRADE_KIND_LABEL } from '../trading/platforms';
import { getLastChartPrice } from '../trading/lastPrice';
import {
  annulusClipPath,
  buildTicket,
  initRadialState,
  pickCount,
  pickTrail,
  radialReducer,
  riskMood,
  sectorClipPath,
  sectorLabelPos,
  type RadialOption,
  type RadialRing,
} from '../trading/radialMenu';
import { connectEvm, connectSolana } from '../trading/wallet';
import type { PlatformId } from '../types/trading';

/**
 * Brand marks for the platform ring — simple monogram chips (logo imagery,
 * not chrome, so brand hues are data like ThemeMenu swatches). Swap in real
 * vector marks when the adapters land.
 */
const PLATFORM_BRAND: Record<PlatformId, { color: string; letter: string }> = {
  hyperliquid: { color: '#6fe3cd', letter: 'H' },
  jupiter: { color: '#5fd4a5', letter: 'J' },
  phoenix: { color: '#f2803b', letter: 'P' },
  alpaca: { color: '#f2b63b', letter: 'A' },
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

/** Lens color family per ring: warn for decisions, bull/bear for direction. */
function lensFor(ring: RadialRing, hovered: RadialOption | null): 'accent' | 'warn' | 'bull' | 'bear' {
  if (ring.id === 'orderType' || ring.id === 'tpsl') return 'warn';
  if (ring.id === 'tp') return 'bull';
  if (ring.id === 'sl') return 'bear';
  const side = hovered?.pick.side;
  if (side !== undefined) return side === 'long' || side === 'buy' ? 'bull' : 'bear';
  return 'accent';
}

interface TicketRow {
  label: string;
  value: string;
  tone?: 'bull' | 'bear';
}

/**
 * CS2-style radial buy menu (Shift+T): one ring per decision, numeric rings
 * are continuous gauges, and a side panel builds the ticket up live. Flow
 * logic is pure (src/trading/radialMenu.ts); lighting is steady-state only —
 * intensity and tone glide, nothing ever pulses, flashes, or blinks.
 */
export function RadialTradeMenu() {
  const open = useWorkspaceStore((state) => state.tradeMenuOpen);
  const wallets = useWorkspaceStore((state) => state.wallets);
  const liveTrading = useWorkspaceStore((state) => state.liveTrading);
  const symbol = useWorkspaceStore((state) => state.symbol);
  const [state, dispatch] = useReducer(radialReducer, undefined, () => initRadialState(getLastChartPrice() ?? undefined));
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [gaugeValue, setGaugeValue] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [lastExec, setLastExec] = useState<{ tone: 'bull' | 'bear' | null; text: string } | null>(null);

  const ring = state.ring;
  const armed = ring === null;
  const hovered = ring?.kind === 'options' ? (ring.options.find((option) => option.id === hoveredId) ?? null) : null;
  const trail = pickTrail(state.picks);
  const mood = riskMood(state.picks);
  const platform = state.picks.platform;
  const platformName = platform !== undefined ? platformFor(platform).name : null;
  const walletChain = platform !== undefined && requiresWallet(platform) ? (platform === 'hyperliquid' ? ('evm' as const) : ('solana' as const)) : null;
  const needsConnect = armed && walletChain !== null && wallets[walletChain] === null;

  // Fresh flow every time the menu opens; the mark price refetches after the venue is picked.
  useEffect(() => {
    if (open) {
      dispatch({ type: 'reset' });
      setHoveredId(null);
      setGaugeValue(null);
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

  // Fetch the venue's mark price once the platform is picked; the chart's
  // last close is the offline fallback. The dial re-anchors when it lands.
  useEffect(() => {
    if (!open || platform === undefined || state.markPrice !== undefined) return;
    let cancelled = false;
    void (async () => {
      let price: number | undefined;
      try {
        const response = await fetch(`/api/trade/mark?platform=${platform}&symbol=${useWorkspaceStore.getState().symbol}`);
        if (response.ok) {
          const payload = (await response.json()) as { price?: unknown };
          if (typeof payload.price === 'number' && payload.price > 0) price = payload.price;
        }
      } catch {
        // Offline: fall back to the chart's last close below.
      }
      if (cancelled) return;
      price ??= getLastChartPrice() ?? undefined;
      dispatch({ type: 'refresh', markPrice: price });
    })();
    return () => {
      cancelled = true;
    };
  }, [open, platform, state.markPrice]);

  // A new ring starts its dial from the spec's anchor, never the last ring's value.
  useEffect(() => {
    setGaugeValue(null);
  }, [ring?.id]);

  const fire = (): void => {
    const store = useWorkspaceStore.getState();
    const ticket = buildTicket(state.picks, store.symbol);
    if (ticket === null) return;
    store.recordTrade(ticket);
    setLastExec({ tone: null, text: 'Firing…' });
    void executorFor(ticket.platform)
      .execute(ticket, store.wallets, store.liveTrading)
      .then((result) => {
        const tone = result.status === 'submitted' ? 'bull' : result.status === 'rejected' ? 'bear' : null;
        setLastExec({ tone, text: `${result.status}: ${result.detail}` });
      });
    store.setTradeMenuOpen(false);
  };

  const connect = (): void => {
    if (walletChain === null || connecting) return;
    setConnecting(true);
    const provider = walletChain === 'evm' ? connectEvm() : connectSolana();
    void provider.then((address) => {
      setConnecting(false);
      if (address !== null) useWorkspaceStore.getState().setWallet({ [walletChain]: address } as Partial<typeof wallets>);
    });
  };

  const coreAction = (): void => {
    if (!armed) return;
    if (needsConnect) connect();
    else fire();
  };

  // --- Center readout -------------------------------------------------------
  let bigLine: string;
  let metaLine: string;
  let readoutTone: 'bull' | 'bear' | undefined;
  let platformMark: PlatformId | null = null;
  if (armed) {
    bigLine = needsConnect ? 'CONNECT' : 'FIRE';
    metaLine = needsConnect
      ? connecting
        ? 'Waiting for Phantom…'
        : `Link ${walletChain === 'evm' ? 'EVM' : 'Solana'} wallet`
      : [
          state.picks.side !== undefined ? SIDE_LABEL[state.picks.side] : '',
          formatUsd(state.picks.sizeUsd ?? 0),
          state.picks.leverage !== undefined && state.picks.leverage > 1 ? `${state.picks.leverage}x` : '',
        ]
          .filter(Boolean)
          .join(' · ');
  } else if (ring.kind === 'gauge') {
    const current = gaugeValue ?? ring.spec.start;
    bigLine = formatGauge(ring.spec, current);
    metaLine = ring.meta;
    if (ring.id === 'price') readoutTone = gaugeTone(ring.spec, current);
    if (ring.id === 'tp' || ring.id === 'sl') readoutTone = tpslTone(ring.id, state.picks.side, current, ring.spec.start);
  } else {
    bigLine = hovered !== null ? hovered.centerLabel : ring.title;
    metaLine = hovered !== null ? hovered.centerMeta : 'Hover a slot';
    if (ring.id === 'platform' && hovered !== null) platformMark = hovered.id as PlatformId;
  }
  const readoutKey = ring?.kind === 'options' ? (hovered?.id ?? ring.id) : armed ? (needsConnect ? 'connect' : 'armed') : `g-${ring?.id}`;

  // --- Gauge dial -----------------------------------------------------------
  const gauge = ring?.kind === 'gauge' ? ring : null;
  const gaugeCurrent = gauge !== null ? (gaugeValue ?? gauge.spec.start) : null;
  const markerAngle = gauge !== null && gaugeCurrent !== null ? gaugeAngleOf(gauge.spec, gaugeCurrent) : 0;

  const dialTo = (event: { clientX: number; clientY: number }, element: HTMLElement): void => {
    if (gauge === null) return;
    const rect = element.getBoundingClientRect();
    const angle = Math.atan2(event.clientX - (rect.left + rect.width / 2), -(event.clientY - (rect.top + rect.height / 2)));
    const value = gaugeValueAtAngle(gauge.spec, (angle * 180) / Math.PI);
    setGaugeValue((previous) => (previous === value ? previous : value));
  };

  const commitDial = (): void => {
    if (gauge === null || gaugeCurrent === null) return;
    dispatch({ type: 'pickValue', value: gaugeCurrent });
  };

  // --- Ticket panel rows ----------------------------------------------------
  const rows: TicketRow[] = [];
  if (platformName !== null) rows.push({ label: 'Venue', value: platformName });
  if (state.picks.kind !== undefined) rows.push({ label: 'Contract', value: TRADE_KIND_LABEL[state.picks.kind] });
  if (state.picks.orderType !== undefined) rows.push({ label: 'Order', value: state.picks.orderType === 'limit' ? 'Limit' : 'Market' });
  if (state.picks.orderType === 'limit' && state.picks.limitPrice !== undefined) {
    rows.push({ label: 'Limit', value: formatUsd(state.picks.limitPrice) });
  }
  if (state.picks.sizeUsd !== undefined) rows.push({ label: 'Size', value: formatUsd(state.picks.sizeUsd) });
  if (state.picks.leverage !== undefined && state.picks.kind === 'perps') {
    rows.push({ label: 'Leverage', value: `${state.picks.leverage}x` });
  }
  if (state.picks.side !== undefined) {
    rows.push({
      label: 'Side',
      value: SIDE_LABEL[state.picks.side],
      tone: state.picks.side === 'long' || state.picks.side === 'buy' ? 'bull' : 'bear',
    });
  }
  if (state.picks.tpPrice !== undefined) rows.push({ label: 'Take profit', value: formatUsd(state.picks.tpPrice), tone: 'bull' });
  if (state.picks.slPrice !== undefined) rows.push({ label: 'Stop loss', value: formatUsd(state.picks.slPrice), tone: 'bear' });

  const moodColor = mood.tone === 'bull' ? 'var(--bull)' : mood.tone === 'bear' ? 'var(--bear)' : 'var(--accent)';
  const title = armed ? 'Armed' : ring.title;

  return (
    <div className="pl-radial" data-open={open}>
      <div className="pl-radial-layout">
        <div className="pl-radial-stack">
          <div key={ring?.id ?? 'armed'} className="pl-radial-title" aria-hidden={!open}>
            {title}
          </div>
          <div className="pl-radial-plate" role="dialog" aria-label="Trade execution">
            <div
              className="pl-radial-aura"
              data-extreme={mood.extreme}
              style={{ '--glow': mood.intensity, '--glow-color': moodColor } as CSSProperties}
            />
            {ring?.kind === 'options' && (
              <div key={ring.id} className="pl-radial-ring" data-lens={lensFor(ring, hovered)} onPointerLeave={() => setHoveredId(null)}>
                {ring.options.map((option, index) => {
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
            )}
            {gauge !== null && (
              <div key={gauge.id} className="pl-radial-ring" data-lens={lensFor(gauge, null)}>
                <div
                  className="pl-radial-gauge"
                  role="slider"
                  tabIndex={open ? 0 : -1}
                  aria-label={gauge.title}
                  aria-valuemin={gauge.spec.min}
                  aria-valuemax={gauge.spec.max}
                  aria-valuenow={gaugeCurrent ?? gauge.spec.start}
                  style={{ clipPath: annulusClipPath() }}
                  onPointerMove={(event) => dialTo(event, event.currentTarget)}
                  onClick={commitDial}
                  onKeyDown={(event) => {
                    const step = event.shiftKey ? gauge.spec.step * 10 : gauge.spec.step;
                    const bump =
                      event.key === 'ArrowRight' || event.key === 'ArrowUp'
                        ? step
                        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
                          ? -step
                          : 0;
                    if (bump !== 0) {
                      event.preventDefault();
                      const raw = (gaugeCurrent ?? gauge.spec.start) + bump;
                      const snapped = Math.round((raw - gauge.spec.start) / gauge.spec.step) * gauge.spec.step + gauge.spec.start;
                      setGaugeValue(Math.max(gauge.spec.min, Math.min(gauge.spec.max, Number.parseFloat(snapped.toFixed(6)))));
                    } else if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      commitDial();
                    }
                  }}
                >
                  <span className="pl-radial-anchor" aria-hidden="true" />
                </div>
                <div
                  className="pl-radial-marker"
                  style={{ transform: `rotate(${markerAngle.toFixed(2)}deg)` }}
                  aria-hidden="true"
                >
                  <span
                    className="pl-radial-marker-dot"
                    data-tone={readoutTone ?? (mood.tone === 'neutral' ? undefined : mood.tone)}
                  />
                </div>
              </div>
            )}
            <button
              type="button"
              className="pl-radial-core"
              data-fire={armed}
              onClick={coreAction}
              aria-label={armed ? (needsConnect ? 'Connect wallet' : 'Fire trade') : 'Trade summary'}
            >
              <span key={readoutKey} className="pl-radial-readout" data-tone={readoutTone}>
                {platformMark !== null && <PlatformMark id={platformMark} size={52} />}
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
        <aside className="pl-radial-ticket" aria-label="Ticket">
          <div className="pl-radial-ticket-head">
            <span className="pl-radial-ticket-symbol">{symbol}</span>
            <span className="pl-radial-ticket-venue">{platformName ?? '—'}</span>
          </div>
          <div className="pl-radial-ticket-rows">
            {rows.map((row) => (
              <div key={row.label} className="pl-radial-ticket-row" data-tone={row.tone}>
                <span className="pl-radial-ticket-label">{row.label}</span>
                <span className="pl-radial-ticket-value">{row.value}</span>
              </div>
            ))}
            {rows.length === 0 && <div className="pl-radial-ticket-empty">Building…</div>}
          </div>
          <div className="pl-radial-ticket-foot">
            {liveTrading && <span className="pl-radial-ticket-live">LIVE</span>}
            {lastExec !== null && (
              <span className="pl-radial-ticket-exec" data-tone={lastExec.tone}>
                {lastExec.text}
              </span>
            )}
            <span className="pl-radial-ticket-hint">
              {needsConnect ? 'Click CONNECT to link Phantom' : armed ? 'Click FIRE to send' : (title as string)}
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
