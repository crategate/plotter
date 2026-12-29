import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Structural enforcement of DESIGN.md's Tailwind bans. Also mirrored at build
 * time by the `--color-*: initial`, `--radius-*: initial`, `--shadow-*: initial`,
 * and `--ease-*: initial` resets in src/styles/tokens.css (default utilities do
 * not compile; this test tells you WHICH files used them).
 */

const COLOR_FAMILIES =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black';
const COLOR_PREFIXES = 'bg|text|border|ring|fill|stroke|from|via|to|divide|outline|accent|caret';

const BANNED: readonly { label: string; pattern: RegExp }[] = [
  {
    label: 'Tailwind default radius (use rounded-tight, rounded-soft, or rounded-pill)',
    pattern: /(?<![\w-])rounded(?:-(?:none|xs|sm|md|lg|xl|2xl|3xl|full))?(?![\w-])/g,
  },
  {
    label: 'Tailwind default shadow (use shadow-elev or shadow-pop)',
    pattern: /(?<![\w-])shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl))?(?![\w-])/g,
  },
  {
    label: 'Tailwind default palette color (use bg-panel, text-ink, text-dim, border-line, text-accent, etc.)',
    pattern: new RegExp(
      `(?<![\\w-])(?:${COLOR_PREFIXES})-(?:${COLOR_FAMILIES})(?:-(?:50|[1-9]00|950))?(?![\\w-])`,
      'g',
    ),
  },
  {
    label: 'Tailwind default easing (motion curves come from tokens.css --m-* linear() tokens)',
    pattern: /(?<![\w-])ease-(?:in|out|in-out|linear)(?![\w-])/g,
  },
  {
    label: 'transition-all (list explicit properties; DESIGN.md motion rules)',
    pattern: /(?<![\w-])transition-all(?![\w-])/g,
  },
];

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) out.push(full);
  }
  return out;
}

describe('DESIGN.md Tailwind ban guard', () => {
  it('finds no banned default utilities in any non-test .tsx file', () => {
    const root = process.cwd();
    const offenders: string[] = [];
    for (const file of sourceFiles(join(root, 'src'))) {
      const clean = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      for (const rule of BANNED) {
        for (const match of clean.matchAll(rule.pattern)) {
          offenders.push(`${relative(root, file)}: "${match[0]}" — ${rule.label}`);
        }
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('tokens.css carries linear() springs, discrete transitions, @starting-style, container queries, and reduced motion', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/tokens.css'), 'utf8');
    expect((css.match(/linear\(/g) ?? []).length).toBeGreaterThanOrEqual(6); // 5 tokens + @supports check
    expect(css).toContain('allow-discrete');
    expect(css).toContain('@starting-style');
    expect(css).toContain('container-type: inline-size');
    expect(css).toContain('@container widget');
    expect(css).toContain('prefers-reduced-motion');
    expect(css).toContain('--color-*: initial');
  });

  it('.pl-glare stays transform-only, token-eased, and disabled under reduced motion', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/tokens.css'), 'utf8');
    expect(css).toContain('--t-glare-cycle:');
    expect(css).toContain('.pl-glare::after');
    expect(css).toContain('animation: pl-glare-sweep var(--t-glare-cycle) var(--m-calm) infinite;');
    const kf = css.slice(css.indexOf('@keyframes pl-glare-sweep'));
    const body = kf.slice(0, kf.indexOf('\n}'));
    expect(body).toContain('translateX(');
    expect(body).not.toMatch(/\b(scale|width|height)\s*\(/);
    const rm = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
    expect(rm).toContain('.pl-glare::after');
    expect(rm).toContain('animation: none;');
  });
});
