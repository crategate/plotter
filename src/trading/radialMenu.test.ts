import { describe, expect, it } from 'vitest';
import { LEVERAGE_STEPS, PLATFORMS, SIZE_PRESETS, formatUsd } from './platforms';
import {
  buildTicket,
  initRadialState,
  isComplete,
  pickCount,
  pickTrail,
  radialReducer,
  ringFor,
  sectorClipPath,
  sectorLabelPos,
  type RadialState,
} from './radialMenu';

const pick = (state: RadialState, optionId: string): RadialState =>
  radialReducer(state, { type: 'pick', optionId });
const back = (state: RadialState): RadialState => radialReducer(state, { type: 'back' });

describe('ring flow', () => {
  it('opens on the platform ring with one quarter per platform', () => {
    const ring = ringFor({});
    expect(ring?.id).toBe('platform');
    expect(ring?.options.map((option) => option.id)).toEqual(PLATFORMS.map((platform) => platform.id));
    expect(ring?.options).toHaveLength(4);
  });

  it('perps path: jupiter → perps → size → leverage → side → armed', () => {
    let state = initRadialState();
    state = pick(state, 'jupiter');
    expect(state.ring?.id).toBe('kind');
    expect(state.ring?.options.map((option) => option.id)).toEqual(['spot', 'perps']);

    state = pick(state, 'perps');
    expect(state.ring?.id).toBe('size');
    expect(state.ring?.options.map((option) => option.label)).toEqual(SIZE_PRESETS.map(formatUsd));

    state = pick(state, 'size:1000');
    expect(state.ring?.id).toBe('leverage');
    expect(state.ring?.options.map((option) => option.label)).toEqual(LEVERAGE_STEPS.map((step) => `${step}x`));

    state = pick(state, 'lev:10');
    expect(state.ring?.id).toBe('side');
    expect(state.ring?.options.map((option) => option.id)).toEqual(['side:long', 'side:short']);

    state = pick(state, 'side:long');
    expect(state.ring).toBeNull();
    expect(isComplete(state.picks)).toBe(true);
    expect(pickCount(state.picks)).toBe(5);
  });

  it('fidelity path skips the leverage ring and offers options contracts', () => {
    let state = pick(initRadialState(), 'fidelity');
    expect(state.ring?.id).toBe('kind');
    expect(state.ring?.options.map((option) => option.id)).toEqual(['spot', 'options']);

    state = pick(state, 'options');
    expect(state.ring?.id).toBe('size');
    state = pick(state, 'size:250');
    // No leverage ring for equities/options: straight to the side ring.
    expect(state.ring?.id).toBe('side');
    expect(state.ring?.options.map((option) => option.id)).toEqual(['side:buy', 'side:sell']);

    state = pick(state, 'side:sell');
    expect(state.ring).toBeNull();
    expect(pickCount(state.picks)).toBe(4);
  });

  it('spots other platforms get spot and perps kinds', () => {
    for (const platform of ['jupiter', 'phoenix', 'hyperliquid'] as const) {
      const state = pick(initRadialState(), platform);
      expect(state.ring?.options.map((option) => option.id)).toEqual(['spot', 'perps']);
    }
  });

  it('ignores picks that are not on the current ring', () => {
    const state = pick(initRadialState(), 'side:long');
    expect(state.picks).toEqual({});
    expect(state.ring?.id).toBe('platform');
  });
});

describe('back and reset', () => {
  it('walks back one ring at a time, down to an empty flow', () => {
    let state = initRadialState();
    for (const id of ['jupiter', 'perps', 'size:500', 'lev:5', 'side:short']) state = pick(state, id);
    expect(state.ring).toBeNull();

    state = back(state);
    expect(state.ring?.id).toBe('side');
    expect(state.picks.side).toBeUndefined();
    expect(state.picks.leverage).toBe(5);

    state = back(state);
    expect(state.ring?.id).toBe('leverage');
    state = back(state);
    expect(state.ring?.id).toBe('size');
    state = back(state);
    expect(state.ring?.id).toBe('kind');
    state = back(state);
    expect(state.ring?.id).toBe('platform');
    expect(pickCount(state.picks)).toBe(0);

    // Back on an empty flow changes nothing; the menu owner closes instead.
    expect(back(state)).toEqual(state);
  });

  it('clears the whole flow on reset', () => {
    let state = pick(initRadialState(), 'fidelity');
    state = radialReducer(state, { type: 'reset' });
    expect(state).toEqual(initRadialState());
  });
});

describe('tickets and trail', () => {
  it('builds a ticket with the chart symbol and 1x for spot', () => {
    let state = initRadialState();
    for (const id of ['phoenix', 'spot', 'size:2500']) state = pick(state, id);
    state = pick(state, 'side:buy');
    const ticket = buildTicket(state.picks, 'BTCUSD');
    expect(ticket).toMatchObject({
      platform: 'phoenix',
      kind: 'spot',
      sizeUsd: 2500,
      leverage: 1,
      side: 'buy',
      symbol: 'BTCUSD',
    });
    expect(ticket?.id).toBeDefined();
    expect(ticket?.createdAt).toBeGreaterThan(0);
  });

  it('keeps picked leverage on perp tickets', () => {
    let state = initRadialState();
    for (const id of ['hyperliquid', 'perps', 'size:500', 'lev:20', 'side:short']) state = pick(state, id);
    expect(buildTicket(state.picks, 'SOLUSD')).toMatchObject({ leverage: 20, side: 'short', kind: 'perps' });
  });

  it('refuses to build a ticket from incomplete picks', () => {
    expect(buildTicket({ platform: 'jupiter' }, 'BTCUSD')).toBeNull();
    expect(buildTicket({}, 'BTCUSD')).toBeNull();
  });

  it('trails the picks in ring order', () => {
    let state = initRadialState();
    expect(pickTrail(state.picks)).toEqual([]);
    for (const id of ['jupiter', 'perps', 'size:500', 'lev:10', 'side:long']) state = pick(state, id);
    expect(pickTrail(state.picks)).toEqual(['Jupiter', 'Perps', '$500', '10x', 'Long']);
  });
});

describe('sector geometry', () => {
  it('carves distinct donut sectors that stay inside the button box', () => {
    const paths = [0, 1, 2, 3].map((index) => sectorClipPath(index, 4));
    expect(new Set(paths).size).toBe(4);
    for (const path of paths) {
      expect(path.startsWith('polygon(')).toBe(true);
      // Every coordinate stays within the box: percentages are 0..100.
      for (const [, x, y] of path.matchAll(/(-?[\d.]+)% (-?[\d.]+)%/g)) {
        expect(Number(x)).toBeGreaterThanOrEqual(0);
        expect(Number(x)).toBeLessThanOrEqual(100);
        expect(Number(y)).toBeGreaterThanOrEqual(0);
        expect(Number(y)).toBeLessThanOrEqual(100);
      }
    }
  });

  it('places upright labels at the mid-angle, mid-ring of each sector', () => {
    // Sector 0 starts at 12 o'clock: its label sits in the upper-right quarter.
    const first = sectorLabelPos(0, 4);
    expect(Number.parseFloat(first.x)).toBeGreaterThan(50);
    expect(Number.parseFloat(first.y)).toBeLessThan(50);
    // Sector 2 of 4 is the bottom quarter.
    const bottom = sectorLabelPos(2, 4);
    expect(Number.parseFloat(bottom.y)).toBeGreaterThan(50);
    // Sector labels for a 6-sector ring still land inside the box.
    for (let index = 0; index < 6; index++) {
      const pos = sectorLabelPos(index, 6);
      expect(Number.parseFloat(pos.x)).toBeGreaterThanOrEqual(0);
      expect(Number.parseFloat(pos.x)).toBeLessThanOrEqual(100);
      expect(Number.parseFloat(pos.y)).toBeGreaterThanOrEqual(0);
      expect(Number.parseFloat(pos.y)).toBeLessThanOrEqual(100);
    }
  });
});
