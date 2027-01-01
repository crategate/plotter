/**
 * Radial trade menu state machine — pure and unit-tested, like keymap.ts.
 * The flow mirrors a CS2 buy menu: each ring pick advances to the next ring,
 * the last pick arms the center FIRE readout, and Esc walks back one ring.
 *
 * Ring order: platform → contract → order type → limit price (gauge, only for
 * limit orders) → size (gauge) → leverage (gauge, perps only) → direction.
 * Numeric rings are continuous gauges (src/trading/gauge.ts) instead of
 * divided sectors; direction stays a two-sector pick.
 */

import type { TradePicks, TradeTicket } from '../types/trading';
import {
  PLATFORMS,
  SIDE_LABEL,
  TRADE_KIND_LABEL,
  formatUsd,
  platformFor,
  sidesFor,
} from './platforms';
import { SWEEP_DEG, SWEEP_START_DEG, gaugeSpecFor, type GaugeSpec } from './gauge';

export type RingId = 'platform' | 'kind' | 'orderType' | 'price' | 'size' | 'leverage' | 'side' | 'tpsl' | 'tp' | 'sl';

export interface RadialOption {
  /** Stable id resolved against the current ring when picked. */
  id: string;
  /** Short sector label. */
  label: string;
  /** Big phosphor readout shown in the middle while hovering. */
  centerLabel: string;
  /** The pick this option commits when clicked. */
  pick: Partial<TradePicks>;
}

export interface OptionRing {
  kind: 'options';
  id: RingId;
  title: string;
  options: RadialOption[];
}

export interface GaugeRing {
  kind: 'gauge';
  id: RingId;
  title: string;
  spec: GaugeSpec;
}

export type RadialRing = OptionRing | GaugeRing;

const ORDER_TYPE_OPTIONS: RadialOption[] = [
  { id: 'order:market', label: 'Market', centerLabel: 'MARKET', pick: { orderType: 'market' } },
  { id: 'order:limit', label: 'Limit', centerLabel: 'LIMIT', pick: { orderType: 'limit' } },
];

/**
 * The ring the user is on next, or null once every pick is made (FIRE).
 * `markPrice` anchors a limit-price gauge on the venue's current price.
 */
export function ringFor(picks: TradePicks, markPrice?: number, balance?: number): RadialRing | null {
  if (picks.platform === undefined) {
    return {
      kind: 'options',
      id: 'platform',
      title: 'Platform',
      options: PLATFORMS.map((platform) => ({
        id: platform.id,
        label: platform.name,
        centerLabel: platform.name,
        pick: { platform: platform.id },
      })),
    };
  }
  const spec = platformFor(picks.platform);
  if (picks.kind === undefined) {
    return {
      kind: 'options',
      id: 'kind',
      title: 'Contract',
      options: spec.kinds.map((kind) => ({
        id: kind,
        label: TRADE_KIND_LABEL[kind],
        centerLabel: TRADE_KIND_LABEL[kind].toUpperCase(),
        pick: { kind },
      })),
    };
  }
  // DCA orders recur on a schedule — no market/limit choice to make.
  if (picks.orderType === undefined && picks.kind !== 'dca') {
    return { kind: 'options', id: 'orderType', title: 'Order', options: ORDER_TYPE_OPTIONS };
  }
  if (picks.orderType === 'limit' && picks.limitPrice === undefined) {
    return { kind: 'gauge', id: 'price', title: 'Limit Price', spec: gaugeSpecFor('price', markPrice) };
  }
  if (picks.sizeUsd === undefined) {
    return {
      kind: 'gauge',
      id: 'size',
      title: 'Size',
      spec: gaugeSpecFor('size', undefined, balance),
    };
  }
  if (picks.kind === 'perps' && picks.leverage === undefined) {
    return { kind: 'gauge', id: 'leverage', title: 'Leverage', spec: gaugeSpecFor('leverage') };
  }
  if (picks.side === undefined) {
    const sides = sidesFor(picks.kind);
    return {
      kind: 'options',
      id: 'side',
      title: 'Direction',
      options: sides.map((side) => ({
        id: `side:${side}`,
        label: SIDE_LABEL[side],
        centerLabel: SIDE_LABEL[side].toUpperCase(),
        pick: { side },
      })),
    };
  }
  // Bracket exits: the chooser ring loses each option once it is set — pick TP
  // or SL first (No at the bottom), dial it, and the ring comes back with that
  // option knocked out until both are set or the user takes No.
  const first = picks.tpslFirst;
  if (first === undefined) {
    return {
      kind: 'options',
      id: 'tpsl',
      title: 'TP / SL',
      options: [
        { id: 'tpsl:tp', label: 'Take Profit', centerLabel: 'TP', pick: { tpslFirst: 'tp' } },
        { id: 'tpsl:none', label: 'No', centerLabel: 'NONE', pick: { tpslFirst: 'none' } },
        { id: 'tpsl:sl', label: 'Stop Loss', centerLabel: 'SL', pick: { tpslFirst: 'sl' } },
      ],
    };
  }
  const gaugeRing = (id: 'tp' | 'sl', title: string): RadialRing => ({
    kind: 'gauge',
    id,
    title,
    spec: gaugeSpecFor(id, markPrice),
  });
  const knockout = (other: 'tp' | 'sl'): RadialRing => ({
    kind: 'options',
    id: 'tpsl',
    title: other === 'sl' ? 'Stop loss too?' : 'Take profit too?',
    options: [
      {
        id: `tpsl2:${other}`,
        label: other === 'sl' ? 'Stop Loss' : 'Take Profit',
        centerLabel: other === 'sl' ? 'SL' : 'TP',
        pick: { tpslSecond: other },
      },
      { id: 'tpsl2:none', label: 'No', centerLabel: 'NO', pick: { tpslSecond: 'none' } },
    ],
  });
  if (first === 'tp') {
    if (picks.tpPrice === undefined) return gaugeRing('tp', 'Take Profit');
    if (picks.tpslSecond === undefined && picks.slPrice === undefined) return knockout('sl');
    if (picks.tpslSecond === 'sl' && picks.slPrice === undefined) return gaugeRing('sl', 'Stop Loss');
  }
  if (first === 'sl') {
    if (picks.slPrice === undefined) return gaugeRing('sl', 'Stop Loss');
    if (picks.tpslSecond === undefined && picks.tpPrice === undefined) return knockout('tp');
    if (picks.tpslSecond === 'tp' && picks.tpPrice === undefined) return gaugeRing('tp', 'Take Profit');
  }
  return null;
}

/** True once every ring has a pick and the center shows FIRE. */
export function isComplete(picks: TradePicks): boolean {
  return ringFor(picks) === null;
}

/** How many rings have picks; zero means Esc should close the menu. */
export function pickCount(picks: TradePicks): number {
  return Object.values(picks).filter((value) => value !== undefined).length;
}

/** The field a gauge ring commits when the dial is clicked. */
function gaugeField(id: RingId): keyof TradePicks | null {
  if (id === 'price') return 'limitPrice';
  if (id === 'size') return 'sizeUsd';
  if (id === 'leverage') return 'leverage';
  if (id === 'tp') return 'tpPrice';
  if (id === 'sl') return 'slPrice';
  return null;
}

/** Builds the ticket to fire, or null while picks are incomplete. */
export function buildTicket(picks: TradePicks, symbol: string): TradeTicket | null {
  if (
    !isComplete(picks) ||
    picks.platform === undefined ||
    picks.kind === undefined ||
    picks.side === undefined ||
    picks.sizeUsd === undefined
  ) {
    return null;
  }
  if (picks.kind !== 'dca' && picks.orderType === undefined) return null;
  if (picks.orderType === 'limit' && (picks.limitPrice === undefined || picks.limitPrice <= 0)) return null;
  return {
    id: crypto.randomUUID(),
    platform: picks.platform,
    kind: picks.kind,
    orderType: picks.orderType ?? 'market',
    limitPrice: picks.orderType === 'limit' ? picks.limitPrice : undefined,
    sizeUsd: picks.sizeUsd,
    leverage: picks.leverage ?? 1,
    side: picks.side,
    takeProfit: picks.tpPrice,
    stopLoss: picks.slPrice,
    symbol,
    createdAt: Date.now(),
  };
}

/** The picks so far, in ring order, for the breadcrumb + ticket panel. */
export function pickTrail(picks: TradePicks): string[] {
  const trail: string[] = [];
  if (picks.platform !== undefined) trail.push(platformFor(picks.platform).name);
  if (picks.kind !== undefined) trail.push(TRADE_KIND_LABEL[picks.kind]);
  if (picks.orderType !== undefined) trail.push(picks.orderType === 'limit' ? 'Limit' : 'Market');  if (picks.limitPrice !== undefined && picks.orderType === 'limit') trail.push(formatUsd(picks.limitPrice));
  if (picks.sizeUsd !== undefined) trail.push(formatUsd(picks.sizeUsd));
  if (picks.leverage !== undefined && picks.kind === 'perps') trail.push(`${picks.leverage}x`);
  if (picks.side !== undefined) trail.push(SIDE_LABEL[picks.side]);
  if (picks.tpPrice !== undefined) trail.push(`TP ${formatUsd(picks.tpPrice)}`);
  if (picks.slPrice !== undefined) trail.push(`SL ${formatUsd(picks.slPrice)}`);
  return trail;
}

// ---------------------------------------------------------------------------
// Risk mood — steady lighting system for the plate (never pulsing/flashing).
// ---------------------------------------------------------------------------

export interface RiskMood {
  /** Accent voice: the theme accent until a direction is picked, then bull/bear. */
  tone: 'neutral' | 'bull' | 'bear';
  /** 0..1 — how hard the lighting leans into the tone (leverage/size driven). */
  intensity: number;
  /** Extreme tier: leverage ≥ 25x or notional ≥ $10k. Steadier-and-bigger glow, never animation loops. */
  extreme: boolean;
}

/**
 * Steady-state lighting for the whole menu: direction paints the voice,
 * leverage and size paint the intensity. Pure and unit-tested.
 */
export function riskMood(picks: TradePicks): RiskMood {
  if (picks.side === undefined) return { tone: 'neutral', intensity: 0.12, extreme: false };
  const bearish = picks.side === 'short' || picks.side === 'sell';
  const tone = bearish ? 'bear' : 'bull';
  let intensity = 0.25;
  if (picks.kind === 'perps' && picks.leverage !== undefined) {
    intensity = 0.25 + (Math.min(picks.leverage, 50) - 1) * (0.75 / 49);
  }
  const extreme = (picks.leverage ?? 0) >= 25 || (picks.sizeUsd ?? 0) >= 10_000;
  return { tone, intensity: Math.min(1, intensity), extreme };
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

export interface RadialState {
  picks: TradePicks;
  /** Current ring, or null when armed to fire. */
  ring: RadialRing | null;
  /** Venue mark price once fetched; anchors centered dials (limit, TP, SL). */
  markPrice?: number;
  /** Account value on the venue once fetched; caps the size dial. */
  balance?: number;
}

export type RadialAction =
  | { type: 'pick'; optionId: string }
  /** Commits the dial value of the current gauge ring. */
  | { type: 'pickValue'; value: number }
  /** Stores fetched venue data (mark price, account balance) and re-rings. */
  | { type: 'refresh'; markPrice?: number; balance?: number }
  | { type: 'back' }
  | { type: 'reset' };

export function initRadialState(markPrice?: number): RadialState {
  return { picks: {}, ring: ringFor({}, markPrice, undefined), markPrice };
}

/**
 * The pick to clear for one step back: the LAST field filled, in the real ring
 * order (which branch the TP/SL flow took decides whether price or the
 * yes/no came later). Returns null when nothing is filled.
 */
export function lastFilledPick(picks: TradePicks): keyof TradePicks | null {
  const first = picks.tpslFirst;
  const order: Array<keyof TradePicks> = [
    'platform',
    'kind',
    ...(picks.kind === 'dca' ? [] : (['orderType'] as const)),
    ...(picks.orderType === 'limit' ? (['limitPrice'] as const) : []),
    'sizeUsd',
    ...(picks.kind === 'perps' ? (['leverage'] as const) : []),
    'side',
    'tpslFirst',
    ...(first === 'tp' ? (['tpPrice'] as const) : first === 'sl' ? (['slPrice'] as const) : []),
    ...(picks.tpslSecond !== undefined ? (['tpslSecond'] as const) : []),
    ...(picks.tpslSecond === 'sl' ? (['slPrice'] as const) : picks.tpslSecond === 'tp' ? (['tpPrice'] as const) : []),
  ];
  const filled = order.filter((key) => picks[key] !== undefined);
  return filled.length > 0 ? (filled[filled.length - 1] as keyof TradePicks) : null;
}

export function radialReducer(state: RadialState, action: RadialAction): RadialState {
  switch (action.type) {
    case 'pick': {
      if (state.ring === null || state.ring.kind !== 'options') return state;
      const option = state.ring.options.find((candidate) => candidate.id === action.optionId);
      if (option === undefined) return state;
      const picks = { ...state.picks, ...option.pick };
      return { ...state, picks, ring: ringFor(picks, state.markPrice, state.balance) };
    }
    case 'pickValue': {
      if (state.ring === null || state.ring.kind !== 'gauge') return state;
      const field = gaugeField(state.ring.id);
      if (field === null) return state;
      const picks = { ...state.picks, [field]: action.value };
      return { ...state, picks, ring: ringFor(picks, state.markPrice, state.balance) };
    }
    case 'refresh':
      return {
        ...state,
        markPrice: action.markPrice ?? state.markPrice,
        balance: action.balance ?? state.balance,
        ring: ringFor(state.picks, action.markPrice ?? state.markPrice, action.balance ?? state.balance),
      };
    case 'back': {
      const key = lastFilledPick(state.picks);
      if (key === null) return state;
      const picks = { ...state.picks };
      delete picks[key];
      return { ...state, picks, ring: ringFor(picks, state.markPrice, state.balance) };
    }
    case 'reset':
      return initRadialState(state.markPrice);
  }
}

// ---------------------------------------------------------------------------
// Ring geometry
// ---------------------------------------------------------------------------

const SECTOR_GAP_DEG = 2.4;
/** Radii in % of the sector button's own box: outer = inscribed circle, so the
 * donut ring always lands exactly on the plate margin. */
const SECTOR_OUTER_PCT = 50;
const SECTOR_INNER_PCT = 27;
const SECTOR_LABEL_RADIUS_PCT = 38;

const rad = (deg: number): number => (deg * Math.PI) / 180;
const point = (angleDeg: number, radiusPct: number): string =>
  `${(50 + radiusPct * Math.cos(rad(angleDeg))).toFixed(2)}% ${(50 + radiusPct * Math.sin(rad(angleDeg))).toFixed(2)}%`;

/**
 * Donut-sector `clip-path: polygon()` for option `index` of `count`, starting
 * at 12 o'clock and running clockwise, with a hairline gap between sectors.
 * The gap shows the plate beneath, so sectors never need borders.
 */
export function sectorClipPath(index: number, count: number): string {
  const sweep = 360 / count;
  const a0 = -90 + index * sweep + SECTOR_GAP_DEG / 2;
  const a1 = -90 + (index + 1) * sweep - SECTOR_GAP_DEG / 2;
  const outer: string[] = [];
  const steps = Math.max(2, Math.ceil((a1 - a0) / 12) + 1);
  for (let step = 0; step <= steps; step++) outer.push(point(a0 + ((a1 - a0) * step) / steps, SECTOR_OUTER_PCT));
  const inner: string[] = [];
  for (let step = steps; step >= 0; step--) inner.push(point(a0 + ((a1 - a0) * step) / steps, SECTOR_INNER_PCT));
  return `polygon(${outer.join(', ')}, ${inner.join(', ')})`;
}

/** Where to place a sector's upright label: mid-angle, mid-ring. */
export function sectorLabelPos(index: number, count: number): { x: string; y: string } {
  const mid = -90 + ((index + 0.5) * 360) / count;
  return {
    x: `${(50 + SECTOR_LABEL_RADIUS_PCT * Math.cos(rad(mid))).toFixed(2)}%`,
    y: `${(50 + SECTOR_LABEL_RADIUS_PCT * Math.sin(rad(mid))).toFixed(2)}%`,
  };
}

/** Donut-sector `clip-path` covering the active 300° sweep — the dead wedge at
 * the bottom is cut clean out, so the page shows through the notch. */
export function dialClipPath(): string {
  const a0 = SWEEP_START_DEG - 90; // 210 cw from top → svg angle offset
  const a1 = a0 + SWEEP_DEG;
  const outer: string[] = [];
  const inner: string[] = [];
  const steps = 30; // 10° facets — visually a smooth arc
  for (let step = 0; step <= steps; step++) outer.push(point(a0 + ((a1 - a0) * step) / steps, SECTOR_OUTER_PCT));
  for (let step = steps; step >= 0; step--) inner.push(point(a0 + ((a1 - a0) * step) / steps, SECTOR_INNER_PCT));
  return `polygon(${outer.join(', ')}, ${inner.join(', ')})`;
}
