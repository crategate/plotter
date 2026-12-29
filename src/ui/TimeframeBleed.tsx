import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { paletteFor } from '../theme/palettes';
import { useWorkspaceStore } from '../store/workspaceStore';
import { TIMEFRAME_SLOTS, type Timeframe } from '../types/market';
import {
  bleedOpacityKeyframes,
  bleedTransformKeyframes,
  BLEED_BURST_WINDOW_MS,
  BLEED_DURATION_MS,
  BLEED_LAST_PLAYBACK_RATE,
  BLEED_SUPERSEDED_PLAYBACK_RATE,
  BLEED_TRANSFORM_EASING,
} from './timeframeBleedPlan';

function findTimeframeButton(timeframe: Timeframe): HTMLButtonElement | null {
  for (const btn of document.querySelectorAll<HTMLButtonElement>('header button')) {
    if (btn.textContent?.trim() === timeframe) return btn;
  }
  return null;
}

interface BleedEntry {
  root: HTMLElement;
  anims: Animation[];
  lingerRate: number | null;
  burstTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * Decorative "bleed down" label on timeframe presses (button click — including
 * clicking the ALREADY-selected timeframe — and 1-6 hotkeys). Imperative WAAPI
 * overlays in a fixed non-interactive layer: zero per-frame React re-renders and
 * overlapping presses all play independently. The last press in a quick burst
 * lingers longer (slower playback rate once the burst settles) while superseded
 * ones clear a touch faster.
 */
export function TimeframeBleed() {
  const timeframe = useWorkspaceStore((state) => state.timeframe);
  const previousStoreTf = useRef(timeframe);
  const layerRef = useRef<HTMLDivElement>(null);
  const active = useRef(new Set<BleedEntry>());
  const seqRef = useRef(0);
  const latestSeqRef = useRef(0);
  const lastInputSpawn = useRef<{ tf: Timeframe; at: number }>({ tf: timeframe, at: -10_000 });
  const spawnRef = useRef<(tf: Timeframe) => void>(() => {});

  spawnRef.current = (tf: Timeframe) => {
    const layer = layerRef.current;
    if (layer === null) return;

    // Measure First: button rect + font metrics right before creating overlay.
    const button = findTimeframeButton(tf);
    const rect = button?.getBoundingClientRect();
    const computed = button ? getComputedStyle(button) : null;
    const centerX = rect !== undefined ? rect.left + rect.width / 2 : window.innerWidth * 0.2;
    const centerY = rect !== undefined ? rect.top + rect.height / 2 : 32;
    const fontSizePx = computed !== null ? parseFloat(computed.fontSize) || 14 : 14;
    const accent = paletteFor(useWorkspaceStore.getState().themeId).accent;

    const root = document.createElement('div');
    Object.assign(root.style, {
      position: 'absolute',
      left: `${centerX.toFixed(2)}px`,
      top: `${centerY.toFixed(2)}px`,
      color: accent,
      pointerEvents: 'none',
      userSelect: 'none',
      lineHeight: '1',
      willChange: 'opacity',
    } satisfies Partial<CSSStyleDeclaration>);

    const label = document.createElement('div');
    label.textContent = tf;
    Object.assign(label.style, {
      fontFamily: computed?.fontFamily ?? 'inherit',
      fontWeight: '800',
      fontSize: `${fontSizePx}px`,
      lineHeight: '1',
      letterSpacing: '0.02em',
      whiteSpace: 'nowrap',
      textShadow: `0 0 16px color-mix(in srgb, ${accent} 42%, transparent), 0 2px 10px color-mix(in srgb, ${accent} 24%, transparent)`,
      transformOrigin: 'center center',
      willChange: 'transform',
    } satisfies Partial<CSSStyleDeclaration>);
    root.appendChild(label);
    layer.appendChild(root);

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reducedMotion ? 0 : BLEED_DURATION_MS;
    const opacityAnim = root.animate(bleedOpacityKeyframes(), { duration, easing: 'linear', fill: 'forwards' });
    const transformAnim = label.animate(bleedTransformKeyframes(window.innerHeight), {
      duration,
      easing: BLEED_TRANSFORM_EASING,
      fill: 'forwards',
    });
    const anims = [opacityAnim, transformAnim];
    const entry: BleedEntry = { root, anims, lingerRate: null, burstTimer: null };
    active.current.add(entry);

    const applyRate = (rate: number) => {
      if (duration === 0 || entry.lingerRate !== null) return;
      entry.lingerRate = rate;
      for (const a of anims) a.updatePlaybackRate(rate);
    };
    const mySeq = ++seqRef.current;
    latestSeqRef.current = mySeq;
    if (duration > 0) {
      entry.burstTimer = setTimeout(() => {
        entry.burstTimer = null;
        // No newer press arrived during the quiet window -> this is the pick to linger.
        applyRate(latestSeqRef.current === mySeq ? BLEED_LAST_PLAYBACK_RATE : BLEED_SUPERSEDED_PLAYBACK_RATE);
      }, BLEED_BURST_WINDOW_MS);
    }

    void Promise.allSettled(anims.map((a) => a.finished)).then(() => {
      if (entry.burstTimer !== null) clearTimeout(entry.burstTimer);
      root.remove();
      active.current.delete(entry);
    });
  };

  // Click any timeframe button — including the currently selected one (the
  // store value doesn't change on a re-click, so listen to clicks directly).
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const btn = target.closest('button');
      if (btn === null || btn.disabled) return;
      const text = btn.textContent?.trim() as Timeframe | undefined;
      if (text !== undefined && (TIMEFRAME_SLOTS as readonly string[]).includes(text)) {
        lastInputSpawn.current = { tf: text, at: performance.now() };
        spawnRef.current(text);
      }
    };
    // Digits 1-6 mirror the toolbar hotkey slots, also firing on re-selecting the
    // current timeframe (where the store value does not change).
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const digit = Number(event.key);
      if (!Number.isInteger(digit) || digit < 1 || digit > TIMEFRAME_SLOTS.length) return;
      const tf = TIMEFRAME_SLOTS[digit - 1];
      lastInputSpawn.current = { tf, at: performance.now() };
      spawnRef.current(tf);
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  // Store changes cover programmatic switches; skip the echo of a click/key
  // spawn we already handled in the last 120ms so a press never double-spawns.
  useLayoutEffect(() => {
    if (previousStoreTf.current === timeframe) return;
    previousStoreTf.current = timeframe;
    if (lastInputSpawn.current.tf === timeframe && performance.now() - lastInputSpawn.current.at < 120) return;
    spawnRef.current(timeframe);
  }, [timeframe]);

  // Unmount-only cleanup: never tear down sibling bleeds when a new press lands.
  useLayoutEffect(() => {
    const set = active.current;
    return () => {
      for (const entry of set) {
        if (entry.burstTimer !== null) clearTimeout(entry.burstTimer);
        for (const a of entry.anims) a.cancel();
        entry.root.remove();
      }
      set.clear();
    };
  }, []);

  return createPortal(
    <div ref={layerRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60] overflow-hidden" />,
    document.body,
  );
}
