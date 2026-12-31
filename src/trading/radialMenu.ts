/**
 * Radial trade menu state machine — pure and unit-tested, like keymap.ts.
 * The flow mirrors a CS2 buy menu: each ring pick advances to the next ring,
 * the last pick arms the center FIRE readout, and Esc walks back one ring.
 *
 * Ring order: platform → trade kind → size → leverage (perps only) → side.
 */

import type { TradePicks, TradeTicket } from '../types/trading';
import {
  LEVERAGE_STEPS,
  PLATFORMS,
  SIZE_PRESETS,
  SIDE_LABEL,
  TRADE_KIND_LABEL,
  TRADE_KIND_META,
  formatUsd,
  platformFor,
  sidesFor,
} from './platforms';

export type RingId = 'platform' | 'kind' | 'size' | 'leverage' | 'side';

export interface RadialOption {
  /** Stable id resolved against the current ring when picked. */
  id: string;
  /** Short sector label. */
  label: string;
  /** Big phosphor readout shown in the middle while hovering. */
  centerLabel: string;
  /** Secondary line under the center readout. */
  centerMeta: string;
  /** The pick this option commits when clicked. */
  pick: Partial<TradePicks>;
}

export interface RadialRing {
  id: RingId;
  title: string;
  options: RadialOption[];
}

/** The ring the user is on next, or null once every pick is made (FIRE). */
export function ringFor(picks: TradePicks): RadialRing | null {
  if (picks.platform === undefined) {
    return {
      id: 'platform',
      title: 'Platform',
      options: PLATFORMS.map((platform) => ({
        id: platform.id,
        label: platform.name,
        centerLabel: platform.name,
        centerMeta: platform.blurb,
        pick: { platform: platform.id },
      })),
    };
  }
  const spec = platformFor(picks.platform);
  if (picks.kind === undefined) {
    return {
      id: 'kind',
      title: 'Contract',
      options: spec.kinds.map((kind) => ({
        id: kind,
        label: TRADE_KIND_LABEL[kind],
        centerLabel: TRADE_KIND_LABEL[kind].toUpperCase(),
        centerMeta: TRADE_KIND_META[kind],
        pick: { kind },
      })),
    };
  }
  if (picks.sizeUsd === undefined) {
    return {
      id: 'size',
      title: 'Size',
      options: SIZE_PRESETS.map((size) => ({
        id: `size:${size}`,
        label: formatUsd(size),
        centerLabel: formatUsd(size),
        centerMeta: 'Notional',
        pick: { sizeUsd: size },
      })),
    };
  }
  if (picks.kind === 'perps' && picks.leverage === undefined) {
    return {
      id: 'leverage',
      title: 'Leverage',
      options: LEVERAGE_STEPS.map((leverage) => ({
        id: `lev:${leverage}`,
        label: `${leverage}x`,
        centerLabel: `${leverage}x`,
        centerMeta: leverage === 1 ? 'No leverage' : 'Max leverage',
        pick: { leverage },
      })),
    };
  }
  if (picks.side === undefined) {
    const sides = sidesFor(picks.kind);
    return {
      id: 'side',
      title: 'Direction',
      options: sides.map((side) => ({
        id: `side:${side}`,
        label: SIDE_LABEL[side],
        centerLabel: SIDE_LABEL[side].toUpperCase(),
        centerMeta: picks.kind === 'perps' ? 'Position direction' : 'Order side',
        pick: { side },
      })),
    };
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

/** Builds the ticket to fire, or null while picks are incomplete. */
export function buildTicket(picks: TradePicks, symbol: string): TradeTicket | null {
  if (!isComplete(picks) || picks.platform === undefined || picks.kind === undefined || picks.side === undefined || picks.sizeUsd === undefined) {
    return null;
  }
  return {
    id: crypto.randomUUID(),
    platform: picks.platform,
    kind: picks.kind,
    sizeUsd: picks.sizeUsd,
    leverage: picks.leverage ?? 1,
    side: picks.side,
    symbol,
    createdAt: Date.now(),
  };
}

/** The picks so far, in ring order, for the breadcrumb readout. */
export function pickTrail(picks: TradePicks): string[] {
  const trail: string[] = [];
  if (picks.platform !== undefined) trail.push(platformFor(picks.platform).name);
  if (picks.kind !== undefined) trail.push(TRADE_KIND_LABEL[picks.kind]);
  if (picks.sizeUsd !== undefined) trail.push(formatUsd(picks.sizeUsd));
  if (picks.leverage !== undefined) trail.push(`${picks.leverage}x`);
  if (picks.side !== undefined) trail.push(SIDE_LABEL[picks.side]);
  return trail;
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

export interface RadialState {
  picks: TradePicks;
  /** Current ring, or null when armed to fire. */
  ring: RadialRing | null;
}

export type RadialAction = { type: 'pick'; optionId: string } | { type: 'back' } | { type: 'reset' };

export function initRadialState(): RadialState {
  return { picks: {}, ring: ringFor({}) };
}

/** Rings fill in this order; back clears the most recent one. */
const CLEAR_ORDER: Array<keyof TradePicks> = ['side', 'leverage', 'sizeUsd', 'kind', 'platform'];

export function radialReducer(state: RadialState, action: RadialAction): RadialState {
  switch (action.type) {
    case 'pick': {
      if (state.ring === null) return state;
      const option = state.ring.options.find((candidate) => candidate.id === action.optionId);
      if (option === undefined) return state;
      const picks = { ...state.picks, ...option.pick };
      return { picks, ring: ringFor(picks) };
    }
    case 'back': {
      const picks = { ...state.picks };
      for (const key of CLEAR_ORDER) {
        if (picks[key] !== undefined) {
          delete picks[key];
          break;
        }
      }
      return { picks, ring: ringFor(picks) };
    }
    case 'reset':
      return initRadialState();
  }
}

// ---------------------------------------------------------------------------
// Sector geometry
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
