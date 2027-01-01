/**
 * Typed entry for gauge dials — pure and unit-tested.
 *
 * The center readout always shows a caret: digits, '.' and Backspace edit a
 * draft string. The FIRST digit after an idle readout replaces the whole
 * value (select-all semantics, per Kev); Backspace edits the current value's
 * plain digits character-by-character; '.' starts or extends a decimal place.
 */

const MAX_DRAFT_LEN = 12;

/**
 * Advance the draft by one editing keystroke. `plain` is the current dial
 * value as an unformatted digit string, used when editing starts from the
 * readout (Backspace with no draft yet). Any other key returns the draft
 * untouched.
 */
export function applyGaugeEditKey(draft: string | null, key: string, plain: string): string | null {
  if (key === 'Backspace') {
    const source = draft ?? plain;
    return source.slice(0, Math.max(0, source.length - 1));
  }
  if (key === '.') {
    if (draft === null || draft === '') return '0.';
    return draft.includes('.') || draft.length >= MAX_DRAFT_LEN ? draft : `${draft}.`;
  }
  if (/^[0-9]$/.test(key)) {
    if (draft === null || draft === '') return key; // first digit replaces the whole value
    return draft.length >= MAX_DRAFT_LEN ? draft : draft + key;
  }
  return draft;
}

/** The numeric value of a draft, or null while it is not (yet) a number. */
export function parseDraft(draft: string | null): number | null {
  if (draft === null || !/^\d+(\.\d*)?$/.test(draft)) return null;
  const value = Number.parseFloat(draft);
  return Number.isFinite(value) ? value : null;
}
