/**
 * Hotkey resolution, pure and unit-tested. Bindings are data so they can be
 * remapped and stored in a user profile later.
 *
 * Chord format: optional `Ctrl+`/`Cmd+`/`Alt+`/`Shift+` prefixes followed by a
 * key name (`Alt+T`, `Shift+F`, `Escape`, `Delete`). `Mod+` means Ctrl on
 * Windows and Linux and Cmd on macOS.
 */

import type { ToolId, TrendlineDrawing } from '../types/drawing';
import type { WorkspaceState } from '../store/workspaceStore';
import { TIMEFRAME_SLOTS } from '../types/market';

export type HotkeyAction =
  | 'cancel'
  | 'delete_selected'
  | 'undo'
  | 'redo'
  | 'copy_selected'
  | 'cut_selected'
  | 'paste'
  | 'duplicate_selected'
  | 'toggle_magnet'
  | 'toggle_watchlist'
  | 'toggle_pane_1'
  | 'toggle_pane_2'
  | 'toggle_pane_3'
  | 'toggle_pane_4'
  | 'timeframe_1'
  | 'timeframe_2'
  | 'timeframe_3'
  | 'timeframe_4'
  | 'timeframe_5'
  | 'timeframe_6'
  | 'timeframe_7'
  | 'theme_next'
  | 'trade_menu'
  | 'pane_focus_next'
  | 'pane_focus_prev'
  | 'toggle_moving_averages'
  | 'toggle_bollinger'
  | 'toggle_pane_settings'
  | 'tool_select'
  | 'tool_horizontal_line'
  | 'tool_vertical_line'
  | 'tool_trendline'
  | 'tool_fib_retracement'
  | 'tool_fib_timezone'
  | 'tool_measure'
  | 'tool_harmonic_w'
  | 'tool_harmonic_m'
  | 'tool_fib_channel'
  | 'tool_fib_speed_fan'
  | 'harmonic_left'
  | 'harmonic_right'
  | 'harmonic_jump_left'
  | 'harmonic_jump_right'
  | 'harmonic_commit';

/** Every chord of an action triggers it. The first is the one the UI shows. */
export type Keymap = Readonly<Record<HotkeyAction, readonly string[]>>;

/**
 * Every tool that marks the chart uses Alt+<key> (TradingView convention).
 * Edit commands keep universal Mod+Z/Shift+Z/X/C/V (Ctrl on Linux/Windows,
 * Cmd on macOS). Chords that collide with browser defaults (Mod+L, ...) are
 * allowed: Plotter only ever runs in a custom Firefox agent profile whose
 * stock browser hotkeys have been removed, and `useHotkeys` preventDefaults
 * any chord it handles.
 */
export const DEFAULT_KEYMAP: Keymap = {
  undo: ['Mod+Z'],
  redo: ['Mod+Shift+Z', 'Ctrl+Y'],
  cut_selected: ['Mod+X'],
  copy_selected: ['Mod+C'],
  paste: ['Mod+V'],
  duplicate_selected: ['Shift+D'],
  cancel: ['Escape'],
  delete_selected: ['Delete', 'Backspace'],
  toggle_magnet: ['Alt+G', 'G'],
  toggle_watchlist: ['Mod+L'],
  // Panes are numbered: 1 = candles (always shown), 2 = RSI, 3 = DMI/ADX, 4 = MACD.
  toggle_pane_1: ['Alt+1'],
  toggle_pane_2: ['Alt+2'],
  toggle_pane_3: ['Alt+3'],
  toggle_pane_4: ['Alt+4'],
  // Bare number keys jump to the timeframe slots shown on the toolbar, in the same left-to-right order.
  timeframe_1: ['1'],
  timeframe_2: ['2'],
  timeframe_3: ['3'],
  timeframe_4: ['4'],
  timeframe_5: ['5'],
  timeframe_6: ['6'],
  timeframe_7: ['7'],
  // Shift+T opens the radial trade menu; theme cycling moved to Shift+Y.
  theme_next: ['Shift+Y'],
  trade_menu: ['Shift+T'],
  // Pane focus stepping for the mode-based UX (settings target the focused pane).
  pane_focus_next: ['Ctrl+J'],
  pane_focus_prev: ['Ctrl+K'],
  toggle_moving_averages: ['Ctrl+M'],
  toggle_bollinger: ['Ctrl+B'],
  toggle_pane_settings: ['Ctrl+,'],
  tool_select: ['V'],
  tool_horizontal_line: ['Alt+H'],
  tool_vertical_line: ['Alt+V'],
  // Bare letters arm drawing tools; H and L are reserved for harmonic candle motion.
  tool_trendline: ['T', 'Alt+T'],
  tool_fib_retracement: ['Alt+F'],
  tool_fib_timezone: ['Alt+Shift+F'],
  tool_measure: ['Alt+M'],
  tool_harmonic_w: ['W'],
  tool_harmonic_m: ['M'],
  tool_fib_channel: ['Alt+C'],
  tool_fib_speed_fan: ['Alt+R'],
  // Only active while a harmonic is being placed (the controller says when).
  harmonic_left: ['H', 'ArrowLeft'],
  harmonic_right: ['L', 'ArrowRight'],
  harmonic_jump_left: ['Shift+H'],
  harmonic_jump_right: ['Shift+L'],
  harmonic_commit: ['Space'],
};

export const TOOL_ACTION_PREFIX = 'tool_';

/** Which key `Mod` means on this machine: Cmd on Apple platforms, Ctrl everywhere else. */
export function platformMod(platform = currentPlatform()): 'Ctrl' | 'Cmd' {
  return /mac|iphone|ipad/i.test(platform) ? 'Cmd' : 'Ctrl';
}

function currentPlatform(): string {
  if (typeof navigator === 'undefined') return '';
  const source = navigator as { userAgentData?: { platform?: string }; platform?: string };
  return source.userAgentData?.platform ?? source.platform ?? '';
}

export interface KeyLike {
  key: string;
  /** Physical key, independent of keyboard layout (`KeyT`). */
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  getModifierState?(modifier: 'AltGraph'): boolean;
}

/** Structural check so it also works in Node tests where `HTMLElement` does not exist. */
export function isEditableTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const element = target as { tagName?: string; isContentEditable?: boolean };
  const tag = element.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable === true;
}

const PHYSICAL_KEY = /^(?:Key([A-Z])|Digit([0-9]))$/;

/** The key part of a chord: the typed character, else the physical key. */
function keyOf(event: KeyLike): string {
  // The typed character first, so bare keys follow the printed labels on every keyboard layout.
  if (/^[a-z0-9]$/i.test(event.key)) return event.key.toUpperCase();
  // Punctuation chords (Ctrl+,) use the typed character, not code 'Comma'.
  // A modifier can turn a letter into a symbol (Option+T is † on macOS) or a non-Latin glyph
  // (Ctrl+я on a Russian layout), so physical Key*/Digit* codes win first.
  if (event.ctrlKey || event.metaKey || event.altKey) {
    const physical = PHYSICAL_KEY.exec(event.code ?? '');
    if (physical !== null) return physical[1] ?? physical[2];
  }
  // Punctuation chords (Ctrl+,) and non-modified punctuation use the typed character.
  if (event.key.length === 1) return event.key;
  return event.code !== undefined && event.code !== '' ? event.code : event.key;
}

/** The chord an event presses. Empty when the user is only typing a character with AltGr. */
export function chordOf(event: KeyLike): string {
  // AltGr is reported as Ctrl+Alt.
  if (event.getModifierState?.('AltGraph') === true) return '';
  return [
    event.ctrlKey ? 'Ctrl' : '',
    event.metaKey ? 'Cmd' : '',
    event.altKey ? 'Alt' : '',
    event.shiftKey ? 'Shift' : '',
    keyOf(event),
  ]
    .filter(Boolean)
    .join('+');
}

/** A chord as shown to the user and matched against key events, with `Mod` resolved to the platform's key. */
export function labelChord(chord: string, mod: 'Ctrl' | 'Cmd' = platformMod()): string {
  return chord === 'Mod' || chord.startsWith('Mod+') ? chord.replace('Mod', mod) : chord;
}

/** Every chord that triggers an action, for tooltips. */
export function hotkeyLabels(action: HotkeyAction, keymap: Keymap = DEFAULT_KEYMAP): string[] {
  return keymap[action].map((chord) => labelChord(chord));
}

type Mod = 'Ctrl' | 'Cmd';

const lookups = new WeakMap<Keymap, Partial<Record<Mod, Map<string, HotkeyAction>>>>();

function lookupFor(keymap: Keymap, mod: Mod): Map<string, HotkeyAction> {
  const cached = lookups.get(keymap)?.[mod];
  if (cached !== undefined) return cached;
  const lookup = new Map<string, HotkeyAction>();
  for (const [action, chords] of Object.entries(keymap) as [HotkeyAction, readonly string[]][]) {
    for (const chord of chords) lookup.set(labelChord(chord, mod), action);
  }
  lookups.set(keymap, { ...lookups.get(keymap), [mod]: lookup });
  return lookup;
}

/**
 * Returns the bound action, or null when the chord is unbound or focus is in a
 * text field. Unbound chords are never intercepted, so every browser and
 * extension shortcut keeps working.
 */
export function resolveHotkey(
  event: KeyLike & { target?: unknown },
  keymap: Keymap = DEFAULT_KEYMAP,
  mod: Mod = platformMod(),
): HotkeyAction | null {
  if (isEditableTarget(event.target)) return null;
  return lookupFor(keymap, mod).get(chordOf(event)) ?? null;
}

/**
 * H/L harmonic motion runs on `HarmonicRepeater`'s own 180ms-to-60ms ramp.
 * Letting OS auto-repeat keydowns through restarts that ramp on every repeat
 * and steps at the OS rate instead, so repeat keydowns are swallowed.
 */
export function ignoresOsRepeat(action: HotkeyAction, repeat: boolean): boolean {
  return repeat && (action === 'harmonic_left' || action === 'harmonic_right');
}

/** What an action needs from the store to run. The whole store satisfies it. */
export type HotkeyStore = Pick<
  WorkspaceState,
  | 'setActiveTool'
  | 'toggleMagnet'
  | 'toggleWatchlist'
  | 'togglePaneIndicator'
  | 'toggleMovingAverages'
  | 'toggleBollinger'
  | 'togglePaneSettings'
  | 'tradeMenuOpen'
  | 'setTradeMenuOpen'
  | 'setTimeframe'
  | 'cycleTheme'
  | 'cyclePaneFocus'
  | 'selectedDrawingId'
  | 'drawings'
  | 'updateTrendline'
  | 'removeDrawing'
  | 'undo'
  | 'redo'
  | 'copySelected'
  | 'cutSelected'
  | 'paste'
  | 'duplicateSelected'
>;

/**
 * With a trendline selected, H/L flip its Extend Left/Right instead of moving
 * the harmonic candle cursor (selection is cleared when a tool arms, so the two
 * uses never collide). Returns false so harmonic placement still owns the keys.
 */
function selectedTrendline(store: Pick<HotkeyStore, 'selectedDrawingId' | 'drawings'>): TrendlineDrawing | undefined {
  const drawing = store.drawings.find((candidate) => candidate.id === store.selectedDrawingId);
  return drawing !== undefined && drawing.kind === 'trendline' ? drawing : undefined;
}

/**
 * Runs an action. Returns false when there was nothing to do, which leaves the
 * key to the browser, for example to copy text.
 */
export function applyHotkey(
  action: HotkeyAction,
  store: HotkeyStore,
  chart: { cancel(): void; harmonicStep(delta: number): boolean; harmonicCommit(): boolean } | null,
): boolean {
  switch (action) {
    case 'tool_select':
    case 'tool_horizontal_line':
    case 'tool_vertical_line':
    case 'tool_trendline':
    case 'tool_fib_retracement':
    case 'tool_fib_timezone':
    case 'tool_measure':
    case 'tool_harmonic_w':
    case 'tool_harmonic_m':
    case 'tool_fib_channel':
    case 'tool_fib_speed_fan':
      store.setActiveTool(action.slice(TOOL_ACTION_PREFIX.length) as ToolId);
      return true;
    // Harmonic motion keys: a selected trendline reroutes H/L to its Extend
    // Left/Right toggles; otherwise they are no-ops outside harmonic placement.
    case 'harmonic_left': {
      const trendline = selectedTrendline(store);
      if (trendline !== undefined) {
        store.updateTrendline(trendline.id, { extendLeft: !trendline.extendLeft });
        return true;
      }
      return chart?.harmonicStep(-1) ?? false;
    }
    case 'harmonic_right': {
      const trendline = selectedTrendline(store);
      if (trendline !== undefined) {
        store.updateTrendline(trendline.id, { extendRight: !trendline.extendRight });
        return true;
      }
      return chart?.harmonicStep(1) ?? false;
    }
    case 'harmonic_jump_left':
      return chart?.harmonicStep(-5) ?? false;
    case 'harmonic_jump_right':
      return chart?.harmonicStep(5) ?? false;
    case 'harmonic_commit':
      return chart?.harmonicCommit() ?? false;
    case 'cancel':
      chart?.cancel();
      store.setActiveTool('select');
      return true;
    case 'toggle_magnet':
      store.toggleMagnet();
      return true;
    case 'toggle_watchlist':
      store.toggleWatchlist();
      return true;
    case 'toggle_pane_1':
      // Pane 1 is the candle pane; it is always rendered, so the chord is consumed as a no-op.
      return true;
    case 'toggle_pane_2':
      store.togglePaneIndicator('rsi');
      return true;
    case 'toggle_pane_3':
      store.togglePaneIndicator('dmi');
      return true;
    case 'toggle_pane_4':
      store.togglePaneIndicator('macd');
      return true;
    case 'timeframe_1':
    case 'timeframe_2':
    case 'timeframe_3':
    case 'timeframe_4':
    case 'timeframe_5':
    case 'timeframe_6':
    case 'timeframe_7': {
      // The store guards bonds (1D only), so an out-of-range pick is a consumed no-op there.
      store.setTimeframe(TIMEFRAME_SLOTS[Number(action.slice('timeframe_'.length)) - 1]);
      return true;
    }
    case 'theme_next':
      store.cycleTheme();
      return true;
    case 'trade_menu':
      store.setTradeMenuOpen(!store.tradeMenuOpen);
      return true;
    case 'pane_focus_next':
      store.cyclePaneFocus(1);
      return true;
    case 'pane_focus_prev':
      store.cyclePaneFocus(-1);
      return true;
    case 'toggle_moving_averages':
      store.toggleMovingAverages();
      return true;
    case 'toggle_bollinger':
      store.toggleBollinger();
      return true;
    case 'toggle_pane_settings':
      store.togglePaneSettings();
      return true;
    case 'delete_selected':
      if (store.selectedDrawingId === null) return false;
      store.removeDrawing(store.selectedDrawingId);
      return true;
    case 'undo':
      store.undo();
      return true;
    case 'redo':
      store.redo();
      return true;
    case 'copy_selected':
      return store.copySelected();
    case 'cut_selected':
      return store.cutSelected();
    case 'paste':
      return store.paste() !== null;
    case 'duplicate_selected':
      return store.duplicateSelected() !== null;
  }
}
