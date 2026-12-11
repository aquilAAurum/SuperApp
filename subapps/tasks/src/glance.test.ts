import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { buildGlance, publish, type GlanceData } from './glance.ts';

const TODAY = '2026-12-09';

describe('buildGlance (T-109, D18: neutral glance)', () => {
  it('carries the count, today and a deep link', () => {
    const g = buildGlance({ today: TODAY, count: 3, firstTitle: 'Change furnace filter' });
    expect(g).toMatchObject({ app_id: 'tasks', key: 'today', date: TODAY, title: 'Home Director', value: 3, unit: 'tasks', detail: 'Next: Change furnace filter', deep_link: 'superapp://tasks/today' });
  });

  it('pluralises the unit: 1 task vs many tasks', () => {
    expect(buildGlance({ today: TODAY, count: 1 }).unit).toBe('task');
    expect(buildGlance({ today: TODAY, count: 2 }).unit).toBe('tasks');
  });

  it('falls back to a count when there is no title and a calm line when nothing is planned', () => {
    expect(buildGlance({ today: TODAY, count: 4 }).detail).toBe('4 planned');
    const zero = buildGlance({ today: TODAY, count: 0, firstTitle: 'ignored' });
    expect(zero.value).toBe(0);
    expect(zero.unit).toBe('tasks');
    expect(zero.detail).toBe('Nothing planned today.');
  });

  it('sanitises the title (control and bidi characters) and bounds the length', () => {
    const dirty = `Fix${String.fromCharCode(0)}${String.fromCharCode(0x202e)} gate\n${'x'.repeat(300)}`;
    const g = buildGlance({ today: TODAY, count: 1, firstTitle: dirty });
    expect([...g.detail].every((ch) => ch.charCodeAt(0) >= 0x20 && ch.charCodeAt(0) !== 0x202e)).toBe(true);
    expect(g.detail.length).toBeLessThanOrEqual(120);
    expect(g.detail.startsWith('Next: Fix gate ')).toBe(true);
  });

  it('never carries serials, notes, issue text or contractor details', () => {
    const g = buildGlance({ today: TODAY, count: 2, firstTitle: 'Replace filter' });
    expect(Object.keys(g).sort()).toEqual(['app_id', 'date', 'deep_link', 'detail', 'key', 'title', 'unit', 'value']);
    expect(JSON.stringify(g)).not.toMatch(/serial|notes|issue|contractor|model/i);
  });
});

function fakeData() {
  const rows: Array<Record<string, unknown> & { id: string }> = [];
  const list = vi.fn(async () => ({ items: rows.map((r) => ({ ...r })) }));
  const create = vi.fn(async (_c: string, data: Record<string, unknown>) => {
    const record = { id: `g${rows.length + 1}`, ...data };
    rows.push(record);
    return { record };
  });
  const update = vi.fn(async (_c: string, id: string, data: Record<string, unknown>) => {
    const at = rows.findIndex((r) => r.id === id);
    rows[at] = { ...rows[at]!, ...data };
    return { record: rows[at]! };
  });
  const data: GlanceData = { list, create, update };
  return { data, rows, list, create, update };
}

describe('publish (idempotent, cached per data API)', () => {
  it('creates the glance once, listing core_glances a single time', async () => {
    const f = fakeData();
    await publish(f.data, { today: TODAY, count: 2, firstTitle: 'A' });
    expect(f.list).toHaveBeenCalledWith('core_glances', { perPage: 200 });
    expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.create.mock.calls[0]![0]).toBe('core_glances');
    expect(f.rows).toHaveLength(1);
  });

  it('skips an identical re-publish and reuses the WeakMap cache (no second list)', async () => {
    const f = fakeData();
    const input = { today: TODAY, count: 2, firstTitle: 'A' };
    await publish(f.data, input);
    await publish(f.data, input);
    await publish(f.data, { ...input });
    expect(f.list).toHaveBeenCalledTimes(1);
    expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.update).not.toHaveBeenCalled();
  });

  it('updates the existing row only when the content changed, and never creates a duplicate', async () => {
    const f = fakeData();
    await publish(f.data, { today: TODAY, count: 2, firstTitle: 'A' });
    await publish(f.data, { today: TODAY, count: 1, firstTitle: 'B' });
    expect(f.update).toHaveBeenCalledTimes(1);
    expect(f.update.mock.calls[0]![1]).toBe('g1');
    expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0]).toMatchObject({ value: 1, unit: 'task', detail: 'Next: B' });
    // The cache learned the update: the same input again is a no-op.
    await publish(f.data, { today: TODAY, count: 1, firstTitle: 'B' });
    expect(f.update).toHaveBeenCalledTimes(1);
  });

  it('adopts an existing server row instead of creating one, and a new day creates its own row', async () => {
    const f = fakeData();
    f.rows.push({ id: 'old1', ...buildGlance({ today: TODAY, count: 2, firstTitle: 'A' }) });
    await publish(f.data, { today: TODAY, count: 2, firstTitle: 'A' });
    expect(f.create).not.toHaveBeenCalled();
    expect(f.update).not.toHaveBeenCalled();
    await publish(f.data, { today: '2026-12-10', count: 0 });
    expect(f.create).toHaveBeenCalledTimes(1);
  });

  it('keeps a separate cache per data API object', async () => {
    const a = fakeData();
    const b = fakeData();
    await publish(a.data, { today: TODAY, count: 1 });
    await publish(b.data, { today: TODAY, count: 1 });
    expect(a.list).toHaveBeenCalledTimes(1);
    expect(b.list).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------- WCAG 2.1 AA contrast of the index.html tokens (HD-10)

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function tokens(selector: RegExp): Record<string, string> {
  const block = selector.exec(html)?.[1] ?? '';
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--hd-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!;
  return out;
}
const light = tokens(/:root\s*\{([^}]*)\}/);
const dark = { ...light, ...tokens(/:root\[data-theme='dark'\]\s*\{([^}]*)\}/) };

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_PAIRS: ReadonlyArray<[string, string]> = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text', 'surface-2'],
  ['muted', 'bg'],
  ['muted', 'surface'],
  ['muted', 'surface-2'],
  ['accent', 'surface'],
  ['accent', 'bg'],
  ['accent-text', 'accent-fill'],
  ['ok', 'surface'],
  ['attention', 'surface'],
  ['danger', 'surface'],
];
const UI_PAIRS: ReadonlyArray<[string, string]> = [
  ['border-control', 'bg'],
  ['border-control', 'surface'],
  ['border-control', 'surface-2'],
  ['focus', 'surface'],
  ['focus', 'bg'],
  ['attention', 'surface'],
  ['danger', 'surface'],
];

describe('Home Director tokens meet WCAG 2.1 AA (HD-10)', () => {
  it('parses the token blocks', () => {
    expect(light['border-control']).toBe('#64748b');
    expect(dark['border-control']).toBe('#64748b');
    expect(dark.bg).toBe('#0b0e14');
  });

  for (const [theme, set] of [['Light', light], ['Dark', dark]] as const) {
    for (const [fg, bg] of TEXT_PAIRS) {
      it(`${theme}: --hd-${fg} on --hd-${bg} is >= 4.5:1`, () => {
        expect(set[fg], fg).toBeDefined();
        expect(set[bg], bg).toBeDefined();
        expect(ratio(set[fg]!, set[bg]!)).toBeGreaterThanOrEqual(4.5);
      });
    }
    for (const [fg, bg] of UI_PAIRS) {
      it(`${theme}: UI colour --hd-${fg} against --hd-${bg} is >= 3:1`, () => {
        expect(ratio(set[fg]!, set[bg]!)).toBeGreaterThanOrEqual(3);
      });
    }
  }
});
