import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { paletteFor } from '../theme/palettes';
import { registerDevAction } from '../devtools/devPanelStore';
import { lockedBleedParams } from '../devtools/bleedButtonTuning';
import { useWorkspaceStore } from '../store/workspaceStore';
import { TIMEFRAME_SLOTS, type Timeframe } from '../types/market';
import {
  bleedKeyframes,
  BLEED_BURST_WINDOW_MS,
  BLEED_LAST_PLAYBACK_RATE,
  BLEED_SUPERSEDED_PLAYBACK_RATE,
} from './timeframeBleedPlan';

function findTimeframeButton(timeframe: Timeframe): HTMLButtonElement | null {
  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-tf]')) {
    if (btn.dataset.tf === timeframe) return btn;
  }
  return null;
}

interface BleedEntry {
  roots: HTMLElement[];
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
    const palette = paletteFor(useWorkspaceStore.getState().themeId);
    const tune = lockedBleedParams(palette);
    const curve = { popShare: tune.popShare, popScale: tune.popScale, endScale: tune.endScale, startOpacity: tune.startOpacity };
    const glowAlphaPct = Math.round(tune.glowStrength * 100);
    const textShadowCss = `0 0 ${tune.glowBlurPx}px color-mix(in srgb, ${tune.glowColor} ${glowAlphaPct}%, transparent), 0 ${tune.shadowOffsetY}px ${tune.shadowBlurPx}px color-mix(in srgb, ${palette.bg} 60%, transparent)`;

    // Main falling label plus `trailCount` delayed ghost echoes. Base opacity is 0
    // and fill is 'forwards' (NOT 'both') so copies with a positive start delay
    // stay invisible at the origin until their own run begins, then end at 0.
    const roots: HTMLElement[] = [];
    for (let i = 0; i <= tune.trailCount; i++) {
      const isMain = i === 0;
      const el = document.createElement('div');
      el.textContent = tf;
      el.dataset.bleedTrail = String(i);
      Object.assign(el.style, {
        position: 'absolute',
        left: `${centerX.toFixed(2)}px`,
        top: `${centerY.toFixed(2)}px`,
        fontFamily: computed?.fontFamily ?? 'inherit',
        fontWeight: '800',
        fontSize: `${(fontSizePx * (isMain ? 1 : Math.max(0.85, 1 - i * 0.02))).toFixed(2)}px`,
        lineHeight: '1',
        letterSpacing: `${tune.letterSpacingEm}em`,
        whiteSpace: 'nowrap',
        color: tune.textColor,
        textShadow: textShadowCss,
        opacity: '0',
        transformOrigin: 'center center',
        pointerEvents: 'none',
        userSelect: 'none',
        willChange: 'transform, opacity',
      } satisfies Partial<CSSStyleDeclaration>);
      layer.appendChild(el);
      roots.push(el);
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reducedMotion ? 0 : tune.durationMs;
    const frames = bleedKeyframes(window.innerHeight, curve, tune.travelRatio);
    const anims: Animation[] = [];
    roots.forEach((el, i) => {
      const scale = i === 0 ? 1 : tune.trailOpacity ** i;
      const scaledFrames = i === 0 ? frames : frames.map((f) => ({ ...f, opacity: Number(((f.opacity as number) * scale).toFixed(4)) }));
      const anim = el.animate(scaledFrames, {
        duration,
        delay: reducedMotion ? 0 : i * tune.trailDelayMs,
        easing: 'linear',
        fill: 'forwards',
      });
      anims.push(anim);
    });
    const entry: BleedEntry = { roots, anims, lingerRate: null, burstTimer: null };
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
      for (const r of entry.roots) r.remove();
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
    const unregisterReplay = registerDevAction('bleed.replay', () => spawnRef.current(useWorkspaceStore.getState().timeframe));
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      unregisterReplay();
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
        for (const r of entry.roots) r.remove();
      }
      set.clear();
    };
  }, []);

  return createPortal(
    <div ref={layerRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60] overflow-hidden" />,
    document.body,
  );
}
