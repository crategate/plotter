import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ACTIVE_DEV_PANEL } from './activeDevPanel';
import { MOTION } from '../chart/motion';
import {
  runDevAction,
  useDevPanelStore,
  type DevColorField,
  type DevField,
  type DevSliderField,
  type DevToggleField,
} from './devPanelStore';

const PANEL_WIDTH = 288;

function SliderRow({ field }: { field: DevSliderField }) {
  const value = useDevPanelStore((s) => {
    const v = s.values[field.key];
    return typeof v === 'number' ? v : field.default;
  });
  const setValue = useDevPanelStore((s) => s.setValue);
  const decimals = Math.max(0, (String(field.step).split('.')[1] ?? '').length);
  return (
    <label className="block py-0.5" title="Double-click fader to reset default">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-caption text-ink">{field.label}</span>
        <span className="tabular-nums text-caption text-accent">
          {value.toFixed(decimals)}
          {field.unit !== undefined ? <span className="ml-0.5 text-dim">{field.unit}</span> : null}
        </span>
      </span>
      <input
        type="range"
        aria-label={field.label}
        min={field.min}
        max={field.max}
        step={field.step}
        value={value}
        onChange={(e) => setValue(field.key, Number(e.target.value))}
        onDoubleClick={() => setValue(field.key, field.default)}
        className="pl-fader w-full"
      />
    </label>
  );
}

function ColorRow({ field }: { field: DevColorField }) {
  const value = useDevPanelStore((s) => {
    const v = s.values[field.key];
    return typeof v === 'string' ? v : field.default;
  });
  const setValue = useDevPanelStore((s) => s.setValue);
  return (
    <div className="flex items-center justify-between gap-2 py-1">
      <span className="text-caption text-ink">{field.label}</span>
      <span className="flex items-center gap-1.5">
        <span className="tabular-nums text-micro text-dim">{value}</span>
        <input
          type="color"
          aria-label={field.label}
          value={value}
          onChange={(e) => setValue(field.key, e.target.value)}
          className="h-6 w-9 cursor-pointer rounded-tight border border-line bg-raised p-0.5"
        />
      </span>
    </div>
  );
}

function ToggleRow({ field }: { field: DevToggleField }) {
  const value = useDevPanelStore((s) => {
    const v = s.values[field.key];
    return typeof v === 'boolean' ? v : field.default;
  });
  const setValue = useDevPanelStore((s) => s.setValue);
  return (
    <button
      type="button"
      aria-pressed={value}
      data-on={value}
      onClick={() => setValue(field.key, !value)}
      className="pl-key my-0.5 w-full text-caption"
    >
      <span className="pl-lamp" data-on={value} aria-hidden="true" />
      <span>{field.label}</span>
    </button>
  );
}

function FieldControl({ field }: { field: DevField }) {
  if (field.kind === 'slider') return <SliderRow field={field} />;
  if (field.kind === 'color') return <ColorRow field={field} />;
  return <ToggleRow field={field} />;
}

/**
 * Floating, draggable, collapsible developer tuning console.
 * Position updates during a drag stay imperative on an outer shell's transform
 * (zero React re-render per pointermove; `.pl-enter-pop` keeps its own transform
 * free for open/close motion on the inner housing). Ctrl+Shift+D toggles visibility.
 */
export function DeveloperPanel() {
  const spec = useDevPanelStore((s) => s.spec);
  const open = useDevPanelStore((s) => s.open);
  const collapsed = useDevPanelStore((s) => s.collapsed);
  const pos = useDevPanelStore((s) => s.pos);
  const resetValues = useDevPanelStore((s) => s.resetValues);

  const shellRef = useRef<HTMLDivElement>(null);
  const bodyWrapRef = useRef<HTMLDivElement>(null);
  const bodyInnerRef = useRef<HTMLDivElement>(null);
  const prevBodyHeightRef = useRef<number | null>(null);
  const dragRef = useRef<{ id: number; startX: number; startY: number; baseX: number; baseY: number; lastX: number; lastY: number } | null>(null);

  // Load (or HMR-refresh) the explicitly requested panel spec before first paint.
  useLayoutEffect(() => {
    useDevPanelStore.getState().loadSpec(ACTIVE_DEV_PANEL);
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.shiftKey || event.metaKey || event.altKey) return;
      if (event.code !== 'KeyD' && event.key.toLowerCase() !== 'd') return;
      if (useDevPanelStore.getState().spec === null) return;
      event.preventDefault();
      useDevPanelStore.getState().setOpen(!useDevPanelStore.getState().open);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // Keep window position reachable on viewport resize.
  useEffect(() => {
    const onResize = () => {
      const { pos: p, setPos } = useDevPanelStore.getState();
      const nx = Math.min(Math.max(-(PANEL_WIDTH - 120), p.x), window.innerWidth - 120);
      const ny = Math.min(Math.max(0, p.y), window.innerHeight - 40);
      if (nx !== p.x || ny !== p.y) setPos({ x: nx, y: ny });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useLayoutEffect(() => {
    if (shellRef.current !== null && dragRef.current === null) {
      shellRef.current.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
    }
  }, [pos]);

  // Collapsible body height glide (WAAPI pre-paint, token curves, no fill residue).
  useLayoutEffect(() => {
    const el = bodyWrapRef.current;
    const inner = bodyInnerRef.current;
    if (el === null || inner === null) return;
    const targetH = collapsed ? 0 : inner.offsetHeight;
    const fromH = prevBodyHeightRef.current ?? targetH;
    prevBodyHeightRef.current = targetH;
    if (Math.abs(fromH - targetH) < 0.5) {
      el.style.height = collapsed ? '0px' : '';
      return;
    }
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const rootStyle = getComputedStyle(document.documentElement);
    const durRaw = Number.parseFloat(rootStyle.getPropertyValue('--d-calm'));
    const duration = reduced ? 0 : Number.isFinite(durRaw) && durRaw > 0 ? durRaw : 240;
    const calm = rootStyle.getPropertyValue('--m-calm').trim() || MOTION.glide.css;
    const feather = rootStyle.getPropertyValue('--m-feather').trim() || MOTION.glide.css;
    el.style.height = collapsed ? '0px' : '';
    const hAnim = el.animate([{ height: `${fromH}px` }, { height: `${targetH}px` }], { duration, easing: calm });
    const oAnim = el.animate([{ opacity: fromH > targetH ? 1 : 0.2 }, { opacity: collapsed ? 0 : 1 }], { duration: Math.min(duration, 200), easing: feather });
    return () => {
      hAnim.cancel();
      oAnim.cancel();
    };
  }, [collapsed, spec]);

  if (spec === null) return null;

  const groups = new Map<string, DevField[]>();
  for (const field of spec.fields) {
    const name = field.group ?? 'Controls';
    const list = groups.get(name) ?? [];
    list.push(field);
    groups.set(name, list);
  }

  const onDragStart = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('button') !== null) return;
    const current = useDevPanelStore.getState().pos;
    dragRef.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, baseX: current.x, baseY: current.y, lastX: current.x, lastY: current.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onDragMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag === null || drag.id !== event.pointerId) return;
    const nx = Math.min(Math.max(-(PANEL_WIDTH - 120), drag.baseX + (event.clientX - drag.startX)), window.innerWidth - 120);
    const ny = Math.min(Math.max(0, drag.baseY + (event.clientY - drag.startY)), window.innerHeight - 40);
    drag.lastX = nx;
    drag.lastY = ny;
    if (shellRef.current !== null) shellRef.current.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
  };
  const onDragEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag === null || drag.id !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    useDevPanelStore.getState().setPos({ x: drag.lastX, y: drag.lastY });
  };

  return createPortal(
    <div ref={shellRef} className="pointer-events-none fixed left-0 top-0 z-[80] w-72" style={{ transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` }}>
      <div className="pl-enter-pop pl-console pointer-events-auto w-72 rounded-soft border border-line shadow-pop" data-open={open} data-dev-panel="true">
        <div
          className="flex cursor-grab items-center gap-2 border-b border-line px-2.5 py-1.5 select-none active:cursor-grabbing"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
          title="Drag to move panel"
        >
          <span className="pl-lamp" data-on="true" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-title font-semibold text-ink">{spec.title}</div>
            {spec.subtitle !== undefined && collapsed ? null : spec.subtitle !== undefined ? (
              <div className="truncate text-micro text-dim">{spec.subtitle}</div>
            ) : null}
          </div>
          <button
            type="button"
            aria-label={collapsed ? 'Expand developer panel' : 'Collapse developer panel'}
            className="pl-btn px-2"
            onClick={() => useDevPanelStore.getState().toggleCollapsed()}
          >
            {collapsed ? '+' : '−'}
          </button>
          <button
            type="button"
            aria-label="Hide developer panel"
            className="pl-btn px-2"
            onClick={() => useDevPanelStore.getState().setOpen(false)}
          >
            ×
          </button>
        </div>

        <div ref={bodyWrapRef} className="overflow-hidden" inert={collapsed}>
          <div ref={bodyInnerRef} style={{ scrollbarWidth: 'thin' }} className="max-h-[calc(100vh-220px)] overflow-y-auto px-2.5 pb-2">
            {[...groups.entries()].map(([name, fields], index) => (
              <section key={name} className={index === 0 ? 'pt-1' : 'mt-1 border-t border-line pt-1'}>
                <div className="text-caption font-medium text-dim">{name}</div>
                {fields.map((field) => <FieldControl key={field.key} field={field} />)}
              </section>
            ))}

            <div className="mt-2 flex items-center gap-1.5 border-t border-line pt-2">
              {(spec.actions?.length ?? 0) > 0 && (
                <div className="pl-key-bank flex-1">
                  {spec.actions!.map((action) => (
                    <button key={action.id} type="button" className="pl-key flex-1 px-2 text-caption" onClick={() => runDevAction(action.id)}>
                      {action.label}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="pl-btn px-2 text-caption" onClick={resetValues} title="Restore all defaults">
                Reset
              </button>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-micro text-dim">
              <span>Double-click resets</span>
              <kbd>Ctrl+Shift+D toggle</kbd>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
