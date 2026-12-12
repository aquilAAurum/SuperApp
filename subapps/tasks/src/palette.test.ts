import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The people palette (0.4.0, Nick 2026-12-12) read straight from index.html, so the shipped CSS is what is checked.
// WCAG 2.1: ink (text and chip edges) >= 4.5:1 on every surface; text on the vivid swatch >= 4.5:1.
const css = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function block(selector: string): Record<string, string> {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  const body = css.slice(at, css.indexOf('}', at));
  return Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
}
const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

const CATS = ['you', 'partner', 'kid1', 'kid2', 'family'] as const;
const light = block(':root');
const dark = { ...light, ...block(":root[data-theme='dark']") };
const veridian = { ...dark, ...block(":root[data-palette='veridian']") };

describe('people palette: distinct and WCAG AA in light, dark and Veridian', () => {
  for (const [name, t] of [['light', light], ['dark', dark], ['veridian', veridian]] as const) {
    it(`${name}: ink on every surface >= 4.5:1, text on the swatch >= 4.5:1`, () => {
      for (const c of CATS) {
        for (const s of ['--hd-bg', '--hd-surface', '--hd-surface-2']) expect(ratio(t[`--hd-cat-${c}`]!, t[s]!), `${c} on ${s}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(t['--hd-cat-on']!, t[`--hd-catfill-${c}`]!), `text on ${c}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  // Nick confirmed the mapping 2026-12-12 (0.4.1): You Sage, Partner Peacock (Kaylin), Kid 1 Amethyst (Ryleigh),
  // Kid 2 Banana (Addy), Family Pumpkin.
  it('uses Nick\'s Google Calendar hues as the swatches (Sage, Peacock, Amethyst, Banana, Pumpkin)', () => {
    expect(CATS.map((c) => dark[`--hd-catfill-${c}`])).toEqual(['#33b679', '#039be5', '#9e69af', '#f6bf26', '#ef6c00']);
    expect(new Set(CATS.map((c) => light[`--hd-catfill-${c}`])).size).toBe(5);
  });
});
