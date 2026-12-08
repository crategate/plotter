import { describe, expect, it } from 'vitest';
import { chordOf, resolveHotkey } from './keymap';

interface Mods {
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

const key = (name: string, mods: Mods = {}) => ({
  key: name,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe('hotkeys', () => {
  it('resolves single-key bindings regardless of letter case', () => {
    expect(resolveHotkey(key('t'))).toBe('tool_trendline');
    expect(resolveHotkey(key('T'))).toBe('tool_trendline');
    expect(resolveHotkey(key('Escape'))).toBe('cancel');
    expect(resolveHotkey(key('Backspace'))).toBe('delete_selected');
    expect(resolveHotkey(key('g'))).toBe('toggle_magnet');
  });

  it('resolves shifted chords', () => {
    expect(chordOf(key('f', { shiftKey: true }))).toBe('Shift+F');
    expect(resolveHotkey(key('f', { shiftKey: true }))).toBe('tool_fib_timezone');
    expect(resolveHotkey(key('F', { shiftKey: true }))).toBe('tool_fib_timezone');
  });

  it('never intercepts browser-reserved or unbound chords', () => {
    expect(resolveHotkey(key('t', { ctrlKey: true }))).toBeNull();
    expect(resolveHotkey(key('r', { metaKey: true }))).toBeNull();
    expect(resolveHotkey(key('f', { altKey: true }))).toBeNull();
    expect(resolveHotkey(key('x'))).toBeNull();
    // Left free on purpose for undo/redo.
    expect(resolveHotkey(key('z'))).toBeNull();
  });

  it('ignores keys typed into form fields and editable elements', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT', 'input']) {
      expect(resolveHotkey({ ...key('Delete'), target: { tagName } })).toBeNull();
    }
    expect(resolveHotkey({ ...key('t'), target: { tagName: 'DIV', isContentEditable: true } })).toBeNull();
  });

  it('still fires when the target is a plain element or there is no target', () => {
    expect(resolveHotkey({ ...key('t'), target: { tagName: 'DIV' } })).toBe('tool_trendline');
    expect(resolveHotkey(key('m'))).toBe('tool_measure');
  });
});
