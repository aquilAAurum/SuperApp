import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Calendar context colours (0.12.0) and the Veridian tokens, read from the shipped index.html.
const css = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function vars(selector: string, from = 0): Record<string, string> {
  const at = css.indexOf(`${selector} {`, from);
  expect(at, selector).toBeGreaterThan(-1);
  const body = css.slice(at, css.indexOf('}', at));
  return Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
}
const all = (selector: string) => {
  let out: Record<string, string> = {};
  for (let i = css.indexOf(`${selector} {`); i >= 0; i = css.indexOf(`${selector} {`, i + 1)) out = { ...out, ...vars(selector, i) };
  return out;
};
const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

const light = all(':root');
const dark = { ...light, ...all(":root[data-theme='dark']") };
const veridian = { ...dark, ...all(":root[data-palette='veridian']") };
const KEYS = ['work', 'personal', 'family', 'events'] as const;

describe('calendar context colours and Veridian tokens', () => {
  for (const [name, t] of [['light', light], ['dark', dark], ['veridian', veridian]] as const) {
    it(`${name}: context ink >= 4.5:1 on --bg and --surface; text on the swatch >= 4.5:1; body text and accent pass`, () => {
      for (const k of KEYS) {
        for (const s of ['--bg', '--surface']) expect(ratio(t[`--life-${k}`]!, t[s]!), `${k} on ${s}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(t[`--lifeon-${k}`]!, t[`--lifefill-${k}`]!), `text on ${k}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const s of ['--bg', '--surface']) {
        expect(ratio(t['--text']!, t[s]!)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(t['--muted']!, t[s]!)).toBeGreaterThanOrEqual(4.5);
      }
      expect(ratio(t['--accent-text']!, t['--accent']!)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('Veridian swaps the neutrals to the shell\'s forest-and-cream values', () => {
    expect(veridian['--bg']).toBe('#1a1e17');
    expect(veridian['--text']).toBe('#e0e0d1');
    expect(new Set(KEYS.map((k) => veridian[`--lifefill-${k}`])).size).toBe(4);
  });
});
