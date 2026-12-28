import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DRAW_COLORS,
  DEFAULT_THEME_ID,
  drawingColorsFor,
  nextThemeId,
  PALETTES,
  paletteFor,
  themeIdForDate,
} from './palettes';

describe('palettes', () => {
  it('has unique ids and complete token sets', () => {
    const ids = PALETTES.map((palette) => palette.id);
    expect(new Set(ids).size).toBe(PALETTES.length);
    for (const palette of PALETTES) {
      expect(palette.name.length).toBeGreaterThan(0);
      expect(palette.note.length).toBeGreaterThan(0);
      for (const token of [
        'bg', 'panel', 'panelHover', 'border', 'text', 'muted', 'accent', 'up', 'down',
        'grid', 'crosshair', 'crosshairLabel', 'axisText', 'axisBorder',
      ] as const) {
        expect(palette[token], `${palette.id}.${token}`).toMatch(/^#/);
      }
      expect(palette.up, `${palette.id} up/down`).not.toBe(palette.down);
    }
  });

  it('falls back to the default palette for unknown or missing ids', () => {
    expect(paletteFor(undefined).id).toBe(DEFAULT_THEME_ID);
    expect(paletteFor('removed-in-the-future').id).toBe(DEFAULT_THEME_ID);
    expect(paletteFor('gruvbox-dark').id).toBe('gruvbox-dark');
  });

  it('cycles themes in roster order and wraps around', () => {
    expect(nextThemeId(DEFAULT_THEME_ID)).toBe(PALETTES[1]!.id);
    expect(nextThemeId(PALETTES.at(-1)!.id)).toBe(PALETTES[0]!.id);
    expect(nextThemeId('unknown-id')).toBe(PALETTES[0]!.id);
  });

  it('picks a deterministic theme per day that advances day by day', () => {
    const day = new Date('2026-01-05T00:00:00');
    expect(themeIdForDate(day)).toBe(themeIdForDate(day));
    expect(themeIdForDate(day)).not.toBe(themeIdForDate(new Date(day.getTime() + 86_400_000)));
  });

  it('derives drawing colors from a palette, with a readable selection amber on light themes', () => {
    const dark = drawingColorsFor(paletteFor('tv-dark'));
    expect(dark.line).toBe(paletteFor('tv-dark').accent);
    expect(dark.selected).toBe('#fbbf24');
    const light = drawingColorsFor(paletteFor('tv-light'));
    expect(light.selected).toBe('#b45309');
    expect(drawingColorsFor(paletteFor('dracula')).harmonic).toBe(paletteFor('dracula').accent2);
    expect(drawingColorsFor(paletteFor('dracula')).labelBackground).toBe(paletteFor('dracula').bg);
  });

  it('keeps the pre-theme canvas defaults as the test fallback', () => {
    expect(DEFAULT_DRAW_COLORS.line).toBe('#38bdf8');
  });
});
