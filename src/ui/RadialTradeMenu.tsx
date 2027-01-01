import { useEffect, useReducer, useRef, useState, type CSSProperties } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import { executorFor } from '../trading/executor';
import { dialColor, dialLadderColor, dialMaskGradient, dialPaintGradient, dialToneFor, formatGauge, gaugeAngleOf, gaugeSpanOf, gaugeValueAtAngle, pctOff, tpslTone } from '../trading/gauge';
import { applyGaugeEditKey, parseDraft } from '../trading/gaugeInput';
import { formatUsd, platformFor, SIDE_LABEL, TRADE_KIND_LABEL } from '../trading/platforms';
import { getLastChartPrice } from '../trading/lastPrice';
import {
  buildTicket,
  dialClipPath,
  initRadialState,
  pickCount,
  radialReducer,
  riskMood,
  sectorClipPath,
  sectorLabelPos,
  type RadialOption,
  type RadialRing,
} from '../trading/radialMenu';
import type { PlatformId } from '../types/trading';
import { glideOverlayTo } from './bankMotion';

/**
 * CS2-style radial buy menu (Shift+T): one ring per decision, numeric rings
 * are speedometer gauges with a dead zone at the bottom, and a side panel
 * builds the ticket up live. In pointer-lock mode the OS cursor hides and a
 * virtual reticle takes over — it recenters on every ring advance, so
 * repeated flicks in one direction pick down a whole ring (true CS2 feel).
 * Gauges are also text fields: the readout carries a blinking caret, and
 * digits/'.'/Backspace edit the value (first digit replaces it all). The
 * dial paint is a fixed ladder anchored at the top (white → blue → side);
 * a masked reveal glides from the anchor out to the dialed value.
 * Lighting is steady-state only: tone and intensity glide, nothing pulses.
 */

/** Minimal lucide-style stroke icons, inline + currentColor. */
function Glyph({ d, size = 22 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const GLYPHS: Record<string, string> = {
  // Order types
  market: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  limit: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M22 12h-4M6 12H2M12 6V2M12 22v-4',
  // Contracts
  spot: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M15 9.5a3.5 3.5 0 0 0-3-1.5h-.5a2 2 0 1 0 0 4h1a2 2 0 1 1 0 4H12a3.5 3.5 0 0 1-3-1.5M12 6v2m0 8v2',
  perps: 'M22 12h-4l-3 9L9 3l-3 9H2',
  dca: 'm17 2 4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3',
  options: 'M12 2 20.5 6.5 12 11 3.5 6.5 12 2zM3.5 11.5 12 16l8.5-4.5M3.5 16.5 12 21l8.5-4.5',
  crypto: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M9.5 8H13a2 2 0 1 1 0 4H9.5m0 0H14a2 2 0 1 1 0 4H9.5m0-8V6m1 14v-2',
  // Direction: straight up / straight down, big
  long: 'M12 19V5M5 12l7-7 7 7',
  short: 'M12 5v14M19 12l-7 7-7-7',
  buy: 'M12 19V5M5 12l7-7 7 7',
  sell: 'M12 5v14M19 12l-7 7-7-7',
  // Bracket exits
  tp: 'M22 7 13.5 15.5 8.5 10.5 2 17M16 7h6v6',
  sl: 'M22 17 13.5 8.5 8.5 13.5 2 7M16 17h6v-6',
  none: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M5 5l14 14',
  yes: 'M20 6 9 17l-5-5',
};

function SectorGlyph({ id, size = 24 }: { id: string | undefined; size?: number }) {
  const d = id === undefined ? undefined : GLYPHS[id];
  return d === undefined ? null : <Glyph d={d} size={size} />;
}

/** Icon id for option sectors that carry one — every ring gets big icons. */
function glyphIdFor(ring: RadialRing, option: RadialOption): string | undefined {
  if (ring.id === 'kind') return option.id; // spot / perps / dca / options / crypto
  if (ring.id === 'orderType') return option.id === 'order:market' ? 'market' : 'limit';
  if (ring.id === 'side') return option.id === 'side:long' || option.id === 'side:buy' ? 'long' : 'short';
  if (ring.id === 'tpsl') {
    if (option.id.endsWith(':tp')) return 'tp';
    if (option.id.endsWith(':sl')) return 'sl';
    if (option.id.endsWith(':none')) return 'none';
  }
  return undefined;
}

/** Real platform logos: official vector marks (Jupiter, Phoenix) + official
 * raster marks (Hyperliquid, Alpaca) committed as static assets. Brand colors
 * are logo imagery — data, not chrome (same rule as ThemeMenu swatches). */
import jupiterSvg from '../assets/jupiter.svg?raw';
import phoenixSvg from '../assets/phoenix.svg?raw';

const LOGO_PATH: Record<'hyperliquid' | 'alpaca', string> = {
  hyperliquid: '/logos/hyperliquid.png',
  alpaca: '/logos/alpaca.png',
};

function PlatformMark({ id, size }: { id: PlatformId; size: number }) {
  if (id === 'hyperliquid' || id === 'alpaca') {
    return <img src={LOGO_PATH[id]} width={size} height={size} alt="" className="shrink-0 object-contain" />;
  }
  return (
    <span
      className="pl-logo-svg shrink-0"
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: id === 'jupiter' ? jupiterSvg : phoenixSvg }}
    />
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

const clampViewport = (value: number, max: number): number => Math.max(0, Math.min(max, value));

export function RadialTradeMenu() {
  const open = useWorkspaceStore((state) => state.tradeMenuOpen);
  const wallets = useWorkspaceStore((state) => state.wallets);
  const liveTrading = useWorkspaceStore((state) => state.liveTrading);
  const symbol = useWorkspaceStore((state) => state.symbol);
  const [state, dispatch] = useReducer(radialReducer, undefined, () => initRadialState(getLastChartPrice() ?? undefined));
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [gaugeValue, setGaugeValue] = useState<number | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [lastExec, setLastExec] = useState<{ tone: 'bull' | 'bear' | null; text: string } | null>(null);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const plateRef = useRef<HTMLDivElement | null>(null);
  const reticleRef = useRef<HTMLDivElement | null>(null);
  const virtualRef = useRef<{ x: number; y: number } | null>(null);
  const lockedRef = useRef(false);
  const hoverRef = useRef<string | null>(null);
  const draftRef = useRef<string | null>(null);

  const ring = state.ring;
  const armed = ring === null;
  const gauge = ring?.kind === 'gauge' ? ring : null;
  const hovered = ring?.kind === 'options' ? (ring.options.find((option) => option.id === hoveredId) ?? null) : null;
  const mood = riskMood(state.picks);
  const platform = state.picks.platform;
  const platformName = platform !== undefined ? platformFor(platform).name : null;

  const setHover = (id: string | null): void => {
    if (hoverRef.current !== id) {
      hoverRef.current = id;
      setHoveredId(id);
    }
  };

  // Fresh flow every time the menu opens; venue data refetches after the venue pick.
  useEffect(() => {
    if (open) {
      dispatch({ type: 'reset' });
      setHover(null);
      setGaugeValue(null);
      draftRef.current = null;
      setDraft(null);
    }
  }, [open]);

  // Pointer lock: hide the OS cursor and drive a virtual reticle (CS2 model).
  // Requested synchronously inside the Shift+T keydown so the gesture counts.
  const requestLock = (): void => {
    const el = overlayRef.current;
    if (el === null || document.pointerLockElement !== null) return;
    try {
      const request = el.requestPointerLock() as unknown;
      if (request instanceof Promise) request.catch(() => undefined);
    } catch {
      // Firefox without pointer lock support: absolute-pointer fallback stays.
    }
  };

  useEffect(() => {
    const onLockChange = (): void => {
      const active = document.pointerLockElement === overlayRef.current;
      lockedRef.current = active;
      setLocked(active);
      if (active) {
        const rect = plateRef.current?.getBoundingClientRect();
        if (rect !== undefined) {
          virtualRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          moveReticle(virtualRef.current, true);
        }
      } else {
        virtualRef.current = null;
      }
    };
    document.addEventListener('pointerlockchange', onLockChange);
    return () => document.removeEventListener('pointerlockchange', onLockChange);
  }, []);

  const moveReticle = (pos: { x: number; y: number }, immediate = false): void => {
    const el = reticleRef.current;
    if (el === null) return;
    if (immediate) {
      el.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
      return;
    }
    // 1:1 tracking while moving; the ring-advance recenter glides instead.
    el.style.transitionProperty = 'none';
    el.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
  };

  const glideReticleTo = (pos: { x: number; y: number }): void => {
    const el = reticleRef.current;
    if (el === null) return;
    glideOverlayTo(el, pos.x, pos.y);
  };

  /** Sector under a screen point: pure angle math — near the center or way
   * outside the circle, the angle still picks the option. */
  const hitTest = (pos: { x: number; y: number }): number | null => {
    const rect = plateRef.current?.getBoundingClientRect();
    if (rect === undefined) return null;
    const dx = pos.x - (rect.left + rect.width / 2);
    const dy = pos.y - (rect.top + rect.height / 2);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return null; // exactly centered: nothing selected yet
    return (((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360;
  };

  const applyVirtualPointer = (pos: { x: number; y: number }): void => {
    moveReticle(pos);
    const angle = hitTest(pos);
    if (angle === null) {
      setHover(null);
      return;
    }
    if (ring?.kind === 'options') {
      const count = ring.options.length;
      const index = Math.floor(angle / (360 / count)) % count;
      setHover(ring.options[index]?.id ?? null);
    } else if (ring?.kind === 'gauge') {
      const value = gaugeValueAtAngle(ring.spec, angle);
      if (draftRef.current !== null) {
        draftRef.current = null;
        setDraft(null);
      }
      setGaugeValue((previous) => (previous === value ? previous : value));
    }
  };

  // Virtual-cursor tracking. Backdrop is gone — the hovered item itself glows.
  useEffect(() => {
    const onMove = (event: PointerEvent): void => {
      if (lockedRef.current) {
        const pos = virtualRef.current;
        if (pos === null) return;
        pos.x = clampViewport(pos.x + event.movementX, window.innerWidth);
        pos.y = clampViewport(pos.y + event.movementY, window.innerHeight);
        applyVirtualPointer(pos);
        return;
      }
      applyVirtualPointer({ x: event.clientX, y: event.clientY });
    };
    const onDown = (event: PointerEvent): void => {
      if (!lockedRef.current) return;
      event.preventDefault();
      if (event.button === 2) {
        // Right click walks back a ring, CS2-style.
        if (pickCount(state.picks) > 0) dispatch({ type: 'back' });
        else useWorkspaceStore.getState().setTradeMenuOpen(false);
        return;
      }
      if (event.button !== 0) return;
      if (armed) fire();
      else if (ring?.kind === 'options') {
        if (hoverRef.current !== null) dispatch({ type: 'pick', optionId: hoverRef.current });
      } else if (ring?.kind === 'gauge' && gaugeValue !== null) {
        dispatch({ type: 'pickValue', value: gaugeValue });
      }
    };
    const onContext = (event: MouseEvent): void => {
      if (lockedRef.current) event.preventDefault();
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('contextmenu', onContext, true);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('contextmenu', onContext, true);
    };
  });

  // Keys: Shift+T opens/locks; the menu is its OWN hotkey mode while open —
  // every other chord is swallowed (capture stops the global keymap). In-mode
  // keys: Esc walks back a ring (or closes when empty), Backspace = back,
  // digits 1..count pick that option slot directly.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.shiftKey && event.code === 'KeyT' && !event.repeat) {
        event.preventDefault();
        event.stopPropagation();
        const store = useWorkspaceStore.getState();
        if (store.tradeMenuOpen) {
          store.setTradeMenuOpen(false);
          if (document.pointerLockElement !== null) document.exitPointerLock();
        } else {
          store.setTradeMenuOpen(true);
          requestLock();
        }
        return;
      }
      if (!open) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape' && !event.repeat) {
        // Esc also drops pointer lock (browser-reserved); the menu then runs in fallback mode.
        if (document.pointerLockElement !== null) {
          document.exitPointerLock();
          return;
        }
        if (pickCount(state.picks) === 0) useWorkspaceStore.getState().setTradeMenuOpen(false);
        else dispatch({ type: 'back' });
        return;
      }
      // Gauge rings are a text field first: digits / '.' / Backspace edit the
      // draft (the FIRST digit replaces the whole value), Enter commits.
      // Walking back a ring from a dial is Esc or right-click only.
      if (ring?.kind === 'gauge') {
        const spec = ring.spec;
        const isEditKey = event.key === 'Backspace' || /^[0-9.]$/.test(event.key);
        if (isEditKey) {
          const next = applyGaugeEditKey(draftRef.current, event.key, `${gaugeValue ?? spec.start}`);
          draftRef.current = next;
          setDraft(next);
          const parsed = parseDraft(next);
          // Out-of-range partial input keeps the needle parked (no slams);
          // the readout still shows exactly what was typed.
          if (parsed !== null && parsed >= spec.min && parsed <= spec.max) setGaugeValue(parsed);
          return;
        }
        if (event.key === 'Enter' && !event.repeat) {
          if (draftRef.current !== null) {
            const parsed = parseDraft(draftRef.current);
            // Only a finished, in-range value commits — half-typed or
            // out-of-range drafts never clamp into a ticket.
            if (parsed === null || parsed < spec.min || parsed > spec.max) return;
            draftRef.current = null;
            setDraft(null);
            setGaugeValue(parsed);
            dispatch({ type: 'pickValue', value: parsed });
            return;
          }
          if (gaugeValue !== null) dispatch({ type: 'pickValue', value: gaugeValue });
          return;
        }
        if (event.key.startsWith('Arrow')) {
          // Arrows nudge the dial and cancel any draft.
          const step = event.shiftKey ? spec.step * 10 : spec.step;
          const bump = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? step : -step;
          const raw = (gaugeValue ?? spec.start) + bump;
          const snapped = Math.round((raw - spec.start) / spec.step) * spec.step + spec.start;
          draftRef.current = null;
          setDraft(null);
          setGaugeValue(Math.max(spec.min, Math.min(spec.max, Number.parseFloat(snapped.toFixed(6)))));
        }
        return;
      }
      // Options/armed rings: Backspace keeps its ring-walk role.
      if (event.key === 'Backspace' && !event.repeat) {
        if (pickCount(state.picks) === 0) useWorkspaceStore.getState().setTradeMenuOpen(false);
        else dispatch({ type: 'back' });
        return;
      }
      // Digit slots: 1..count pick that option on the current options ring.
      if (ring?.kind === 'options' && /^[1-9]$/.test(event.key) && !event.repeat) {
        const index = Number(event.key) - 1;
        const option = ring.options[index];
        if (option !== undefined) dispatch({ type: 'pick', optionId: option.id });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, state.picks, armed, ring, gaugeValue]);

  // Venue data: mark price + account balance, fetched once the platform is picked.
  useEffect(() => {
    if (!open || platform === undefined || state.markPrice !== undefined) return;
    let cancelled = false;
    void (async () => {
      const wallet = useWorkspaceStore.getState().wallets;
      const [mark, balance] = await Promise.all([
        fetch(`/api/trade/mark?platform=${platform}&symbol=${useWorkspaceStore.getState().symbol}`)
          .then((response) => (response.ok ? (response.json() as Promise<{ price?: number }>) : null))
          .then((payload) => (payload !== null && typeof payload.price === 'number' && payload.price > 0 ? payload.price : undefined))
          .catch(() => undefined),
        wallet.solana === null && wallet.evm === null && platform !== 'alpaca'
          ? Promise.resolve(undefined)
          : fetch(
              `/api/trade/balance?platform=${platform}${wallet.evm !== null && platform === 'hyperliquid' ? `&wallet=${wallet.evm}` : ''}`,
            )
              .then((response) => (response.ok ? (response.json() as Promise<{ balance?: number }>) : null))
              .then((payload) => (payload !== null && typeof payload.balance === 'number' && payload.balance > 0 ? payload.balance : undefined))
              .catch(() => undefined),
      ]);
      if (cancelled) return;
      dispatch({ type: 'refresh', markPrice: mark ?? getLastChartPrice() ?? undefined, balance });
    })();
    return () => {
      cancelled = true;
    };
  }, [open, platform, state.markPrice, wallets]);

  // A new ring starts its dial from the spec's anchor and recenters the
  // reticle. The spec identity is a dep too: a late venue refresh re-anchors
  // the dial (mark price arrives), and the stale dialed value must not be
  // reinterpreted against the new anchor.
  useEffect(() => {
    setGaugeValue(null);
    setHover(null);
    draftRef.current = null;
    setDraft(null);
    if (lockedRef.current) {
      const rect = plateRef.current?.getBoundingClientRect();
      if (rect !== undefined) {
        const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        virtualRef.current = center;
        glideReticleTo(center);
      }
    }
  }, [ring?.id, gauge?.spec]);

  const fire = (): void => {
    const store = useWorkspaceStore.getState();
    const ticket = buildTicket(state.picks, store.symbol);
    if (ticket === null) return;
    store.recordTrade(ticket);
    setLastExec({ tone: null, text: 'Firing…' });
    void executorFor(ticket.platform)
      .execute(ticket, store.wallets, store.liveTrading)
      .then((result) => {
        const tone = result.status === 'submitted' ? ('bull' as const) : result.status === 'rejected' ? ('bear' as const) : null;
        setLastExec({ tone, text: `${result.status}: ${result.detail}` });
      });
    store.setTradeMenuOpen(false);
    if (document.pointerLockElement !== null) document.exitPointerLock();
  };

  // --- Center readout -------------------------------------------------------
  const gaugeCurrent = gauge !== null ? (gaugeValue ?? gauge.spec.start) : null;
  let bigLine: string;
  let readoutTone: 'bull' | 'bear' | undefined;
  let readoutColor: string | undefined;
  let platformMark: PlatformId | null = null;
  if (armed) {
    bigLine = 'FIRE';
  } else if (gauge !== null && gaugeCurrent !== null) {
    // While typing, show the raw draft (unit prefix only); the caret marks it.
    bigLine = draft !== null ? `${gauge.spec.id === 'leverage' ? '' : '$'}${draft}` : formatGauge(gauge.spec, gaugeCurrent);
    if (gauge.id === 'price') {
      const pct = pctOff(gauge.spec, gaugeCurrent);
      readoutTone = pct > 0.01 ? 'bull' : pct < -0.01 ? 'bear' : undefined;
      readoutColor = dialColor(pct);
    }
    if (gauge.id === 'tp' || gauge.id === 'sl') {
      readoutTone = tpslTone(gauge.id, state.picks.side, gaugeCurrent, gauge.spec.start);
      const sideColor = readoutTone === 'bull' ? 'var(--bull)' : 'var(--bear)';
      readoutColor = dialLadderColor(pctOff(gauge.spec, gaugeCurrent), sideColor);
    }
  } else {
    // Platform ring: the logo alone, big and clean. Other rings: the big word.
    bigLine = hovered !== null ? hovered.centerLabel : (ring?.title ?? '');
    if (ring?.kind === 'options' && ring.id === 'platform' && hovered !== null) {
      platformMark = hovered.id as PlatformId;
      bigLine = '';
    }
  }
  const readoutKey = ring?.kind === 'options' ? (hovered?.id ?? ring.id) : armed ? 'armed' : `g-${ring?.id}`;

  // --- Gauge dial values ----------------------------------------------------
  // Span is measured from the ANCHOR: nothing painted on the market price —
  // the white needle line IS the anchor — then ccw/cw outward from the top.
  const span = gauge !== null && gaugeCurrent !== null ? gaugeSpanOf(gauge.spec, gaugeCurrent) : { ccw: 0, cw: 0 };
  const needleAngle = gauge !== null && gaugeCurrent !== null ? gaugeAngleOf(gauge.spec, gaugeCurrent) : 0;
  const needleColor =
    gauge !== null && gauge.spec.nonlinear && gaugeCurrent !== null
      ? (readoutColor ?? 'var(--ink)')
      : 'var(--ring-color, var(--accent))';

  const dialTo = (element: HTMLElement, clientX: number, clientY: number): void => {
    if (gauge === null) return;
    const rect = element.getBoundingClientRect();
    const angle = (Math.atan2(clientX - (rect.left + rect.width / 2), -(clientY - (rect.top + rect.height / 2))) * 180) / Math.PI;
    const value = gaugeValueAtAngle(gauge.spec, angle);
    if (draftRef.current !== null) {
      draftRef.current = null;
      setDraft(null);
    }
    setGaugeValue((previous) => (previous === value ? previous : value));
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
    <div className="pl-radial" data-open={open} ref={overlayRef} data-locked={locked}>
      <div className="pl-radial-layout">
        <div className="pl-radial-stack">
          <div key={ring?.id ?? 'armed'} className="pl-radial-title" aria-hidden={!open}>
            {title}
          </div>
          <div className="pl-radial-plate" role="dialog" aria-label="Trade execution" ref={plateRef}>
            <div
              className="pl-radial-aura"
              data-extreme={mood.extreme}
              style={{ '--glow': mood.intensity, '--glow-color': moodColor } as CSSProperties}
            />
            {gauge !== null && (
              <div key={gauge.id} className="pl-radial-ring" data-lens={lensFor(gauge, null)}>
                <div
                  className="pl-radial-gauge"
                  role="slider"
                  tabIndex={open && !locked ? 0 : -1}
                  aria-label={gauge.title}
                  aria-valuemin={gauge.spec.min}
                  aria-valuemax={gauge.spec.max}
                  aria-valuenow={gaugeCurrent ?? gauge.spec.start}
                  aria-valuetext={draft ?? undefined}
                  style={{ clipPath: dialClipPath() }}
                  onPointerMove={(event) => {
                    if (lockedRef.current) return;
                    dialTo(event.currentTarget, event.clientX, event.clientY);
                  }}
                  onClick={() => {
                    if (lockedRef.current || gaugeCurrent === null) return;
                    dispatch({ type: 'pickValue', value: gaugeCurrent });
                  }}
                  onKeyDown={(event) => {
                    if (lockedRef.current || gaugeCurrent === null) return;
                    const step = event.shiftKey ? gauge.spec.step * 10 : gauge.spec.step;
                    const bump =
                      event.key === 'ArrowRight' || event.key === 'ArrowUp'
                        ? step
                        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
                          ? -step
                          : 0;
                    if (bump !== 0) {
                      event.preventDefault();
                      const raw = gaugeCurrent + bump;
                      const snapped = Math.round((raw - gauge.spec.start) / gauge.spec.step) * gauge.spec.step + gauge.spec.start;
                      setGaugeValue(Math.max(gauge.spec.min, Math.min(gauge.spec.max, Number.parseFloat(snapped.toFixed(6)))));
                    } else if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      dispatch({ type: 'pickValue', value: gaugeCurrent });
                    }
                  }}
                />
                {/* Paint sits AFTER the gauge face: the band background is
                    opaque, so the ladder wedge must render on top of it.
                    Clipped to the same annulus as the face itself. */}
                <div
                  className="pl-radial-fill"
                  style={{
                    clipPath: dialClipPath(),
                    background: dialPaintGradient(gauge.spec, dialToneFor(gauge.spec.id, state.picks.side)),
                    maskImage: dialMaskGradient(gauge.spec),
                    WebkitMaskImage: dialMaskGradient(gauge.spec),
                    '--_fill-ccw': span.ccw.toFixed(3),
                    '--_fill-cw': span.cw.toFixed(3),
                  } as CSSProperties}
                  aria-hidden="true"
                />
                <div
                  className="pl-radial-needle"
                  style={{ transform: `rotate(${needleAngle.toFixed(2)}deg)`, '--needle-color': needleColor } as CSSProperties}
                  aria-hidden="true"
                />
              </div>
            )}
            {ring?.kind === 'options' && (
              <div key={ring.id} className="pl-radial-ring" data-lens={lensFor(ring, hovered)} onPointerLeave={() => setHover(null)}>
                {ring.options.map((option, index) => {
                  const pos = sectorLabelPos(index, ring.options.length);
                  return (
                    <button
                      key={option.id}
                      type="button"
                      className="pl-radial-seg"
                      style={{ clipPath: sectorClipPath(index, ring.options.length) }}
                      onPointerEnter={() => {
                        if (!lockedRef.current) setHover(option.id);
                      }}
                      onFocus={() => setHover(option.id)}
                      onBlur={() => setHover(null)}
                      onClick={() => {
                        if (lockedRef.current) return;
                        dispatch({ type: 'pick', optionId: option.id });
                        setHover(null);
                      }}
                      aria-label={option.label}
                    >
                      <span className="pl-radial-seg-label" style={{ left: pos.x, top: pos.y }}>
                        {ring.id === 'platform' && <PlatformMark id={option.id as PlatformId} size={76} />}
                        <SectorGlyph id={glyphIdFor(ring, option)} />
                        {option.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              className="pl-radial-core"
              data-fire={armed}
              onClick={() => {
                if (lockedRef.current) return;
                if (armed) fire();
              }}
              aria-label={armed ? 'Fire trade' : 'Trade summary'}
            >
              <span key={readoutKey} className="pl-radial-readout" data-tone={readoutTone} style={readoutColor !== undefined ? { color: readoutColor } : undefined}>
                {platformMark !== null && <PlatformMark id={platformMark} size={110} />}
                {bigLine !== '' && (
                  <span className="pl-radial-big">
                    {bigLine}
                    {gauge !== null && <span className="pl-radial-caret" aria-hidden="true" />}
                  </span>
                )}
              </span>
            </button>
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
          </div>
          <div className="pl-radial-ticket-foot">
            {liveTrading && <span className="pl-radial-ticket-live">LIVE</span>}
            {lastExec !== null && (
              <span className="pl-radial-ticket-exec" data-tone={lastExec.tone}>
                {lastExec.text}
              </span>
            )}
          </div>
        </aside>
      </div>
      <div className="pl-radial-reticle" ref={reticleRef} data-on={locked} aria-hidden="true" />
    </div>
  );
}
