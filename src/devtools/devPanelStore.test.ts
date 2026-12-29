import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultsForSpec,
  readNumber,
  registerDevAction,
  runDevAction,
  useDevPanelStore,
  type DevPanelSpec,
} from './devPanelStore';
import { readFlattenTuning } from './flattenTuning';

const specA: DevPanelSpec = {
  id: 'test-a',
  title: 'Test A',
  fields: [
    { kind: 'slider', key: 'blur', label: 'Blur', min: 0, max: 10, step: 0.5, default: 2 },
    { kind: 'color', key: 'shadowColor', label: 'Shadow color', default: '#112233' },
    { kind: 'toggle', key: 'loop', label: 'Loop', default: false },
  ],
};

describe('devPanelStore', () => {
  beforeEach(() => {
    useDevPanelStore.getState().loadSpec(null);
  });

  it('keeps values merged for the same spec id (HMR keeps dialed-in values) and resets on new spec id', () => {
    useDevPanelStore.getState().loadSpec(specA);
    expect(useDevPanelStore.getState().open).toBe(true);
    expect(useDevPanelStore.getState().values.blur).toBe(2);
    useDevPanelStore.getState().setValue('blur', 7.5);
    useDevPanelStore.getState().loadSpec({ ...specA, title: 'Renamed' });
    expect(useDevPanelStore.getState().values.blur).toBe(7.5);
    useDevPanelStore.getState().loadSpec({ ...specA, id: 'other' });
    expect(useDevPanelStore.getState().values.blur).toBe(2);
  });

  it('resetValues restores defaults and null spec clears the panel', () => {
    useDevPanelStore.getState().loadSpec(specA);
    useDevPanelStore.getState().setValue('shadowColor', '#abcdef');
    useDevPanelStore.getState().resetValues();
    expect(useDevPanelStore.getState().values.shadowColor).toBe(defaultsForSpec(specA).shadowColor);
    useDevPanelStore.getState().loadSpec(null);
    expect(useDevPanelStore.getState().spec).toBeNull();
    expect(useDevPanelStore.getState().open).toBe(false);
  });

  it('readNumber falls back on non-finite/non-number and clamps bounds', () => {
    expect(readNumber({ x: 'bad' }, 'x', 3, 0, 10)).toBe(3);
    expect(readNumber({ x: Number.NaN }, 'x', 3, 0, 10)).toBe(3);
    expect(readNumber({ x: 99 }, 'x', 3, 0, 10)).toBe(10);
    expect(readNumber({ x: -4 }, 'x', 3, 0, 10)).toBe(0);
  });

  it('action registry runs registered handler and unregisters cleanly', () => {
    const fn = vi.fn();
    const unreg = registerDevAction('t.run', fn);
    runDevAction('t.run');
    expect(fn).toHaveBeenCalledTimes(1);
    unreg();
    runDevAction('t.run');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('readFlattenTuning returns defaults when values absent and live overrides when set', () => {
    useDevPanelStore.getState().loadSpec(null);
    expect(readFlattenTuning().grayscale).toBe(0);
    expect(readFlattenTuning().speed).toBe(1);
    useDevPanelStore.setState((s) => ({ values: { ...s.values, grayscale: 0.8, blur: 4.5, speed: 2, peakOpacity: 0.25 } }));
    const t = readFlattenTuning();
    expect(t.grayscale).toBe(0.8);
    expect(t.blur).toBe(4.5);
    expect(t.speed).toBe(2);
    expect(t.peakOpacity).toBe(0.25);
  });
});
