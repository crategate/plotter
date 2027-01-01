import { describe, expect, it } from 'vitest';
import { applyGaugeEditKey, parseDraft } from './gaugeInput';

describe('applyGaugeEditKey', () => {
  it('first digit after an idle readout replaces the whole value (select-all)', () => {
    for (const [key, plain, expected] of [
      ['5', '97000', '5'],
      ['0', '64123.5', '0'],
    ] as const) {
      expect(applyGaugeEditKey(null, key, plain)).toBe(expected);
    }
  });

  it('appends subsequent digits and resumes an active draft', () => {
    for (const [draft, key, expected] of [
      ['5', '0', '50'],
      ['64', '1', '641'],
      ['0.', '5', '0.5'],
    ] as const) {
      expect(applyGaugeEditKey(draft, key, '97000')).toBe(expected);
    }
  });

  it("'.' starts a decimal place from idle and never doubles one", () => {
    expect(applyGaugeEditKey(null, '.', '25')).toBe('0.');
    expect(applyGaugeEditKey('12', '.', '97000')).toBe('12.');
    expect(applyGaugeEditKey('12.5', '.', '97000')).toBe('12.5');
  });

  it('Backspace deletes the last character as normal, starting from the dial value', () => {
    for (const [draft, plain, expected] of [
      [null, '64123', '6412'],
      [null, '104.5', '104.'],
      ['64123', '0', '6412'],
      ['0.5', '0', '0.'],
      ['9', '97000', ''],
      ['', '97000', ''],
    ] as const) {
      expect(applyGaugeEditKey(draft, 'Backspace', plain)).toBe(expected);
    }
  });

  it('ignores non-editing keys and caps runaway drafts', () => {
    expect(applyGaugeEditKey('12', 'ArrowUp', '97000')).toBe('12');
    expect(applyGaugeEditKey('123456789012', '9', '0')).toBe('123456789012');
  });
});

describe('parseDraft', () => {
  it('parses whole and partial decimals', () => {
    for (const [draft, expected] of [
      ['97000', 97_000],
      ['64123.', 64_123],
      ['0.5', 0.5],
      ['0.', 0],
    ] as const) {
      expect(parseDraft(draft)).toBe(expected);
    }
  });

  it('rejects drafts that are not (yet) numbers', () => {
    for (const draft of [null, '', '.', 'x', '12x']) {
      expect(parseDraft(draft)).toBeNull();
    }
  });
});
