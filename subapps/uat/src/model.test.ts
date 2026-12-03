import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { P2_1 } from './checklists/p2-1.ts';
import { APP_VERSION, byItem, emptyResult, filterItems, formatMeasure, latestRun, parseNumber, progress, resultId, sections, shotFile, type ItemResult } from './model.ts';

const res = (item: string, result: ItemResult['result'], extra: Partial<ItemResult> = {}): ItemResult => ({ ...emptyResult('run000000000001', 'p2-1', item), result, ...extra });

describe('model', () => {
  it('APP_VERSION matches app.json and package.json', () => {
    for (const f of ['../app.json', '../package.json']) expect(JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')).version).toBe(APP_VERSION);
  });

  it('derives one stable 15-char id per run and item', () => {
    const a = resultId('run000000000001', 'F-2');
    expect(a).toMatch(/^[a-z0-9]{15}$/);
    expect(resultId('run000000000001', 'F-2')).toBe(a);
    expect(resultId('run000000000002', 'F-2')).not.toBe(a);
    const all = new Set(P2_1.items.map((i) => resultId('run000000000001', i.id)));
    expect(all.size).toBe(P2_1.items.length);
  });

  it('counts progress and filters not-done and failed or blocked items', () => {
    const m = byItem([res('0.1', 'pass'), res('N-1', 'fail'), res('N-2', 'blocked'), res('N-3', 'na'), { ...res('N-4', 'pass'), deleted: true }, { ...res('F-1', 'pass'), run: 'other0000000000' }], 'run000000000001');
    const p = progress(P2_1, m);
    expect(p).toMatchObject({ total: P2_1.items.length, done: 4, pass: 1, fail: 1, blocked: 1, na: 1, notDone: P2_1.items.length - 4 });
    expect(filterItems(P2_1, m, 'problems').map((i) => i.id)).toEqual(['N-1', 'N-2']);
    expect(filterItems(P2_1, m, 'notdone')).toHaveLength(P2_1.items.length - 4);
    expect(filterItems(P2_1, m, 'all')).toHaveLength(P2_1.items.length);
  });

  it('counts ticked screenshots against required ones', () => {
    const m = byItem([res('F-6', 'pass', { shots: { dark: { taken: true, label: 'Today' }, light: { taken: false, label: '' } } })], 'run000000000001');
    const p = progress(P2_1, m);
    expect(p.shotsTaken).toBe(1);
    expect(p.shotsRequired).toBe(P2_1.items.reduce((n, i) => n + i.shots.length, 0));
  });

  it('groups items by section in order', () => {
    const s = sections(P2_1.items);
    expect(s[0]!.section).toBe('Before you start');
    expect(s.at(-1)!.section).toBe('UAT · Sprint P2-1 exit (Nick)');
    expect(s.reduce((n, g) => n + g.items.length, 0)).toBe(P2_1.items.length);
  });

  it('formats measurements with a median and parses phone input', () => {
    const m = { key: 'ready', label: 'Ready at', unit: 'ms', runs: 3 };
    expect(formatMeasure(m, [412, 398, 405])).toBe('Ready at: 412 / 398 / 405 ms (median 405)');
    expect(formatMeasure(m, [412, null, 398])).toBe('Ready at: 412 / – / 398 ms (median 405)');
    expect(formatMeasure(m, [])).toBe('');
    expect(formatMeasure({ ...m, runs: 1 }, [8.3])).toBe('Ready at: 8.3 ms');
    expect(parseNumber(' 8,3 ')).toBe(8.3);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
  });

  it('names files after the checklist and item', () => {
    const f2 = P2_1.items.find((i) => i.id === 'F-2')!;
    const f3 = P2_1.items.find((i) => i.id === 'F-3')!;
    expect(shotFile(P2_1, f2, f2.shots[0]!)).toBe('P2-1_F-2.png');
    expect(f3.shots.map((s) => shotFile(P2_1, f3, s))).toEqual(['P2-1_F-3_rec.mp4', 'P2-1_F-3_server.png']);
  });

  it('takes the newest run of a checklist', () => {
    const runs = [
      { id: 'a', checklist: 'p2-1', build: '', started_at: '2026-12-03T09:00:00Z' },
      { id: 'b', checklist: 'p2-1', build: '', started_at: '2026-12-03T10:00:00Z' },
      { id: 'c', checklist: 'p2-2', build: '', started_at: '2026-12-03T11:00:00Z' },
      { id: 'd', checklist: 'p2-1', build: '', started_at: '2026-12-03T12:00:00Z', deleted: true },
    ];
    expect(latestRun(runs, 'p2-1')?.id).toBe('b');
    expect(latestRun(runs, 'p2-9')).toBeNull();
  });
});
