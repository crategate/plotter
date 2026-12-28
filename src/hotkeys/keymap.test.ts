import { describe, expect, it } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { isTwoAnchor, type AnchorPair } from '../types/drawing';
import type { UTCTimestamp } from 'lightweight-charts';
import { createWorkspaceState, type WorkspaceState } from '../store/workspaceStore';
import { applyHotkey, chordOf, DEFAULT_KEYMAP, hotkeyLabels, type HotkeyAction, type KeyLike, labelChord, resolveHotkey } from './keymap';
import { nextThemeId } from '../theme/palettes';

interface Mods {
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  altGraph?: boolean;
}

const key = (name: string, mods: Mods = {}): KeyLike => {
  const { code, altGraph, ...flags } = mods;
  return {
    key: name,
    code,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...flags,
    getModifierState: () => altGraph === true,
  };
};

/** The event a user produces when pressing a chord written as `Ctrl+Shift+T`. */
const press = (chord: string): KeyLike => {
  const parts = chord.split('+');
  return key(parts.pop() ?? '', {
    ctrlKey: parts.includes('Ctrl'),
    metaKey: parts.includes('Cmd'),
    altKey: parts.includes('Alt'),
    shiftKey: parts.includes('Shift'),
  });
};

/**
 * Browser Ctrl/Cmd shortcuts, OS navigation chords, and common extension shortcuts
 * that must never be shadowed by the app.
 */
const TAKEN = [
  'Ctrl+T', 'Ctrl+Shift+T', 'Ctrl+W', 'Ctrl+Shift+W', 'Ctrl+N', 'Ctrl+Shift+N', 'Ctrl+Tab',
  'Ctrl+R', 'Ctrl+Shift+R', 'Ctrl+F', 'Ctrl+Shift+F', 'Ctrl+P', 'Ctrl+Shift+P', 'Ctrl+S', 'Ctrl+O', 'Ctrl+U', 'Ctrl+D',
  'Ctrl+H', 'Ctrl+J', 'Ctrl+L', 'Ctrl+K', 'Ctrl+E', 'Ctrl+B', 'Ctrl+A', 'Ctrl+G', 'Ctrl+Shift+Q',
  'Ctrl+Shift+C', 'Ctrl+Shift+V', 'Ctrl+Shift+I', 'Ctrl+Shift+J', 'Ctrl+Shift+Delete', 'Ctrl+Shift+O', 'Ctrl+Shift+A',
  'Ctrl+0', 'Ctrl+1', 'Ctrl+2', 'Ctrl+3', 'Ctrl+4', 'Ctrl+5', 'Ctrl+6', 'Ctrl+7', 'Ctrl+8', 'Ctrl+9',
  'Cmd+T', 'Cmd+Shift+T', 'Cmd+W', 'Cmd+Shift+W', 'Cmd+N', 'Cmd+Shift+N', 'Cmd+R', 'Cmd+F', 'Cmd+Y', 'Cmd+P',
  'Cmd+S', 'Cmd+O', 'Cmd+D', 'Cmd+H', 'Cmd+J', 'Cmd+L', 'Cmd+K', 'Cmd+A', 'Cmd+B',
  'Alt+Left', 'Alt+Right', 'Alt+Home', 'Alt+End', 'Alt+PageUp', 'Alt+PageDown', 'Alt+Enter', 'Alt+Space', 'Alt+Tab', 'Alt+F4',
  'Ctrl+Shift+L', 'Cmd+Shift+L', 'Alt+Shift+D',
];

const WINDOWS = 'Ctrl';
const MAC = 'Cmd';

describe('hotkey chords', () => {
  it('puts every chart-marking tool on Alt+<key>', () => {
    expect(chordOf(key('t', { altKey: true }))).toBe('Alt+T');
    expect(resolveHotkey(key('h', { altKey: true }))).toBe('tool_horizontal_line');
    expect(resolveHotkey(key('v', { altKey: true }))).toBe('tool_vertical_line');
    expect(resolveHotkey(key('t', { altKey: true }))).toBe('tool_trendline');
    expect(resolveHotkey(key('f', { altKey: true }))).toBe('tool_fib_retracement');
    expect(resolveHotkey(key('f', { altKey: true, shiftKey: true }))).toBe('tool_fib_timezone');
    expect(resolveHotkey(key('m', { altKey: true }))).toBe('tool_measure');
    expect(resolveHotkey(key('x', { altKey: true }))).toBe('tool_harmonic_xabcd');
    // Bare keys do not accidentally arm chart-marking tools.
    expect(resolveHotkey(key('t'))).toBeNull();
    expect(resolveHotkey(key('h'))).toBeNull();
    // Bare V remains the select tool; only Alt+V arms a vertical line.
    expect(resolveHotkey(key('v'))).toBe('tool_select');
    expect(resolveHotkey(key('f'))).toBeNull();
    expect(resolveHotkey(key('m'))).toBeNull();
    expect(resolveHotkey(key('x'))).toBeNull();
  });

  it('resolves non-marking controls and edit shortcuts', () => {
    expect(resolveHotkey(key('v'))).toBe('tool_select');
    expect(resolveHotkey(key('g'))).toBe('toggle_magnet');
    expect(resolveHotkey(key('g', { altKey: true }))).toBe('toggle_magnet');
    expect(resolveHotkey(key('w'))).toBe('toggle_watchlist');
    expect(resolveHotkey(key('t', { shiftKey: true }))).toBe('theme_next');
    expect(resolveHotkey(key('d', { shiftKey: true }))).toBe('duplicate_selected');
    expect(resolveHotkey(key('Escape'))).toBe('cancel');
    expect(resolveHotkey(key('Backspace'))).toBe('delete_selected');
    expect(resolveHotkey(key('Delete'))).toBe('delete_selected');
  });

  it('uses Ctrl for the edit commands on Windows and Linux', () => {
    expect(resolveHotkey(press('Ctrl+Z'), DEFAULT_KEYMAP, WINDOWS)).toBe('undo');
    expect(resolveHotkey(press('Ctrl+Shift+Z'), DEFAULT_KEYMAP, WINDOWS)).toBe('redo');
    expect(resolveHotkey(press('Ctrl+Y'), DEFAULT_KEYMAP, WINDOWS)).toBe('redo');
    expect(resolveHotkey(press('Ctrl+X'), DEFAULT_KEYMAP, WINDOWS)).toBe('cut_selected');
    expect(resolveHotkey(press('Ctrl+C'), DEFAULT_KEYMAP, WINDOWS)).toBe('copy_selected');
    expect(resolveHotkey(press('Ctrl+V'), DEFAULT_KEYMAP, WINDOWS)).toBe('paste');
    expect(resolveHotkey(press('Cmd+Z'), DEFAULT_KEYMAP, WINDOWS)).toBeNull();
  });

  it('uses Cmd for the edit commands on macOS', () => {
    expect(resolveHotkey(press('Cmd+Z'), DEFAULT_KEYMAP, MAC)).toBe('undo');
    expect(resolveHotkey(press('Cmd+Shift+Z'), DEFAULT_KEYMAP, MAC)).toBe('redo');
    expect(resolveHotkey(press('Cmd+Y'), DEFAULT_KEYMAP, MAC)).toBeNull();
    expect(resolveHotkey(press('Ctrl+Y'), DEFAULT_KEYMAP, MAC)).toBe('redo');
    expect(resolveHotkey(press('Cmd+C'), DEFAULT_KEYMAP, MAC)).toBe('copy_selected');
    expect(resolveHotkey(press('Ctrl+C'), DEFAULT_KEYMAP, MAC)).toBeNull();
  });

  it('matches Alt chords by physical key, since Option turns letters into symbols on macOS', () => {
    expect(chordOf(key('†', { altKey: true, code: 'KeyT' }))).toBe('Alt+T');
    expect(resolveHotkey(key('†', { altKey: true, code: 'KeyT' }))).toBe('tool_trendline');
    expect(resolveHotkey(key('˙', { altKey: true, code: 'KeyH' }))).toBe('tool_horizontal_line');
    expect(resolveHotkey(key('√', { altKey: true, code: 'KeyV' }))).toBe('tool_vertical_line');
    expect(resolveHotkey(key('ƒ', { altKey: true, code: 'KeyF' }))).toBe('tool_fib_retracement');
    expect(resolveHotkey(key('≈', { altKey: true, code: 'KeyX' }))).toBe('tool_harmonic_xabcd');
    expect(resolveHotkey(key('µ', { altKey: true, code: 'KeyM' }))).toBe('tool_measure');
  });

  it('matches edit chords by physical key on non-Latin layouts', () => {
    expect(resolveHotkey(key('я', { ctrlKey: true, code: 'KeyZ' }), DEFAULT_KEYMAP, WINDOWS)).toBe('undo');
    expect(resolveHotkey(key('с', { ctrlKey: true, code: 'KeyC' }), DEFAULT_KEYMAP, WINDOWS)).toBe('copy_selected');
  });

  it('leaves AltGr alone, because it arrives as Ctrl+Alt', () => {
    expect(chordOf(key('q', { ctrlKey: true, altKey: true, altGraph: true }))).toBe('');
    expect(resolveHotkey(key('q', { ctrlKey: true, altKey: true, altGraph: true }))).toBeNull();
  });

  it('never binds browser Ctrl/Cmd, OS navigation, or common extension shortcuts', () => {
    const bound = new Set<string>();
    for (const chords of Object.values(DEFAULT_KEYMAP)) {
      for (const chord of chords) {
        bound.add(labelChord(chord, WINDOWS));
        bound.add(labelChord(chord, MAC));
      }
    }
    expect(TAKEN.filter((chord) => bound.has(chord))).toEqual([]);

    for (const chord of TAKEN) {
      expect(resolveHotkey(press(chord), DEFAULT_KEYMAP, WINDOWS)).toBeNull();
      expect(resolveHotkey(press(chord), DEFAULT_KEYMAP, MAC)).toBeNull();
    }
  });

  it('ignores keys typed into form fields and editable elements', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT', 'input']) {
      expect(resolveHotkey({ ...key('Delete'), target: { tagName } })).toBeNull();
      expect(resolveHotkey({ ...press('Ctrl+Z'), target: { tagName } })).toBeNull();
      expect(resolveHotkey({ ...key('t', { altKey: true }), target: { tagName } })).toBeNull();
    }
    expect(resolveHotkey({ ...key('t', { altKey: true }), target: { tagName: 'DIV', isContentEditable: true } })).toBeNull();
  });

  it('still fires when the target is a plain element or there is no target', () => {
    expect(resolveHotkey({ ...key('t', { altKey: true }), target: { tagName: 'DIV' } })).toBe('tool_trendline');
    expect(resolveHotkey(key('m', { altKey: true }))).toBe('tool_measure');
  });

  it('formats platform labels for tooltips', () => {
    expect(hotkeyLabels('tool_trendline')).toEqual(['Alt+T']);
    expect(hotkeyLabels('tool_horizontal_line')).toEqual(['Alt+H']);
    expect(hotkeyLabels('tool_vertical_line')).toEqual(['Alt+V']);
    expect(hotkeyLabels('tool_fib_retracement')).toEqual(['Alt+F']);
    expect(hotkeyLabels('tool_fib_timezone')).toEqual(['Alt+Shift+F']);
    expect(hotkeyLabels('tool_measure')).toEqual(['Alt+M']);
    expect(hotkeyLabels('tool_harmonic_xabcd')).toEqual(['Alt+X']);
    expect(hotkeyLabels('toggle_watchlist')).toEqual(['W']);
    expect(labelChord('Mod+Z', 'Ctrl')).toBe('Ctrl+Z');
    expect(labelChord('Mod+Shift+Z', 'Cmd')).toBe('Cmd+Shift+Z');
  });
});

describe('hotkey actions', () => {
  const pair: AnchorPair = [
    { time: 1700000000 as UTCTimestamp, price: 100 },
    { time: 1700003600 as UTCTimestamp, price: 110 },
  ];
  const newStore = () => createStore<WorkspaceState>()(createWorkspaceState);

  it('arms drawing tools (including axis lines and harmonic) and cancels back to select', () => {
    const store = newStore();
    let cancelled = 0;

    expect(applyHotkey('tool_horizontal_line', store.getState(), null)).toBe(true);
    expect(store.getState().activeTool).toBe('horizontal_line');
    expect(applyHotkey('tool_vertical_line', store.getState(), null)).toBe(true);
    expect(store.getState().activeTool).toBe('vertical_line');
    expect(applyHotkey('tool_harmonic_xabcd', store.getState(), null)).toBe(true);
    expect(store.getState().activeTool).toBe('harmonic_xabcd');
    expect(applyHotkey('cancel', store.getState(), () => (cancelled += 1))).toBe(true);
    expect(cancelled).toBe(1);
    expect(store.getState().activeTool).toBe('select');
  });

  it('toggles the watchlist panel', () => {
    const store = newStore();
    expect(store.getState().watchlistOpen).toBe(true);
    expect(applyHotkey('toggle_watchlist', store.getState(), null)).toBe(true);
    expect(store.getState().watchlistOpen).toBe(false);
  });

  it('resolves and applies the numbered pane chords Alt+1 through Alt+4', () => {
    const store = newStore();
    const enabled = (kind: string): boolean =>
      store.getState().indicators.find((indicator) => indicator.kind === kind)?.enabled ?? false;

    for (const digit of ['1', '2', '3', '4']) {
      expect(resolveHotkey(key(digit, { altKey: true, code: `Digit${digit}` }))).toBe(`toggle_pane_${digit}`);
    }
    // Pane 1 is the candle pane: consumed but a no-op.
    expect(applyHotkey('toggle_pane_1', store.getState(), null)).toBe(true);

    expect(enabled('rsi')).toBe(false);
    expect(applyHotkey('toggle_pane_2', store.getState(), null)).toBe(true);
    expect(enabled('rsi')).toBe(true);
    expect(applyHotkey('toggle_pane_2', store.getState(), null)).toBe(true);
    expect(enabled('rsi')).toBe(false);

    expect(applyHotkey('toggle_pane_3', store.getState(), null)).toBe(true);
    expect(enabled('dmi')).toBe(true);
    expect(applyHotkey('toggle_pane_4', store.getState(), null)).toBe(true);
    expect(enabled('macd')).toBe(true);
  });

  it('maps bare number keys 1-6 to the toolbar timeframe slots in order', () => {
    const store = newStore();
    const expected = ['1m', '5m', '15m', '1h', '4h', '1D'];
    expect(resolveHotkey(key('7', { code: 'Digit7' }))).toBeNull();
    expected.forEach((timeframe, slot) => {
      const action = `timeframe_${slot + 1}` as HotkeyAction;
      expect(resolveHotkey(key(String(slot + 1), { code: `Digit${slot + 1}` }))).toBe(action);
      // A modifier makes it a different chord: the pane toggles keep Alt+<digit>.
      expect(resolveHotkey(key(String(slot + 1), { altKey: true, code: `Digit${slot + 1}` }))).not.toBe(action);
      expect(applyHotkey(action, store.getState(), null)).toBe(true);
      expect(store.getState().timeframe).toBe(timeframe);
    });
  });

  it('cycles the theme, and any manual pick turns daily rotation off', () => {
    const store = newStore();
    const first = store.getState().themeId;

    expect(applyHotkey('theme_next', store.getState(), null)).toBe(true);
    expect(store.getState().themeId).toBe(nextThemeId(first));

    store.getState().toggleThemeRotation();
    expect(store.getState().themeRotation).toBe(true);
    // A manual pick (menu or Shift+T) snaps rotation off.
    store.getState().cycleTheme();
    expect(store.getState().themeRotation).toBe(false);

    store.getState().toggleThemeRotation();
    store.getState().setTheme('nord');
    expect(store.getState().themeRotation).toBe(false);
    expect(store.getState().themeId).toBe('nord');
  });

  it('merges per-drawing style overrides and clears them back to the theme', () => {
    const store = newStore();
    const id = store.getState().addTwoAnchorDrawing('trendline', pair);

    store.getState().updateDrawingStyle(id, { line: '#ff5555', lineWidth: 3 });
    const drawing = store.getState().drawings.find((candidate) => candidate.id === id);
    expect(drawing?.style).toEqual({ line: '#ff5555', lineWidth: 3 });

    // A second patch merges instead of replacing.
    store.getState().updateDrawingStyle(id, { fillOpacity: 0.3 });
    expect(store.getState().drawings[0]?.style).toEqual({ line: '#ff5555', lineWidth: 3, fillOpacity: 0.3 });

    // Undo steps back through style changes.
    store.getState().undo();
    expect(store.getState().drawings[0]?.style).toEqual({ line: '#ff5555', lineWidth: 3 });

    // null clears every override so the drawing follows the theme again.
    store.getState().updateDrawingStyle(id, null);
    expect(store.getState().drawings[0]?.style).toBeUndefined();

    // Clearing again with nothing to clear is not an undo step.
    const historyLength = store.getState().past.length;
    store.getState().updateDrawingStyle(id, null);
    expect(store.getState().past).toHaveLength(historyLength);
  });

  it('reports an edit command with nothing to do, so the key stays with the browser', () => {
    const store = newStore();

    expect(applyHotkey('delete_selected', store.getState(), null)).toBe(false);
    expect(applyHotkey('copy_selected', store.getState(), null)).toBe(false);
    expect(applyHotkey('cut_selected', store.getState(), null)).toBe(false);
    expect(applyHotkey('paste', store.getState(), null)).toBe(false);
    expect(applyHotkey('duplicate_selected', store.getState(), null)).toBe(false);
  });

  it('copies and pastes the selected drawing, each paste one step further right', () => {
    const store = newStore();
    const id = store.getState().addTwoAnchorDrawing('trendline', pair);
    store.getState().selectDrawing(id);

    expect(applyHotkey('copy_selected', store.getState(), null)).toBe(true);
    expect(applyHotkey('paste', store.getState(), null)).toBe(true);
    const first = store.getState().selectedDrawingId;
    expect(applyHotkey('paste', store.getState(), null)).toBe(true);
    const { drawings, selectedDrawingId: second } = store.getState();

    expect(drawings).toHaveLength(3);
    expect(new Set(drawings.map((drawing) => drawing.id)).size).toBe(3);
    // 10 bars of 1h, then 20.
    expect(drawings[1] !== undefined && isTwoAnchor(drawings[1]) ? Number(drawings[1].anchors[0].time) : null).toBe(
      1700000000 + 36000,
    );
    expect(drawings[2] !== undefined && isTwoAnchor(drawings[2]) ? Number(drawings[2].anchors[0].time) : null).toBe(
      1700000000 + 72000,
    );
    expect(second).toBe(drawings[2]?.id);
    expect(first).toBe(drawings[1]?.id);
  });

  it('duplicates the selected drawing without overwriting the clipboard', () => {
    const store = newStore();
    const first = store.getState().addTwoAnchorDrawing('trendline', pair);
    const second = store.getState().addTwoAnchorDrawing('measure', pair);
    store.getState().selectDrawing(first);
    store.getState().copySelected();

    store.getState().selectDrawing(second);
    expect(applyHotkey('duplicate_selected', store.getState(), null)).toBe(true);
    expect(store.getState().drawings).toHaveLength(3);
    expect(store.getState().drawings[2]?.kind).toBe('measure');
    expect(store.getState().clipboard?.drawing.id).toBe(first);
  });

  it('undoes a paste and redoes it', () => {
    const store = newStore();
    const id = store.getState().addTwoAnchorDrawing('trendline', pair);
    store.getState().selectDrawing(id);
    store.getState().copySelected();
    applyHotkey('paste', store.getState(), null);
    expect(store.getState().drawings).toHaveLength(2);

    applyHotkey('undo', store.getState(), null);
    expect(store.getState().drawings).toHaveLength(1);
    applyHotkey('redo', store.getState(), null);
    expect(store.getState().drawings).toHaveLength(2);
  });
});
