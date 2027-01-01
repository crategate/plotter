import { describe, expect, it } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { isTwoAnchor, type AnchorPair } from '../types/drawing';
import type { UTCTimestamp } from 'lightweight-charts';
import { createWorkspaceState, type WorkspaceState } from '../store/workspaceStore';
import { applyHotkey, chordOf, DEFAULT_KEYMAP, hotkeyLabels, ignoresOsRepeat, type HotkeyAction, type KeyLike, labelChord, resolveHotkey } from './keymap';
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
 * that must never be shadowed by the app. Exception: `Ctrl+L`/`Cmd+L` is bound to
 * toggle_watchlist on purpose — preventDefault keeps it from reaching the address bar.
 */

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
    expect(resolveHotkey(key('x', { altKey: true }))).toBeNull();
    // Bare W and M arm the two harmonic shapes; T arms the trendline.
    expect(resolveHotkey(key('w'))).toBe('tool_harmonic_w');
    expect(resolveHotkey(key('m'))).toBe('tool_harmonic_m');
    // Bare T arms the trendline too; bare H/L are harmonic motion keys.
    expect(resolveHotkey(key('t'))).toBe('tool_trendline');
    expect(resolveHotkey(key('h'))).toBe('harmonic_left');
    expect(resolveHotkey(key('l'))).toBe('harmonic_right');
    // Bare V remains the select tool; only Alt+V arms a vertical line.
    expect(resolveHotkey(key('v'))).toBe('tool_select');
    expect(resolveHotkey(key('f'))).toBeNull();
    expect(resolveHotkey(key('x'))).toBeNull();
  });

  it('resolves non-marking controls and edit shortcuts', () => {
    expect(resolveHotkey(key('v'))).toBe('tool_select');
    expect(resolveHotkey(key('g'))).toBe('toggle_magnet');
    expect(resolveHotkey(key('g', { altKey: true }))).toBe('toggle_magnet');
    expect(resolveHotkey(key('w', { altKey: true }))).toBeNull();
    // Shift+T opens the radial trade menu; theme cycling moved to Shift+Y.
    expect(resolveHotkey(key('t', { shiftKey: true }))).toBe('trade_menu');
    expect(resolveHotkey(key('y', { shiftKey: true, code: 'KeyY' }))).toBe('theme_next');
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
    expect(resolveHotkey(key('≈', { altKey: true, code: 'KeyX' }))).toBeNull();
    expect(resolveHotkey(key('µ', { altKey: true, code: 'KeyM' }))).toBe('tool_measure');
    expect(resolveHotkey(key('Ω', { altKey: true, code: 'KeyW' }))).toBeNull();
    expect(resolveHotkey(key('â', { altKey: true, code: 'KeyG' }))).toBe('toggle_magnet');
  });

  it('matches edit chords by physical key on non-Latin layouts', () => {
    expect(resolveHotkey(key('я', { ctrlKey: true, code: 'KeyZ' }), DEFAULT_KEYMAP, WINDOWS)).toBe('undo');
    expect(resolveHotkey(key('с', { ctrlKey: true, code: 'KeyC' }), DEFAULT_KEYMAP, WINDOWS)).toBe('copy_selected');
  });

  it('leaves AltGr alone, because it arrives as Ctrl+Alt', () => {
    expect(chordOf(key('q', { ctrlKey: true, altKey: true, altGraph: true }))).toBe('');
    expect(resolveHotkey(key('q', { ctrlKey: true, altKey: true, altGraph: true }))).toBeNull();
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
    expect(hotkeyLabels('tool_trendline')).toEqual(['T', 'Alt+T']);
    expect(hotkeyLabels('tool_horizontal_line')).toEqual(['Alt+H']);
    expect(hotkeyLabels('tool_vertical_line')).toEqual(['Alt+V']);
    expect(hotkeyLabels('tool_fib_retracement')).toEqual(['Alt+F']);
    expect(hotkeyLabels('tool_fib_timezone')).toEqual(['Alt+Shift+F']);
    expect(hotkeyLabels('tool_measure')).toEqual(['Alt+M']);
    expect(hotkeyLabels('tool_harmonic_w')).toEqual(['W']);
    expect(hotkeyLabels('tool_harmonic_m')).toEqual(['M']);
    expect(hotkeyLabels('toggle_watchlist')).toEqual(['Ctrl+L']);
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
    expect(applyHotkey('tool_harmonic_w', store.getState(), null)).toBe(true);
    expect(store.getState().activeTool).toBe('harmonic_w');
    expect(applyHotkey('tool_harmonic_m', store.getState(), null)).toBe(true);
    expect(store.getState().activeTool).toBe('harmonic_m');
    expect(applyHotkey('cancel', store.getState(), { cancel: () => (cancelled += 1), harmonicStep: () => false, harmonicCommit: () => false })).toBe(true);
    expect(cancelled).toBe(1);
    expect(store.getState().activeTool).toBe('select');
  });

  it('harmonic motion keys report unhandled outside harmonic tools and route to the chart inside them', () => {
    const store = newStore();
    const steps: number[] = [];
    let commits = 0;
    // Stand-in for the controller: it reports false while no harmonic tool is armed.
    const chart = {
      cancel: () => undefined,
      harmonicStep: (delta: number) => {
        if (store.getState().activeTool !== 'harmonic_m' && store.getState().activeTool !== 'harmonic_w') return false;
        steps.push(delta);
        return true;
      },
      harmonicCommit: () => {
        if (store.getState().activeTool !== 'harmonic_m' && store.getState().activeTool !== 'harmonic_w') return false;
        commits += 1;
        return true;
      },
    };

    store.getState().setActiveTool('trendline');
    // With another tool armed the controller reports false, so the key stays with the browser.
    expect(applyHotkey('harmonic_left', store.getState(), chart)).toBe(false);
    expect(steps).toEqual([]);
    expect(applyHotkey('harmonic_commit', store.getState(), chart)).toBe(false);
    expect(commits).toBe(0);

    store.getState().setActiveTool('harmonic_m');
    expect(applyHotkey('harmonic_left', store.getState(), chart)).toBe(true);
    expect(applyHotkey('harmonic_jump_right', store.getState(), chart)).toBe(true);
    expect(applyHotkey('harmonic_commit', store.getState(), chart)).toBe(true);
    expect(steps).toEqual([-1, 5]);
    expect(commits).toBe(1);
  });
  it('reroutes H/L to Extend Left/Right while a trendline is selected', () => {
    const store = newStore();
    const chart = { cancel: () => undefined, harmonicStep: () => false, harmonicCommit: () => false };
    const id = store.getState().addTwoAnchorDrawing('trendline', [
      { time: 1000 as UTCTimestamp, price: 100 },
      { time: 2000 as UTCTimestamp, price: 120 },
    ]);
    store.getState().selectDrawing(id);

    expect(applyHotkey('harmonic_left', store.getState(), chart)).toBe(true);
    expect(store.getState().drawings[0]).toMatchObject({ extendLeft: true, extendRight: false });
    expect(applyHotkey('harmonic_right', store.getState(), chart)).toBe(true);
    expect(store.getState().drawings[0]).toMatchObject({ extendLeft: true, extendRight: true });
    // Sticky: the next trendline inherits the flags.
    const nextId = store.getState().addTwoAnchorDrawing('trendline', [
      { time: 3000 as UTCTimestamp, price: 90 },
      { time: 4000 as UTCTimestamp, price: 110 },
    ]);
    expect(store.getState().drawings.find((d) => d.id === nextId)).toMatchObject({ extendLeft: true, extendRight: true });

    // No selection: the key falls through to harmonic motion (false here).
    store.getState().selectDrawing(null);
    expect(applyHotkey('harmonic_right', store.getState(), chart)).toBe(false);
  });
  it('toggles the watchlist panel', () => {
    const store = newStore();
    expect(store.getState().watchlistOpen).toBe(false);
    expect(applyHotkey('toggle_watchlist', store.getState(), null)).toBe(true);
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

    // RSI starts enabled by default, so the first toggle turns it off.
    expect(enabled('rsi')).toBe(true);
    expect(applyHotkey('toggle_pane_2', store.getState(), null)).toBe(true);
    expect(enabled('rsi')).toBe(false);
    expect(applyHotkey('toggle_pane_2', store.getState(), null)).toBe(true);
    expect(enabled('rsi')).toBe(true);

    // DMI/ADX also starts enabled; MACD starts off.
    expect(enabled('dmi')).toBe(true);
    expect(applyHotkey('toggle_pane_3', store.getState(), null)).toBe(true);
    expect(enabled('dmi')).toBe(false);
    expect(enabled('macd')).toBe(false);
    expect(applyHotkey('toggle_pane_4', store.getState(), null)).toBe(true);
    expect(enabled('macd')).toBe(true);
  });

  it('toggles moving averages with Ctrl+M and bollinger bands with Ctrl+B in any tool mode', () => {
    const store = newStore();
    const enabled = (kind: string): boolean[] =>
      store.getState().indicators.filter((indicator) => indicator.kind === kind).map((indicator) => indicator.enabled);

    expect(resolveHotkey(press('Ctrl+M'), DEFAULT_KEYMAP, WINDOWS)).toBe('toggle_moving_averages');
    expect(resolveHotkey(press('Ctrl+B'), DEFAULT_KEYMAP, WINDOWS)).toBe('toggle_bollinger');
    // Bare M/B keep their own meanings; only Ctrl chords trigger the overlay toggles.
    expect(resolveHotkey(key('m'))).toBe('tool_harmonic_m');
    expect(resolveHotkey(key('b'))).toBeNull();

    // MAs start partially on (SMAs on, EMA off); first chord turns all MAs off.
    expect(applyHotkey('toggle_moving_averages', store.getState(), null)).toBe(true);
    expect(enabled('sma')).toEqual([false, false, false]);
    expect(enabled('ema')).toEqual([false]);
    // Lower metric panes and BB are untouched.
    expect(enabled('rsi')).toEqual([true]);
    expect(enabled('bollinger')).toEqual([false]);

    // Works while a drawing tool is armed too.
    store.getState().setActiveTool('trendline');
    expect(applyHotkey('toggle_moving_averages', store.getState(), null)).toBe(true);
    expect(enabled('sma')).toEqual([true, true, true]);
    expect(enabled('ema')).toEqual([true]);

    expect(applyHotkey('toggle_bollinger', store.getState(), null)).toBe(true);
    expect(enabled('bollinger')).toEqual([true]);
    expect(applyHotkey('toggle_bollinger', store.getState(), null)).toBe(true);
    expect(enabled('bollinger')).toEqual([false]);
  });

  it('opens and closes focused-pane settings with Ctrl+, (and never on bare Ctrl)', () => {
    const store = newStore();
    expect(resolveHotkey(press('Ctrl+,')), 'comma chord').toBe('toggle_pane_settings');
    expect(resolveHotkey(key(',', { ctrlKey: true, code: 'Comma' }))).toBe('toggle_pane_settings');
    expect(resolveHotkey(key('Control', { ctrlKey: true, code: 'ControlLeft' }))).toBeNull();
    expect(store.getState().paneSettingsOpen).toBe(false);
    expect(applyHotkey('toggle_pane_settings', store.getState(), null)).toBe(true);
    expect(store.getState().paneSettingsOpen).toBe(true);
    expect(applyHotkey('toggle_pane_settings', store.getState(), null)).toBe(true);
    expect(store.getState().paneSettingsOpen).toBe(false);
  });

  it('keeps logarithmic scale on by default with a session toggle', () => {
    const store = newStore();
    expect(store.getState().logScale).toBe(true);
    store.getState().toggleLogScale();
    expect(store.getState().logScale).toBe(false);
  });

  it('maps bare number keys 1-7 to the toolbar timeframe slots in order', () => {
    const store = newStore();
    const expected = ['1m', '5m', '15m', '1h', '4h', '1D', '1W'];
    expect(resolveHotkey(key('8', { code: 'Digit8' }))).toBeNull();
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
    // A manual pick (menu or Shift+Y) snaps rotation off.
    store.getState().cycleTheme();
    expect(store.getState().themeRotation).toBe(false);

    store.getState().toggleThemeRotation();
    store.getState().setTheme('dracula');
    expect(store.getState().themeRotation).toBe(false);
    expect(store.getState().themeId).toBe('dracula');
  });

  it('toggles the radial trade menu with Shift+T', () => {
    const store = newStore();
    expect(resolveHotkey(key('t', { shiftKey: true }))).toBe('trade_menu');
    expect(store.getState().tradeMenuOpen).toBe(false);
    expect(applyHotkey('trade_menu', store.getState(), null)).toBe(true);
    expect(store.getState().tradeMenuOpen).toBe(true);
    expect(applyHotkey('trade_menu', store.getState(), null)).toBe(true);
    expect(store.getState().tradeMenuOpen).toBe(false);
  });

  it('records fired trade tickets on the session log', () => {
    const store = newStore();
    store.getState().recordTrade({
      id: 't1',
      platform: 'jupiter',
      kind: 'perps',
      orderType: 'market',
      sizeUsd: 500,
      leverage: 10,
      side: 'long',
      symbol: 'BTCUSD',
      createdAt: 1,
    });
    store.getState().recordTrade({
      id: 't2',
      platform: 'alpaca',
      kind: 'spot',
      orderType: 'limit',
      limitPrice: 104.5,
      sizeUsd: 250,
      leverage: 1,
      side: 'buy',
      symbol: 'NVDA',
      createdAt: 2,
    });
    expect(store.getState().tradeTickets.map((ticket) => ticket.id)).toEqual(['t1', 't2']);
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

describe('pane focus stepping', () => {
  it('resolves Ctrl+J / Ctrl+K and cycles within the existing panes, wrapping both ways', () => {
    expect(resolveHotkey(press('Ctrl+J'))).toBe('pane_focus_next');
    expect(resolveHotkey(press('Ctrl+K'))).toBe('pane_focus_prev');

    const store = createStore<WorkspaceState>()(createWorkspaceState);
    const state = () => store.getState();
    // Defaults enable RSI + DMI: candles + 2 lower panes = 3 focus slots.
    applyHotkey('pane_focus_next', state(), null);
    expect(state().focusedPaneIndex).toBe(1);
    applyHotkey('pane_focus_next', state(), null);
    expect(state().focusedPaneIndex).toBe(2);
    applyHotkey('pane_focus_next', state(), null);
    expect(state().focusedPaneIndex).toBe(0); // wraps forward
    applyHotkey('pane_focus_prev', state(), null);
    expect(state().focusedPaneIndex).toBe(2); // wraps backward
  });

  it('stays on the candle pane when no lower pane is enabled', () => {
    const store = createStore<WorkspaceState>()(createWorkspaceState);
    store.setState({ indicators: store.getState().indicators.map((indicator) => ({ ...indicator, enabled: false })) });
    applyHotkey('pane_focus_next', store.getState(), null);
    expect(store.getState().focusedPaneIndex).toBe(0);
  });
});

describe('ignoresOsRepeat', () => {
  it('swallows OS auto-repeat only for the repeater-driven H/L motion actions', () => {
    const cases: Array<{ action: HotkeyAction; repeat: boolean; expected: boolean }> = [
      { action: 'harmonic_left', repeat: true, expected: true },
      { action: 'harmonic_right', repeat: true, expected: true },
      { action: 'harmonic_left', repeat: false, expected: false },
      { action: 'harmonic_right', repeat: false, expected: false },
      { action: 'harmonic_jump_left', repeat: true, expected: false },
      { action: 'harmonic_jump_right', repeat: true, expected: false },
      { action: 'harmonic_commit', repeat: true, expected: false },
      { action: 'tool_trendline', repeat: true, expected: false },
    ];
    for (const { action, repeat, expected } of cases) {
      expect(ignoresOsRepeat(action, repeat)).toBe(expected);
    }
  });
});
