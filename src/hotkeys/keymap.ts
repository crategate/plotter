/**
 * Hotkey resolution, pure and unit-tested. Bindings are data so they can be
 * remapped and stored in a user profile later.
 *
 * Chord format: optional `Ctrl+`/`Meta+`/`Alt+`/`Shift+` prefixes followed by
 * `event.key`, upper-cased for single characters (`Shift+F`, `Escape`, `Delete`).
 */

export type HotkeyAction =
  | 'cancel'
  | 'tool_select'
  | 'tool_trendline'
  | 'tool_fib_retracement'
  | 'tool_fib_timezone'
  | 'tool_measure'
  | 'toggle_magnet'
  | 'delete_selected';

/** `Z` is deliberately left free for undo/redo. */
export const DEFAULT_KEYMAP: Record<string, HotkeyAction> = {
  Escape: 'cancel',
  V: 'tool_select',
  T: 'tool_trendline',
  F: 'tool_fib_retracement',
  'Shift+F': 'tool_fib_timezone',
  M: 'tool_measure',
  G: 'toggle_magnet',
  Delete: 'delete_selected',
  Backspace: 'delete_selected',
};

export const TOOL_ACTION_PREFIX = 'tool_';

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Structural check so it also works in Node tests where `HTMLElement` does not exist. */
export function isEditableTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const element = target as { tagName?: string; isContentEditable?: boolean };
  const tag = element.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable === true;
}

export function chordOf(event: KeyLike): string {
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  return [event.ctrlKey && 'Ctrl', event.metaKey && 'Meta', event.altKey && 'Alt', event.shiftKey && 'Shift', key]
    .filter(Boolean)
    .join('+');
}

/**
 * Returns the bound action, or null when the chord is unbound or focus is in a
 * text field. Unbound chords are never intercepted, so browser shortcuts
 * (Ctrl/Cmd+T, W, R, ...) keep working.
 */
export function resolveHotkey(event: KeyLike & { target?: unknown }, keymap: Record<string, HotkeyAction> = DEFAULT_KEYMAP): HotkeyAction | null {
  if (isEditableTarget(event.target)) return null;
  return keymap[chordOf(event)] ?? null;
}
