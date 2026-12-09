import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const lib = require('../../pb_hooks/lib/nutrition-day-core.js') as {
  projectDay(date: string, entries: unknown[], weights: unknown[], settings: unknown, year: number): Record<string, unknown> | null;
  weightOn(weights: unknown[], date: string): number | null;
  budgetKcal(settings: unknown, kg: number | null, year: number): number;
  projectedId(hash: (s: string) => string, owner: string, key: string): string;
  FIELDS: string[];
};
const md5 = (s: string) => createHash('md5').update(s).digest('hex');

const entries = [
  { kcal: 400, protein_g: 20, carbs_g: 55, meal: 'breakfast', name: 'Secret oatmeal with note', notes: 'felt bloated' },
  { kcal: 650.4, protein_g: 40.25, carbs_g: 70, meal: 'lunch' },
  { kcal: 300, protein_g: 10, carbs_g: 30, meal: 'lunch' },
  { kcal: 999, protein_g: 99, carbs_g: 99, meal: 'dinner', deleted: true },
];

describe('core_nutrition_day projection (ST-12, T-106b)', () => {
  it('sums numeric totals, counts distinct meals, ignores deleted rows', () => {
    const row = lib.projectDay('2026-12-01', entries, [{ date: '2026-12-01', kg: 78.4 }], { goal_kg: 72, budget_override: 2400 }, 2026);
    expect(row).toEqual({ date: '2026-12-01', intake_kcal: 1350, budget_kcal: 2400, protein_g: 70.3, carbs_g: 155, logged_meals: 2, weight_kg: 78.4, goal_weight_kg: 72 });
  });

  it('carries numbers only: no meal names, notes or symptom text', () => {
    const row = lib.projectDay('2026-12-01', entries, [], null, 2026)!;
    expect(Object.keys(row).sort()).toEqual([...lib.FIELDS].sort());
    for (const v of Object.values(row)) expect(typeof v === 'number' || v === null || /^\d{4}-\d{2}-\d{2}$/.test(String(v))).toBe(true);
    expect(JSON.stringify(row)).not.toMatch(/oatmeal|bloated|breakfast/);
  });

  it('uses the latest weight on or before the day and leaves it null when none exists', () => {
    const weights = [
      { date: '2026-11-20', kg: 80 },
      { date: '2026-11-28', kg: 79.2 },
      { date: '2026-12-03', kg: 78 },
      { date: '2026-11-29', kg: 70, deleted: true },
    ];
    expect(lib.weightOn(weights, '2026-12-01')).toBe(79.2);
    expect(lib.weightOn(weights, '2026-11-01')).toBeNull();
    expect(lib.projectDay('2026-12-01', entries, [], null, 2026)).toMatchObject({ weight_kg: null, goal_weight_kg: null });
  });

  it('returns null (projection removed) for a day with no live entries and no weigh-in', () => {
    expect(lib.projectDay('2026-12-01', [], [], null, 2026)).toBeNull();
    expect(lib.projectDay('2026-12-01', [{ kcal: 5, deleted: true }], [{ date: '2026-11-30', kg: 80 }], null, 2026)).toBeNull();
    expect(lib.projectDay('2026-12-01', [], [{ date: '2026-12-01', kg: 80 }], null, 2026)).toMatchObject({ intake_kcal: 0, weight_kg: 80 });
    expect(lib.projectDay('not-a-date', entries, [], null, 2026)).toBeNull();
  });

  it('computes the budget like EatWell: override, else Mifflin-St Jeor with goal and floor, else 2000', () => {
    expect(lib.budgetKcal({ budget_override: 2100 }, 80, 2026)).toBe(2100);
    expect(lib.budgetKcal(null, null, 2026)).toBe(2000);
    // male 85 kg, 178 cm, born 1990 (age 36): bmr 1787.5 * 1.375 + (-0.5 kg/wk * 7700 / 7)
    const s = { sex: 'male', height_cm: 178, birth_year: 1990, activity: 'light', rate_kg_week: -0.5 };
    expect(lib.budgetKcal(s, 85, 2026)).toBe(Math.round(1787.5 * 1.375 - 550));
    expect(lib.budgetKcal({ ...s, rate_kg_week: -1.5 }, 50, 2026)).toBe(1500); // floor
  });

  it('builds a deterministic 15-char a-z0-9 id per owner and day', () => {
    const a = lib.projectedId(md5, 'owner1', 'nutrition:2026-12-01');
    expect(a).toMatch(/^[a-z0-9]{15}$/);
    expect(lib.projectedId(md5, 'owner1', 'nutrition:2026-12-01')).toBe(a);
    expect(lib.projectedId(md5, 'owner2', 'nutrition:2026-12-01')).not.toBe(a);
  });
});
