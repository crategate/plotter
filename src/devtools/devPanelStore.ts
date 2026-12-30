import { create } from 'zustand';

/**
 * Developer tuning panel state — ONLY populated when Kev explicitly asks to dial
 * a feature/animation via sliders or pickers (see .agents/dev-panel.md).
 * Slider drags write `values` here; chart rAF loops read via `getState()` per
 * frame (never subscribe React per-frame to these values).
 */

export type DevFieldValue = number | string | boolean;

export interface DevSliderField {
  kind: 'slider';
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit?: string;
  group?: string;
}
export interface DevColorField {
  kind: 'color';
  key: string;
  label: string;
  default: string;
  group?: string;
}
export interface DevToggleField {
  kind: 'toggle';
  key: string;
  label: string;
  default: boolean;
  group?: string;
}
export type DevField = DevSliderField | DevColorField | DevToggleField;

export interface DevActionButton {
  /** Handler id registered via `registerDevAction`. */
  id: string;
  label: string;
}

export interface DevPanelSpec {
  id: string;
  title: string;
  subtitle?: string;
  fields: DevField[];
  actions?: DevActionButton[];
}

export function defaultsForSpec(spec: DevPanelSpec | null): Record<string, DevFieldValue> {
  if (spec === null) return {};
  const out: Record<string, DevFieldValue> = {};
  for (const field of spec.fields) out[field.key] = field.default;
  return out;
}

export function defaultPanelPosition(panelWidth = 288): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 64, y: 176 };
  // Sits left of the right price gutter so axis labels stay visible while dialing them.
  return { x: Math.max(12, window.innerWidth - panelWidth - 92), y: 176 };
}

interface DevPanelState {
  spec: DevPanelSpec | null;
  open: boolean;
  collapsed: boolean;
  pos: { x: number; y: number };
  values: Record<string, DevFieldValue>;
  /** Load a spec; same id keeps live-dialed values across HMR, new id resets to defaults and opens. */
  loadSpec: (spec: DevPanelSpec | null) => void;
  setOpen: (open: boolean) => void;
  toggleCollapsed: () => void;
  setPos: (pos: { x: number; y: number }) => void;
  setValue: (key: string, value: DevFieldValue) => void;
  resetValues: () => void;
}

export const useDevPanelStore = create<DevPanelState>((set, get) => ({
  spec: null,
  open: false,
  collapsed: false,
  pos: defaultPanelPosition(),
  values: {},
  loadSpec: (spec) => {
    if (spec === null) {
      const cur = get();
      if (cur.spec === null && !cur.open) return;
      set({ spec: null, open: false, values: {} });
      return;
    }
    const prev = get();
    if (prev.spec === spec) return;
    if (prev.spec?.id === spec.id) {
      const defaults = defaultsForSpec(spec);
      const merged: Record<string, DevFieldValue> = { ...defaults };
      for (const key of Object.keys(merged)) {
        if (prev.values[key] !== undefined) merged[key] = prev.values[key]!;
      }
      set({ spec, values: merged });
    } else {
      set({ spec, values: defaultsForSpec(spec), open: true, collapsed: false });
    }
  },
  setOpen: (open) => set({ open }),
  toggleCollapsed: () => set((s) => ({ collapsed: !s.collapsed })),
  setPos: (pos) => set({ pos }),
  setValue: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
  resetValues: () => set({ values: defaultsForSpec(get().spec) }),
}));

/** Numeric read with finite + bounds guard so a bad value can never NaN the chart rAF loop. */
export function readNumber(values: Record<string, DevFieldValue>, key: string, fallback: number, min: number, max: number): number {
  const raw = values[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
}

// Imperative command handlers (e.g. Replay flatten) live outside React state.
const actionHandlers = new Map<string, () => void>();

export function registerDevAction(id: string, handler: () => void): () => void {
  actionHandlers.set(id, handler);
  return () => {
    if (actionHandlers.get(id) === handler) actionHandlers.delete(id);
  };
}

export function runDevAction(id: string): void {
  actionHandlers.get(id)?.();
}
