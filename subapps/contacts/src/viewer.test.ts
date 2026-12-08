import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The viewer is vendored from Supra---Contacts src/viewer/ (its source of truth). A change here
// without the same change there fails this test: update Supra---Contacts first, copy, then re-pin.
// Re-pinned for Discovery Graph v2 (P2-5 S3, P25-C6): the v2 block is opt-in (`opts.v2`), the export path is unchanged.
const PINNED = {
  'graph-viewer.js': '08d293b66bdd5c809e1d6427cfc27752303853a73531532a7626828d9385963e',
  'graph-viewer.css': '43a65652543e73bf3fdd9a6d9141c132ef7e72d3b1440c3b8841cd3a9bbf0626',
};

const read = (f: string) => readFileSync(new URL(`./viewer/${f}`, import.meta.url), 'utf8');

describe('vendored graph viewer', () => {
  for (const [file, sha] of Object.entries(PINNED)) {
    it(`${file} matches the Supra---Contacts copy`, () => {
      const got = createHash('sha256').update(readFileSync(new URL(`./viewer/${file}`, import.meta.url))).digest('hex');
      expect(got).toBe(sha);
    });
  }
  it('uses no HTML-string sinks, network or dynamic code (subapp CSP rules)', () => {
    const src = read('graph-viewer.js');
    for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function', 'fetch(', 'XMLHttpRequest', 'WebSocket', 'alert(']) expect(src).not.toContain(banned);
  });
});

describe('P25-C6 Discovery Graph v2 viewer contract', () => {
  const js = read('graph-viewer.js');
  const css = read('graph-viewer.css');
  const v2css = css.slice(css.indexOf('Discovery Graph v2'));

  it('has the hub toggle, trusted-only switch, focus radios, Reset, list view and Legend with the exact labels', () => {
    for (const s of ['Hide catch-all hubs (LinkedIn, Baypath)', 'Show only trusted bridges', 'Show as list', 'Reset', 'Legend', '"switch"', '"radiogroup"', '"radio"', 'hubs', 'hidden']) expect(js).toContain(s);
    for (const w of ['Organization', 'Role', 'Project', 'Event', 'School', 'Person', 'Inner', 'Acolyte']) expect(js).toContain(`"${w}"`);
    expect(js).toContain('"On"');
    expect(js).toContain('"Off"');
  });

  it('draws hubs as rounded squares, Inner as a double ring and Acolyte as a dashed ring with a star', () => {
    expect(js).toMatch(/roundRect/);
    expect(js).toMatch(/for \(const d of \[3, 6\]\)/); // double ring
    expect(js).toContain('setLineDash([3, 3])'); // dashed Acolyte ring
    expect(js).toContain('STAR');
    expect(js).toContain('setLineDash(key & 2 ? [] : [4, 3])'); // hub edges solid, person-to-person dashed
  });

  it('has the non-modal drawer, inline link flow wired to the host, Open card and canvas keyboard parity', () => {
    for (const s of ['+ Link person / org / project here', 'Open card', 'Add link', '"Selected: "', 'Pick someone to link.', '+ Create "', 'aria-activedescendant', 'tabIndex = 0', 'network graph', 'onAddLink']) expect(js).toContain(s);
    for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '"Escape"', '"l"']) expect(js).toContain(k);
    expect(js).not.toContain('aria-modal');
  });

  it('computes a static layout and no continuous animation under prefers-reduced-motion', () => {
    expect(js).toContain('prefers-reduced-motion: reduce');
    expect(js).toMatch(/if \(reduce\) alpha = 0/);
    expect(js).toMatch(/const reheat = .*if \(reduce\)/);
  });

  it('uses only the existing Contacts tokens and no hex literals in the new CSS', () => {
    expect(v2css.length).toBeGreaterThan(500);
    expect(v2css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    const used = new Set([...v2css.matchAll(/var\(--([a-z-]+)/g)].map((x) => x[1]));
    const allowed = new Set(['bg', 'surface', 'text', 'muted', 'border', 'accent', 'accent-text', 'danger', 'warning', 'success', 'focus', 'tap', 'r']);
    expect([...used].filter((t) => !allowed.has(t!))).toEqual([]);
    expect(v2css).toContain('var(--tap)');
    expect(v2css).toContain('prefers-reduced-motion: reduce');
  });
});
