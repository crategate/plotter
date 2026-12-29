import { readNumber, useDevPanelStore, type DevPanelSpec } from './devPanelStore';

export const FLATTEN_TUNING_DEFAULTS = {
  speed: 1,
  peakScale: 0.035,
  peakOpacity: 0.1,
  fadePower: 0.6,
  grayscale: 0,
  blur: 0,
  axisOutPoint: 0.55,
  axisInStart: 0.2,
  gutterRelax: 1,
} as const;

export interface FlattenTuning {
  speed: number;
  peakScale: number;
  peakOpacity: number;
  fadePower: number;
  grayscale: number;
  blur: number;
  axisOutPoint: number;
  axisInStart: number;
  gutterRelax: number;
}

export const FLATTEN_DEV_SPEC: DevPanelSpec = {
  id: 'flatten-transition',
  title: 'Flatten Transition',
  subtitle: 'Live · applies next frame',
  actions: [{ id: 'flatten.preview', label: 'Replay flatten' }],
  fields: [
    { kind: 'slider', key: 'speed', label: 'Animation speed', min: 0.25, max: 3, step: 0.05, default: 1, unit: '×', group: 'Timing' },
    { kind: 'slider', key: 'peakScale', label: 'Peak squash height', min: 0.01, max: 0.3, step: 0.005, default: 0.035, group: 'Flatten shape' },
    { kind: 'slider', key: 'peakOpacity', label: 'Peak opacity (at line)', min: 0, max: 1, step: 0.01, default: 0.1, group: 'Opacity & surface' },
    { kind: 'slider', key: 'fadePower', label: 'Fade speed (early drop)', min: 0.2, max: 2.5, step: 0.05, default: 0.6, group: 'Opacity & surface' },
    { kind: 'slider', key: 'grayscale', label: 'Grayscale at peak', min: 0, max: 1, step: 0.01, default: 0, group: 'Opacity & surface' },
    { kind: 'slider', key: 'blur', label: 'Gaussian blur at peak', min: 0, max: 12, step: 0.25, default: 0, unit: 'px', group: 'Opacity & surface' },
    { kind: 'slider', key: 'axisOutPoint', label: 'Numbers gone by (squash)', min: 0.1, max: 1, step: 0.05, default: 0.55, group: 'Axis numbers & gutter' },
    { kind: 'slider', key: 'axisInStart', label: 'Numbers return at (expand)', min: 0, max: 0.8, step: 0.05, default: 0.2, group: 'Axis numbers & gutter' },
    { kind: 'slider', key: 'gutterRelax', label: 'Gutter width glide share', min: 0.1, max: 1, step: 0.05, default: 1, group: 'Axis numbers & gutter' },
    { kind: 'toggle', key: 'loop', label: 'Loop preview', default: false, group: 'Preview' },
  ],
};

/** Read imperatively once per rAF tick — never per React render. */
export function readFlattenTuning(): FlattenTuning {
  const values = useDevPanelStore.getState().values;
  const d = FLATTEN_TUNING_DEFAULTS;
  return {
    speed: readNumber(values, 'speed', d.speed, 0.1, 6),
    peakScale: readNumber(values, 'peakScale', d.peakScale, 0.005, 1),
    peakOpacity: readNumber(values, 'peakOpacity', d.peakOpacity, 0, 1),
    fadePower: readNumber(values, 'fadePower', d.fadePower, 0.05, 6),
    grayscale: readNumber(values, 'grayscale', d.grayscale, 0, 1),
    blur: readNumber(values, 'blur', d.blur, 0, 24),
    axisOutPoint: readNumber(values, 'axisOutPoint', d.axisOutPoint, 0.05, 1),
    axisInStart: readNumber(values, 'axisInStart', d.axisInStart, 0, 0.9),
    gutterRelax: readNumber(values, 'gutterRelax', d.gutterRelax, 0.05, 1),
  };
}
