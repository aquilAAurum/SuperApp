import { describe, expect, it } from 'vitest';
import { addDays, parseYmd, type Entry } from './model.ts';
import { eatenAt, estimateGutFlags, findSuspects, isBad, type Symptom } from './gut.ts';
import type { Recipe } from './plan.ts';

describe('gut flags (ported)', () => {
  it('rates gas, FODMAP and flare safety from ingredients', () => {
    expect(estimateGutFlags({ name: 'Black Bean Burger', ingredients: ['Black Beans', 'Onion'] })).toMatchObject({ gasRisk: 'high', fodmap: 'high', flareSafe: false });
    expect(estimateGutFlags({ name: 'Baked White Fish & Rice', ingredients: ['White Fish', 'White Rice', 'Lemon', 'Olive Oil'] })).toMatchObject({ gasRisk: 'low', fodmap: 'low', flareSafe: true });
    expect(estimateGutFlags({ name: 'Toast', ingredients: ['Sourdough Bread'] }).fodmap).toBe('low');
    expect(estimateGutFlags({ name: 'Broccoli, raw' }).flareSafe).toBe(false);
    expect(estimateGutFlags({ name: 'Chicken breast, roasted, skinless' }).flareSafe).toBe(true);
  });
});

describe('symptom ↔ trigger analysis (ported)', () => {
  const recipes: Recipe[] = [{ id: 'mac', name: 'Mac and cheese', ingredients: [{ name: 'pasta' }, { name: 'cheddar cheese' }, { name: 'milk' }] }];

  it('surfaces dairy when bad days follow dairy meals, using recipe ingredients', () => {
    const entries: Entry[] = [];
    const symptoms: Symptom[] = [];
    for (let i = 0; i < 14; i++) {
      const date = addDays('2026-10-01', i);
      const dairy = i % 2 === 0;
      entries.push(dairy ? { id: `e${i}`, date, meal: 'lunch', name: 'Mac and cheese', food_ref: 'r:mac', kcal: 600 } : { id: `e${i}`, date, meal: 'lunch', name: 'Chicken & rice', kcal: 500 });
      // Check-in the next morning.
      const at = new Date(parseYmd(addDays(date, 1)).getTime() + 9 * 3600_000).toISOString();
      symptoms.push({ id: `s${i}`, date: addDays(date, 1), at, overall: dairy ? 7 : 2 });
    }
    const { suspects } = findSuspects(entries, symptoms, recipes);
    const labels = suspects.map((s) => s.label);
    expect(labels).toContain('Dairy');
    expect(labels).toContain('Lactose');
    expect(labels).not.toContain('Chicken & rice');
    expect(suspects.find((s) => s.label === 'Dairy')!.exposedBad).toBeGreaterThanOrEqual(6);
  });

  it('needs at least 5 check-ins and ignores deleted ones', () => {
    expect(findSuspects([], [], []).suspects).toEqual([]);
    const s = Array.from({ length: 6 }, (_, i): Symptom => ({ id: `s${i}`, date: '2026-10-01', at: '2026-10-01T09:00:00Z', overall: 1, deleted: i > 0 }));
    expect(findSuspects([], s, []).checkins).toBe(1);
  });

  it('times meals by when they were logged, else by the meal', () => {
    expect(eatenAt({ date: '2026-10-01', meal: 'dinner', logged_at: '2026-10-01T20:15:00.000Z' })).toBe(Date.parse('2026-10-01T20:15:00.000Z'));
    expect(eatenAt({ date: '2026-10-01', meal: 'dinner' })).toBe(parseYmd('2026-10-01').getTime() + 18.5 * 3600_000);
  });

  it('counts a check-in as bad from the overall score or any severe symptom', () => {
    expect(isBad({ overall: 5 })).toBe(true);
    expect(isBad({ overall: 2, scores: { pain: 6 } })).toBe(true);
    expect(isBad({ overall: 4, scores: { gas: 5 } })).toBe(false);
  });
});
