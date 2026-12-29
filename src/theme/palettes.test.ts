import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DRAW_COLORS,
  DEFAULT_THEME_ID,
  drawingColorsFor,
  indicatorColorsFor,
  nextThemeId,
  PALETTES,
  mixHex,
  paneSeparatorFor,
  paneSeparatorHoverFor,
  paletteFor,
  mixPalettes,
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

  it('picks a deterministic theme per theme-day, rolling over at 03:00 local', () => {
    const day = new Date('2026-01-05T00:00:00');
    expect(themeIdForDate(day)).toBe(themeIdForDate(day));
    expect(themeIdForDate(day)).not.toBe(themeIdForDate(new Date(day.getTime() + 86_400_000)));

    // 02:59 still belongs to the previous theme-day; 03:01 starts the next one.
    const before = themeIdForDate(new Date('2026-01-05T02:59:00'));
    expect(before).toBe(themeIdForDate(new Date('2026-01-04T23:00:00')));
    expect(themeIdForDate(new Date('2026-01-05T03:01:00'))).not.toBe(before);
  });

  it('derives indicator colors from the palette and honors explicit overrides', () => {
    const tv = paletteFor('tv-dark');
    const colors = indicatorColorsFor(tv);
    expect(colors.macd).toBe(tv.accent);
    expect(colors.signal).toBe('#f59e0b');
    expect(colors.histUp).toBe(`${tv.up}80`);
    expect(colors.histDown).toBe(`${tv.down}80`);
    expect(colors.diPlus).toBe(tv.up);
    expect(colors.diMinus).toBe(tv.down);
    expect(colors.guide).toBe(tv.grid);

    const custom = indicatorColorsFor({ ...tv, warn: '#00ff00', indicators: { macd: '#123456' } });
    expect(custom.macd).toBe('#123456');
    expect(custom.signal).toBe('#00ff00');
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

  it('tweens between two palettes: endpoints exact, midpoint between', () => {
    const from = paletteFor('tv-dark');
    const to = paletteFor('dracula');
    expect(mixPalettes(from, to, 0).bg).toBe(from.bg);
    expect(mixPalettes(from, to, 1)).toMatchObject({ bg: to.bg, up: to.up });
    const mid = mixPalettes(from, to, 0.5);
    expect(mixHex(from.bg, to.bg, 0.5)).toBe(mid.bg);
    // tv-dark has no indicator overrides, so dracula's snap through unchanged.
    expect(mid.indicators?.maFast).toBe(to.indicators!.maFast!);
    expect(mid.id).toBe('dracula');
  });

  it('derives pane separator chrome that reads as a separator, not a chart line', () => {
    const separator = (id: string) => paneSeparatorFor(paletteFor(id));
    // Distinct from the chart's own line colors: grid and axis border.
    const dark = paletteFor('tv-dark');
    const darkSeparator = separator('tv-dark');
    expect(darkSeparator).not.toBe(dark.grid);
    expect(darkSeparator).not.toBe(dark.axisBorder);
    // On dark themes the separator is lighter than the background; on light themes darker.
    const light = paletteFor('tv-light');
    const lum = (hex: string): number => {
      const int = parseInt(hex.slice(1), 16);
      return 0.299 * ((int >> 16) & 255) + 0.587 * ((int >> 8) & 255) + 0.114 * (int & 255);
    };
    expect(lum(darkSeparator)).toBeGreaterThan(lum(dark.bg));
    expect(lum(separator('tv-light'))).toBeLessThan(lum(light.bg));
    // Deterministic midpoint between axis border and text.
    expect(darkSeparator).toBe(mixHex(dark.axisBorder, dark.axisText, 0.35));
    expect(paneSeparatorHoverFor(dark)).toBe(`${dark.axisText}26`);
  });
});
