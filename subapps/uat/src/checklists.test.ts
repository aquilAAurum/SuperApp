import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHECKLISTS, checklistById } from './checklists/index.ts';
import { RESULTS, shotFile, shotKey } from './model.ts';

// SA-2026-013 U-1, U-2: the checklists are complete copies of the sprint test documents, and every
// item carries what Nick needs on the phone.
const doc = (p: string) => readFileSync(new URL(`../../../docs/sprints/phase-2/${p}`, import.meta.url), 'utf8');
const rowIds = (md: string, re: RegExp) => [...md.matchAll(re)].map((m) => m[1]!);

describe('checklist data', () => {
  it('has P2-1 and P2-2, newest first, with unique ids', () => {
    expect(CHECKLISTS.map((c) => c.id)).toEqual(['p2-2', 'p2-1']);
    expect(checklistById('p2-1')?.label).toBe('P2-1');
    for (const c of CHECKLISTS) {
      const ids = c.items.map((i) => i.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  for (const c of CHECKLISTS) {
    describe(c.title, () => {
      it.each(c.items.map((i) => [i.id, i] as const))('%s has id, section, title, preconditions, numbered steps, expected result, screenshot spec and severity', (_id, i) => {
        expect(i.id).toMatch(/^[A-Za-z0-9.-]{1,32}$/);
        expect(i.section.trim()).not.toBe('');
        expect(i.title.trim()).not.toBe('');
        expect(i.pre.length).toBeGreaterThan(0);
        expect(i.steps.length).toBeGreaterThan(0);
        for (const s of [...i.pre, ...i.steps]) expect(s.trim()).not.toBe('');
        expect(i.expected.trim().length).toBeGreaterThan(5);
        expect(['Critical', 'High', 'Medium', 'Low']).toContain(i.severity);
        expect(i.shots.length).toBeGreaterThan(0);
        for (const s of i.shots) expect(s.shows.trim().length).toBeGreaterThan(5);
        const keys = i.shots.map(shotKey);
        expect(new Set(keys).size).toBe(keys.length);
        for (const m of i.measures) {
          expect(m.key).toMatch(/^[a-z]+$/);
          expect(m.runs).toBeGreaterThanOrEqual(1);
          expect(['ms', 's']).toContain(m.unit);
        }
      });

      it('names screenshots <checklist>_<item>[_<suffix>].png|mp4, all different', () => {
        const files = c.items.flatMap((i) => i.shots.map((s) => shotFile(c, i, s)));
        for (const f of files) expect(f).toMatch(new RegExp(`^${c.label}_[A-Za-z0-9.-]+(_[a-z]+)?\\.(png|mp4)$`));
        expect(new Set(files).size).toBe(files.length);
      });
    });
  }

  it('P2-1 holds every D10 row: setup 0.1–0.8, Parts 1–6, the three put-back lines, and its own record rows', () => {
    const d10 = doc('p2-1/D10_QA_Test_Report.md');
    const want = rowIds(d10, /^\| ((?:0\.\d)|(?:[NF]-\d)|(?:S\d-\d)) \|/gm);
    expect(want.length).toBe(8 + 4 + 7 + 4 + 6 + 5 + 7);
    const ids = checklistById('p2-1')!.items.map((i) => i.id);
    expect(ids.filter((id) => want.includes(id))).toEqual(want);
    const zBullets = (/#### Z\. Put things back\n\n((?:- .*\n)+)/.exec(d10)?.[1] ?? '').trim().split('\n');
    expect(zBullets).toHaveLength(3);
    expect(ids.filter((id) => id.startsWith('Z-'))).toEqual(['Z-1', 'Z-2', 'Z-3']);
  });

  it('P2-2 holds every D09 §E Pixel row', () => {
    const d09 = doc('p2-2/D09_Test_Plan.md');
    const e = d09.slice(d09.indexOf('### E. Pixel rows'));
    const want = rowIds(e, /^\| (P2-2-\d+) \|/gm);
    expect(want).toEqual(['P2-2-1', 'P2-2-2', 'P2-2-3', 'P2-2-4', 'P2-2-5', 'P2-2-6', 'P2-2-7', 'P2-2-8', 'P2-2-9']);
    const ids = checklistById('p2-2')!.items.map((i) => i.id);
    expect(ids.filter((id) => want.includes(id))).toEqual(want);
    // Timed rows record numbers: K4 cold/warm and K3.
    expect(checklistById('p2-2')!.items.find((i) => i.id === 'P2-2-1')!.measures.map((m) => m.key)).toEqual(['cold', 'warm']);
  });

  it.each([
    ['p2-1', 'Sprint_P2-1_Plan.md', 'Sprint P2-1 DoD'],
    ['p2-2', 'Sprint_P2-2_Plan.md', 'Sprint P2-2 DoD'],
  ])('%s has a UAT row for every sprint exit criterion (Functionality bullets) and for Quality', (id, plan, tag) => {
    const text = doc(plan);
    const dod = text.slice(text.indexOf('## 5. Definition of Done'));
    const functionality = (/- \*\*Functionality:\*\*\n((?: {2}- .*\n)+)/.exec(dod)?.[1] ?? '').trim().split('\n');
    expect(functionality.length).toBeGreaterThanOrEqual(5);
    const uat = checklistById(id)!.items.filter((i) => i.section.startsWith('UAT'));
    for (let n = 1; n <= functionality.length; n++) expect(uat.map((i) => i.standard)).toContain(`${tag}, Functionality ${n}`);
    expect(uat.map((i) => i.standard)).toContain(`${tag}, Quality`);
    for (const i of uat) expect(i.id).toMatch(/^UAT-\d+$/);
  });

  it('result choices are PASS, FAIL, BLOCKED and N/A', () => {
    expect(RESULTS).toEqual(['pass', 'fail', 'blocked', 'na']);
  });
});
