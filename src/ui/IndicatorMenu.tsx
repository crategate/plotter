import { useEffect, useRef, useState } from 'react';
import { useWorkspaceStore } from '../store/workspaceStore';
import { usePopEntrance } from './usePopEntrance';
import { INDICATOR_LABELS, type IndicatorConfig } from '../types/indicator';

function NumberField({ label, value, onChange, step = 1 }: { label: string; value: number; onChange(value: number): void; step?: number }) {
  return (
    <label className="flex items-center gap-1 text-caption text-dim">
      {label}
      <input
        aria-label={label}
        type="number"
        min={step === 1 ? 1 : 0.1}
        step={step}
        value={value}
        onChange={(event) => {
          const next = event.target.valueAsNumber;
          const normalized = step === 1 ? Math.round(next) : next;
          if (Number.isFinite(normalized) && normalized >= (step === 1 ? 1 : 0.1)) onChange(normalized);
        }}
        className="w-14 rounded-tight border border-line bg-canvas px-1 py-0.5 text-ink"
      />
    </label>
  );
}

export function Parameters({ indicator, update }: { indicator: IndicatorConfig; update(indicator: IndicatorConfig): void }) {
  switch (indicator.kind) {
    case 'sma':
    case 'ema':
    case 'rsi':
      return <NumberField label="Period" value={indicator.period} onChange={(period) => update({ ...indicator, period: Math.round(period) })} />;
    case 'bollinger':
      return (
        <>
          <NumberField label="Period" value={indicator.period} onChange={(period) => update({ ...indicator, period: Math.round(period) })} />
          <NumberField label="Std dev" value={indicator.deviations} step={0.1} onChange={(deviations) => update({ ...indicator, deviations })} />
        </>
      );
    case 'macd':
      return (
        <>
          <NumberField label="Fast" value={indicator.fastPeriod} onChange={(fastPeriod) => update({ ...indicator, fastPeriod: Math.round(fastPeriod) })} />
          <NumberField label="Slow" value={indicator.slowPeriod} onChange={(slowPeriod) => update({ ...indicator, slowPeriod: Math.round(slowPeriod) })} />
          <NumberField label="Signal" value={indicator.signalPeriod} onChange={(signalPeriod) => update({ ...indicator, signalPeriod: Math.round(signalPeriod) })} />
        </>
      );
    case 'dmi':
      return <NumberField label="Period" value={indicator.period} onChange={(period) => update({ ...indicator, period: Math.round(period) })} />;
    case 'relative_strength':
      return (
        <label className="flex items-center gap-1 text-caption text-dim">
          Benchmark
          <input
            aria-label="Benchmark"
            value={indicator.benchmark}
            onChange={(event) => update({ ...indicator, benchmark: event.target.value.toUpperCase().replace(/[^A-Z0-9._-]/g, '') })}
            className="w-20 rounded-tight border border-line bg-canvas px-1 py-0.5 text-ink"
          />
        </label>
      );
  }
}

export function IndicatorMenu() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  usePopEntrance(panelRef, open);
  const indicators = useWorkspaceStore((state) => state.indicators);
  const toggleIndicator = useWorkspaceStore((state) => state.toggleIndicator);
  const updateIndicator = useWorkspaceStore((state) => state.updateIndicator);
  const addIndicator = useWorkspaceStore((state) => state.addIndicator);
  const removeIndicator = useWorkspaceStore((state) => state.removeIndicator);
  const enabledCount = indicators.filter((indicator) => indicator.enabled).length;

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`rounded-tight border px-2 py-1 ${open ? 'border-accent-line bg-accent-soft text-accent' : 'border-line text-dim hover:text-ink'}`}
      >
        Indicators <span className="text-micro text-dim">{enabledCount}</span>
      </button>
      {open && (
        <div ref={panelRef} className="pl-pop absolute left-0 top-full z-50 mt-2 max-h-[70vh] w-[390px] overflow-y-auto rounded-soft border border-line bg-panel p-2 shadow-pop">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-body font-medium text-ink">Indicators</span>
            <span className="flex gap-1">
              <button type="button" onClick={() => addIndicator('sma')} className="rounded-tight border border-line px-1.5 py-0.5 text-caption text-dim hover:text-ink">+ SMA</button>
              <button type="button" onClick={() => addIndicator('ema')} className="rounded-tight border border-line px-1.5 py-0.5 text-caption text-dim hover:text-ink">+ EMA</button>
            </span>
          </div>
          {indicators.filter((indicator) => indicator.kind !== 'relative_strength').map((indicator) => (
            <div key={indicator.id} className="mb-1 rounded-tight border border-line p-2 last:mb-0">
              <div className="flex items-center gap-2">
                <input
                  aria-label={`Enable ${INDICATOR_LABELS[indicator.kind]}`}
                  type="checkbox"
                  checked={indicator.enabled}
                  onChange={() => toggleIndicator(indicator.id)}
                  className="accent-accent"
                />
                <span className="text-body text-ink">{INDICATOR_LABELS[indicator.kind]}</span>
                <button type="button" aria-label={`Remove ${INDICATOR_LABELS[indicator.kind]}`} onClick={() => removeIndicator(indicator.id)} className="ml-auto text-dim hover:text-bear">×</button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2 pl-5">
                <Parameters indicator={indicator} update={updateIndicator} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
