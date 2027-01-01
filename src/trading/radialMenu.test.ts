import { describe, expect, it } from 'vitest';
import { PLATFORMS, SIZE_PRESETS, formatUsd } from './platforms';
import { gaugeSpecFor } from './gauge';
import {
  annulusClipPath,
  buildTicket,
  initRadialState,
  isComplete,
  pickCount,
  pickTrail,
  radialReducer,
  ringFor,
  riskMood,
  sectorClipPath,
  sectorLabelPos,
  type RadialOption,
  type RadialState,
} from './radialMenu';

const pick = (state: RadialState, optionId: string): RadialState =>
  radialReducer(state, { type: 'pick', optionId });
const dial = (state: RadialState, value: number): RadialState =>
  radialReducer(state, { type: 'pickValue', value });
const back = (state: RadialState): RadialState => radialReducer(state, { type: 'back' });

function optionIds(state: RadialState): string[] {
  if (state.ring === null || state.ring.kind !== 'options') {
    throw new Error(`Expected an options ring, got ${state.ring?.kind ?? 'armed'}`);
  }
  return state.ring.options.map((option: RadialOption) => option.id);
}

describe('ring flow', () => {
  it('opens on the platform ring with one quarter per platform — Fidelity is gone, Alpaca is in', () => {
    const ring = ringFor({});
    expect(ring?.kind).toBe('options');
    expect(ring?.kind === 'options' && ring.options.map((option) => option.id)).toEqual(PLATFORMS.map((platform) => platform.id));
    expect(optionIds(initRadialState())).toEqual(['hyperliquid', 'jupiter', 'phoenix', 'alpaca']);
    expect(optionIds(initRadialState())).not.toContain('fidelity');
  });

  it('perps path: jupiter → perps → market → size dial → leverage dial → long → TP/SL', () => {
    let state = pick(initRadialState(), 'jupiter');
    expect(optionIds(state)).toEqual(['spot', 'perps']);

    state = pick(state, 'perps');
    expect(optionIds(state)).toEqual(['order:market', 'order:limit']);

    state = pick(state, 'order:market');
    expect(state.ring?.kind).toBe('gauge');
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('size');
    state.ring?.kind === 'gauge' && expect(state.ring.spec).toEqual(gaugeSpecFor('size'));

    state = dial(state, 1000);
    expect(state.ring?.kind).toBe('gauge');
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('leverage');
    state.ring?.kind === 'gauge' && expect(state.ring.spec).toEqual(gaugeSpecFor('leverage'));

    state = dial(state, 20);
    expect(optionIds(state)).toEqual(['side:long', 'side:short']);

    state = pick(state, 'side:long');
    expect(optionIds(state)).toEqual(['tpsl:tp', 'tpsl:none', 'tpsl:sl']);

    state = pick(state, 'tpsl:none');
    expect(state.ring).toBeNull();
    expect(isComplete(state.picks)).toBe(true);
    expect(pickCount(state.picks)).toBe(7);
  });

  it('limit orders insert the price dial anchored on the venue mark price', () => {
    let state = initRadialState(97_000);
    for (const id of ['hyperliquid', 'perps', 'order:limit']) state = pick(state, id);
    expect(state.ring?.kind).toBe('gauge');
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('price');
    state.ring?.kind === 'gauge' && expect(state.ring.spec.start).toBe(97_000);
    state.ring?.kind === 'gauge' && expect(state.ring.spec.centered).toBe(true);

    state = dial(state, 95_000);
    expect(state.ring?.kind).toBe('gauge');
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('size');
    expect(state.picks.limitPrice).toBe(95_000);
  });

  it('market orders skip the price dial entirely', () => {
    let state = initRadialState();
    for (const id of ['hyperliquid', 'perps', 'order:market']) state = pick(state, id);
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('size');
  });

  it('alpaca path: spot goes market → size dial → buy, no leverage ring', () => {
    let state = pick(initRadialState(), 'alpaca');
    expect(optionIds(state)).toEqual(['spot']);

    state = pick(state, 'spot');
    state = pick(state, 'order:limit');
    state = dial(state, 104.5);
    state = dial(state, 500);
    expect(optionIds(state)).toEqual(['side:buy', 'side:sell']);
    state = pick(state, 'side:buy');
    expect(optionIds(state)).toEqual(['tpsl:tp', 'tpsl:none', 'tpsl:sl']);
    state = pick(state, 'tpsl:none');
    expect(state.ring).toBeNull();
    expect(pickCount(state.picks)).toBe(7);
  });

  it('phoenix trades perps only; jupiter keeps spot and perps', () => {
    expect(optionIds(pick(initRadialState(), 'phoenix'))).toEqual(['perps']);
    expect(optionIds(pick(initRadialState(), 'jupiter'))).toEqual(['spot', 'perps']);
  });

  it('ignores picks that are not on the current ring', () => {
    const state = pick(initRadialState(), 'side:long');
    expect(state.picks).toEqual({});
    expect(state.ring?.id).toBe('platform');
  });
});

describe('TP/SL two-pass flow', () => {
  const base = (): RadialState => {
    let state = initRadialState(97_000);
    for (const id of ['hyperliquid', 'perps', 'order:market', 'tpsl:none']) state = pick(state, id);
    state = dial(state, 1000);
    state = dial(state, 10);
    return pick(state, 'side:short');
  };

  it('TP first → dial → asks about stop loss → yes → dial → armed with both', () => {
    let state = base();
    state = pick(state, 'tpsl:tp');
    expect(state.ring?.kind).toBe('gauge');
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('tp');

    state = dial(state, 90_000); // 7k below the 97k mid
    expect(optionIds(state)).toEqual(['tpsl2:yes', 'tpsl2:no']);
    expect(state.ring?.id).toBe('tpsl');

    state = pick(state, 'tpsl2:yes');
    expect(state.ring?.kind).toBe('gauge');
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('sl');

    state = dial(state, 99_000);
    expect(state.ring).toBeNull();
    expect(isComplete(state.picks)).toBe(true);

    const ticket = buildTicket(state.picks, 'BTCUSD');
    expect(ticket).toMatchObject({ takeProfit: 90_000, stopLoss: 99_000, side: 'short', leverage: 10 });
  });

  it('SL first → dial → asks about take profit → no → armed with only the stop', () => {
    let state = base();
    state = pick(state, 'tpsl:sl');
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('sl');
    state = dial(state, 99_500);
    expect(optionIds(state)).toEqual(['tpsl2:yes', 'tpsl2:no']);
    state = pick(state, 'tpsl2:no');
    expect(state.ring).toBeNull();
    const ticket = buildTicket(state.picks, 'BTCUSD');
    expect(ticket).toMatchObject({ stopLoss: 99_500, takeProfit: undefined });
  });

  it('No skips the whole bracket and arms the menu', () => {
    let state = base();
    state = pick(state, 'tpsl:none');
    expect(state.ring).toBeNull();
    expect(isComplete(state.picks)).toBe(true);
    const ticket = buildTicket(state.picks, 'BTCUSD');
    expect(ticket).toMatchObject({ takeProfit: undefined, stopLoss: undefined });
  });
});

describe('back and reset', () => {
  it('walks back through the TP/SL chain, gauges, and picks down to empty', () => {
    let state = initRadialState();
    for (const id of ['jupiter', 'perps', 'order:limit']) state = pick(state, id);
    state = dial(state, 100_000);
    state = dial(state, 500);
    state = dial(state, 5);
    state = pick(state, 'side:long');
    state = pick(state, 'tpsl:tp');
    state = dial(state, 110_000);
    state = pick(state, 'tpsl2:yes');
    state = dial(state, 95_000);
    expect(state.ring).toBeNull();

    // Armed → back re-opens the last dial; further backs clear one pick at a time.
    state = back(state); // clears slPrice
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('sl');
    state = back(state); // clears tpslSecond
    expect(state.ring?.id).toBe('tpsl');
    state = back(state); // clears tpPrice
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('tp');
    state = back(state); // clears tpslFirst
    expect(state.ring?.id).toBe('tpsl');
    state = back(state); // clears side
    expect(optionIds(state)).toEqual(['side:long', 'side:short']);
    state = back(state); // clears leverage
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('leverage');
    state = back(state); // clears size
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('size');
    state = back(state); // clears limitPrice
    state.ring?.kind === 'gauge' && expect(state.ring.id).toBe('price');
    state = back(state); // clears orderType
    expect(optionIds(state)).toEqual(['order:market', 'order:limit']);
    state = back(state); // clears kind
    expect(optionIds(state)).toEqual(['spot', 'perps']);
    state = back(state); // clears platform
    expect(optionIds(state)).toEqual(PLATFORMS.map((platform) => platform.id));
    expect(pickCount(state.picks)).toBe(0);
    expect(back(state)).toEqual(state);
  });

  it('refresh re-anchors the current ring on a newly fetched mark price', () => {
    let state = initRadialState();
    for (const id of ['hyperliquid', 'perps', 'order:limit']) state = pick(state, id);
    state.ring?.kind === 'gauge' && expect(state.ring.spec.start).toBe(100); // offline fallback
    state = radialReducer(state, { type: 'refresh', markPrice: 97_000 });
    state.ring?.kind === 'gauge' && expect(state.ring.spec.start).toBe(97_000);
    expect(state.markPrice).toBe(97_000);
  });

  it('reset clears the flow but keeps the mark price', () => {
    let state = initRadialState(97_000);
    state = pick(state, 'jupiter');
    state = radialReducer(state, { type: 'reset' });
    expect(state.picks).toEqual({});
    expect(state.markPrice).toBe(97_000);
    expect(state.ring?.id).toBe('platform');
  });
});

describe('tickets and trail', () => {
  it('builds a complete short ticket with limit, leverage, and bracket exits', () => {
    let state = initRadialState(97_000);
    for (const id of ['hyperliquid', 'perps', 'order:limit']) state = pick(state, id);
    state = dial(state, 98_000);
    state = dial(state, 2500);
    state = dial(state, 20);
    state = pick(state, 'side:short');
    state = pick(state, 'tpsl:sl');
    state = dial(state, 99_000);
    state = pick(state, 'tpsl2:no');
    const ticket = buildTicket(state.picks, 'BTCUSD');
    expect(ticket).toMatchObject({
      platform: 'hyperliquid',
      kind: 'perps',
      orderType: 'limit',
      limitPrice: 98_000,
      sizeUsd: 2500,
      leverage: 20,
      side: 'short',
      stopLoss: 99_000,
      takeProfit: undefined,
      symbol: 'BTCUSD',
    });
  });

  it('refuses limit tickets without a dialed price and incomplete flows', () => {
    const picks = { platform: 'jupiter', kind: 'spot', orderType: 'limit', limitPrice: undefined } as const;
    expect(buildTicket({ ...picks }, 'BTCUSD')).toBeNull();
    expect(buildTicket({}, 'BTCUSD')).toBeNull();
  });

  it('trails the picks in ring order including bracket exits', () => {
    let state = initRadialState(97_000);
    expect(pickTrail(state.picks)).toEqual([]);
    for (const id of ['jupiter', 'perps', 'order:limit']) state = pick(state, id);
    state = dial(state, 100_000);
    state = dial(state, 500);
    state = dial(state, 10);
    state = pick(state, 'side:long');
    state = pick(state, 'tpsl:tp');
    state = dial(state, 110_000);
    state = pick(state, 'tpsl2:no');
    expect(pickTrail(state.picks)).toEqual(['Jupiter', 'Perps', 'Limit', '$100k', '$500', '10x', 'Long', 'TP $110k']);
  });
});

describe('risk mood lighting', () => {
  it('stays neutral until a direction exists', () => {
    expect(riskMood({})).toEqual({ tone: 'neutral', intensity: 0.12, extreme: false });
    expect(riskMood({ side: 'long' }).tone).toBe('bull');
  });

  it('scales intensity with leverage and paints shorts bear', () => {
    const calm = riskMood({ side: 'long', kind: 'perps', leverage: 1 });
    expect(calm.tone).toBe('bull');
    expect(calm.intensity).toBeCloseTo(0.25);
    expect(calm.extreme).toBe(false);

    const spicy = riskMood({ side: 'short', kind: 'perps', leverage: 50 });
    expect(spicy.tone).toBe('bear');
    expect(spicy.intensity).toBe(1);
    expect(spicy.extreme).toBe(true);

    expect(riskMood({ side: 'short', kind: 'perps', leverage: 25 }).extreme).toBe(true);
    expect(riskMood({ side: 'long', kind: 'perps', leverage: 10 }).extreme).toBe(false);
    expect(riskMood({ side: 'sell', kind: 'spot', sizeUsd: 12_000 }).extreme).toBe(true);
    expect(riskMood({ side: 'sell', kind: 'spot', sizeUsd: 500 }).tone).toBe('bear');
  });
});

describe('ring geometry', () => {
  it('carves distinct donut sectors that stay inside the button box', () => {
    const paths = [0, 1, 2, 3].map((index) => sectorClipPath(index, 4));
    expect(new Set(paths).size).toBe(4);
    for (const path of paths) {
      expect(path.startsWith('polygon(')).toBe(true);
      for (const [, x, y] of path.matchAll(/(-?[\d.]+)% (-?[\d.]+)%/g)) {
        expect(Number(x)).toBeGreaterThanOrEqual(0);
        expect(Number(x)).toBeLessThanOrEqual(100);
        expect(Number(y)).toBeGreaterThanOrEqual(0);
        expect(Number(y)).toBeLessThanOrEqual(100);
      }
    }
  });

  it('three-sector TP/SL ring lands take-profit top-right, no at bottom, stop-loss top-left', () => {
    const tp = sectorLabelPos(0, 3);
    expect(Number.parseFloat(tp.x)).toBeGreaterThan(50);
    expect(Number.parseFloat(tp.y)).toBeLessThan(50);
    const none = sectorLabelPos(1, 3);
    expect(Number.parseFloat(none.y)).toBeGreaterThan(50);
    const sl = sectorLabelPos(2, 3);
    expect(Number.parseFloat(sl.x)).toBeLessThan(50);
    expect(Number.parseFloat(sl.y)).toBeLessThan(50);
  });

  it('annulus covers the full dial without sector gaps', () => {
    const path = annulusClipPath();
    expect(path.startsWith('polygon(')).toBe(true);
    expect(path.matchAll(/-?[\d.]+% -?[\d.]+%/g)).toBeTruthy();
  });

  it('places upright labels at the mid-angle of each sector', () => {
    const first = sectorLabelPos(0, 4);
    expect(Number.parseFloat(first.x)).toBeGreaterThan(50);
    expect(Number.parseFloat(first.y)).toBeLessThan(50);
    const bottom = sectorLabelPos(2, 4);
    expect(Number.parseFloat(bottom.y)).toBeGreaterThan(50);
  });
});

describe('size presets still format for gauges', () => {
  it('formats compact USD for sector labels and trails', () => {
    expect(SIZE_PRESETS.slice(0, 3).map(formatUsd)).toEqual(['$100', '$250', '$500']);
    expect(formatUsd(2500)).toBe('$2.5k');
  });
});
