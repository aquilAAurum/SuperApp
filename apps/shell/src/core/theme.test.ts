import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SYSTEM_BAR_COLOR, isDarkTheme, isThemeChoice, resolvePalette } from './theme.ts';

describe('isDarkTheme (P2-1 status bar; P2-4 S3 Veridian)', () => {
  it('follows the shell setting first, the phone only for "System"', () => {
    expect(isDarkTheme('dark', false)).toBe(true);
    expect(isDarkTheme('light', true)).toBe(false);
    expect(isDarkTheme('system', true)).toBe(true);
    expect(isDarkTheme('system', false)).toBe(false);
  });

  it('VR-4: Veridian counts as dark whatever the phone does, so subapps get theme "dark"', () => {
    expect(isDarkTheme('veridian', false)).toBe(true);
    expect(isDarkTheme('veridian', true)).toBe(true);
  });
});

describe('theme resolution (VR-1, V-1)', () => {
  it('System resolves to Veridian on a dark phone and Light on a light phone', () => {
    expect(resolvePalette('system', true)).toBe('veridian');
    expect(resolvePalette('system', false)).toBe('light');
  });
  it('explicit choices ignore the phone', () => {
    for (const sys of [true, false]) {
      expect(resolvePalette('veridian', sys)).toBe('veridian');
      expect(resolvePalette('dark', sys)).toBe('dark');
      expect(resolvePalette('light', sys)).toBe('light');
    }
  });
  it('validates stored preferences', () => {
    for (const v of ['system', 'veridian', 'dark', 'light']) expect(isThemeChoice(v)).toBe(true);
    for (const v of ['Dark', '', null, undefined, 'obsidian']) expect(isThemeChoice(v)).toBe(false);
  });
  it('VR-4: system bar colours per palette', () => {
    expect(SYSTEM_BAR_COLOR).toEqual({ veridian: '#1A1E17', dark: '#000000', light: '#F5F7FA' });
  });
});

// ---- VR-3: WCAG 2.1 contrast over the real token file -------------------------------------------

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../styles/tokens.css'), 'utf8');

/** Custom properties declared in the first rule whose selector list contains `selector`. */
function tokensOf(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  expect(start, `selector ${selector}`).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start)).replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/([\w-]+):\s*([^;]+);/g)) out[m[1]!] = m[2]!.trim();
  return out;
}

const hex = (h: string): [number, number, number] => {
  expect(h).toMatch(/^#[0-9a-f]{6}$/i);
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (rgb: [number, number, number]) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
const ratio = (a: [number, number, number], b: [number, number, number]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
/** Blend `fg` at `alpha` over `bg`. */
const over = (fg: [number, number, number], alpha: number, bg: [number, number, number]): [number, number, number] => fg.map((c, i) => Math.round(c * alpha + bg[i]! * (1 - alpha))) as [number, number, number];

describe('Veridian token contrast (VR-3, D03 §B.2)', () => {
  const t = tokensOf(":root[data-theme='veridian']");
  const c = (name: string) => hex(t[name]!);
  const bgs = ['--color-bg', '--color-surface', '--color-surface-raised'] as const;

  it('declares the D03 §B.1 values', () => {
    expect(t['color-scheme']).toBe('dark');
    expect(t['--color-bg']).toBe('#1a1e17');
    expect(t['--color-surface']).toBe('#252a23');
    expect(t['--color-surface-raised']).toBe('#2f352c');
    expect(t['--color-border']).toBe('#4a5245');
    expect(t['--color-border-control']).toBe('#78826e');
    expect(t['--color-system-bars']).toBe('#1a1e17');
    expect(t['--color-accent']).toBe('#daa520');
    expect(t['--color-accent-fill']).toBe('#c4803f');
    expect(t['--color-accent-text']).toBe('#1a1e17');
    expect(t['--color-kind-focus']).toBe('#58a584');
  });

  it('the attribute-less (System) rule shares the Veridian set and the light @media rule excludes veridian and dark', () => {
    expect(css).toMatch(/:root\[data-theme='veridian'\],\s*:root:not\(\[data-theme\]\)\s*\{/);
    expect(css).toContain(":root:not([data-theme='dark']):not([data-theme='veridian'])");
  });

  it('Obsidian is untouched (explicit dark keeps #0B0E14 canvas, #000000 bars)', () => {
    const root = tokensOf(':root {');
    expect(root['--color-bg']).toBe('#0b0e14');
    expect(root['--color-system-bars']).toBe('#000000');
  });

  it('all text roles are >= 4.5:1 on canvas, card and raised', () => {
    for (const fg of ['--color-text', '--color-text-muted', '--color-accent', '--color-danger', '--color-success', '--color-domain-health', '--color-domain-contacts', '--color-domain-news', '--color-cat-you', '--color-cat-partner', '--color-cat-kid1', '--color-cat-kid2', '--color-cat-family', '--color-cat-fyi', '--color-kind-event', '--color-kind-task', '--color-kind-date', '--color-kind-reminder', '--color-now'])
      for (const bg of bgs) expect(ratio(c(fg), c(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it('copper #C4803F with #1A1E17 text is >= 4.5:1 and the copper boundary is >= 3:1', () => {
    expect(ratio(c('--color-accent-text'), c('--color-accent-fill'))).toBeGreaterThanOrEqual(4.5);
    for (const bg of bgs) expect(ratio(c('--color-accent-fill'), c(bg)), `copper on ${bg}`).toBeGreaterThanOrEqual(3);
  });

  it('non-text roles (control outline, focus, timeline green, warning, news mark) are >= 3:1', () => {
    for (const fg of ['--color-border-control', '--color-focus', '--color-kind-focus', '--color-warning', '--color-domain-news-mark'])
      for (const bg of bgs) expect(ratio(c(fg), c(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
  });

  it('light status and navigation icons on the system bars are >= 3:1', () => {
    expect(ratio([255, 255, 255], c('--color-system-bars'))).toBeGreaterThanOrEqual(3);
  });

  it('accent, text and muted stay >= 4.5:1 on the 12% accent tint over a card, and on hue badges', () => {
    const tint = over(c('--color-accent'), 0.12, c('--color-surface'));
    for (const fg of ['--color-accent', '--color-text', '--color-text-muted']) expect(ratio(c(fg), tint), fg).toBeGreaterThanOrEqual(4.5);
    for (const hue of ['--color-domain-health', '--color-domain-contacts', '--color-domain-news', '--color-cat-you', '--color-cat-partner', '--color-cat-kid1', '--color-cat-kid2', '--color-cat-family', '--color-cat-fyi'])
      expect(ratio(c(hue), over(c(hue), 0.12, c('--color-surface'))), `${hue} badge`).toBeGreaterThanOrEqual(4.5);
  });

  it('the paper grain is pure CSS, <= 4% alpha, with no url() fetch', () => {
    const grain = t['--bg-grain']!;
    expect(grain).not.toMatch(/url\(/);
    const alpha = Number(/\/\s*([\d.]+)\)/.exec(grain)?.[1]);
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThanOrEqual(0.04);
  });
});
