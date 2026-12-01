import { describe, expect, it } from 'vitest';
import { emptyRaw } from './model.ts';
import { ImportError, importId, planImport, summary } from './importer.ts';

const food = (name: string, calories: number, extra: Record<string, unknown> = {}) => ({ name, portion: '1 cup', nutrients: { calories, protein: 10, carbs: 20, fat: 5, fiber: 2, sodium: 100 }, ...extra });

const backup = {
  version: 1,
  profile: { avoid: ['dairy', 'onion', 'not-a-trigger'], sex: 'male', birthYear: 1988, heightCm: 180, activity: 'active', targetWeightKg: 80, goal: 'lose', units: 'imperial', macroSplit: { protein: 30, carbs: 40, fat: 30 }, waterGoalMl: 2500, gutHealthMode: true, healthWrite: false },
  logs: [
    { id: 'l1', date: '2026-11-20', timestamp: Date.UTC(2026, 10, 20, 13), mealType: 'Lunch', servings: 2, food: food('Chili', 300), source: 'search' },
    { id: 'l2', date: '2026-11-21', timestamp: Date.UTC(2026, 10, 21, 8), mealType: 'Breakfast', servings: 1, food: food('Oats', 150), source: 'search' },
    { id: 'bad', date: 'yesterday', mealType: 'Lunch', servings: 1, food: food('x', 1) },
    { id: 'evil', date: '2026-11-21', mealType: 'Lunch', servings: 1e9, food: food('Huge', 100) },
  ],
  plan: [{ id: 'p1', date: '2026-11-24', mealType: 'Dinner', servings: 3, food: food('Stir-fry', 520), recipeId: 'r1' }],
  weights: [
    { id: 'w1', date: '2026-11-20', kg: 90.4, source: 'manual' },
    { id: 'w2', date: '2026-11-20', kg: 90.1, source: 'manual' },
    { id: 'w3', date: '2026-11-22', kg: 89.8, source: 'health' },
  ],
  customRecipes: [
    { id: 'r1', name: 'Stir-fry', portion: '1 serving', nutrients: { calories: 520, protein: 40, carbs: 50, fat: 15 }, yield: 4, components: [{ food: { name: 'brown rice' }, amount: 2, unit: 'cup', servings: 1 }], favorite: true },
    { id: 'r2', name: 'Salad', nutrients: { calories: 200, protein: 5, carbs: 10, fat: 15 }, ingredients: ['2 cups lettuce', '1 tbsp olive oil'] },
  ],
  favorites: [],
  shoppingChecked: [],
  pantry: [],
  water: { '2026-11-20': 1500, '2026-11-21': 0, nope: 5 },
  symptoms: [{ id: 's1', date: '2026-11-21', timestamp: Date.UTC(2026, 10, 21, 9), overall: 6, scores: { bloating: 7, gas: 99 }, bristol: 6, notes: 'after pizza' }, { id: 's2' }],
  health: { source: 'none', days: {} },
};

describe('backup import', () => {
  it('maps the old app data onto eatwell records', () => {
    const p = planImport(JSON.stringify(backup), emptyRaw());
    expect(p.entries).toHaveLength(2);
    expect(p.entries[0]).toMatchObject({ date: '2026-11-20', meal: 'lunch', name: 'Chili', servings: 2, kcal: 600, protein_g: 20, sodium_mg: 200, serving_label: '1 cup', logged_at: '2026-11-20T13:00:00.000Z' });
    expect(p.weights.map((w) => [w.date, w.kg])).toEqual([['2026-11-20', 90.1], ['2026-11-22', 89.8]]);
    expect(p.water).toEqual([{ id: importId('water', '2026-11-20'), date: '2026-11-20', ml: 1500 }]);
    expect(p.recipes[0]).toMatchObject({ name: 'Stir-fry', yield_servings: 4, kcal: 520, favorite: true, ingredients: [{ name: 'brown rice', qty: 2, unit: 'cup' }] });
    expect(p.recipes[1]!.ingredients).toEqual([{ qty: 2, unit: 'cup', name: 'lettuce' }, { qty: 1, unit: 'tbsp', name: 'olive oil' }]);
    expect(p.plan[0]).toMatchObject({ date: '2026-11-24', meal: 'dinner', servings: 3, kcal: 520, recipe_id: p.recipes[0]!.id });
    expect(p.settings).toMatchObject({ sex: 'male', birth_year: 1988, height_cm: 180, activity: 'very', goal_kg: 80, rate_kg_week: -0.5, units: 'imperial', water_goal_ml: 2500, gentle_mode: true, hc_write: false, protein_pct: 30 });
    expect(p.symptoms).toEqual([{ id: importId('symptom', 's1'), date: '2026-11-21', at: '2026-11-21T09:00:00.000Z', overall: 6, scores: { bloating: 7 }, bristol: 6, notes: 'after pizza' }]);
    expect(p.avoid).toEqual(['dairy', 'onion']);
    expect(p.settings?.avoid).toEqual(['dairy', 'onion']);
    expect(summary(p)).toBe('2 diary entries, 2 weights, 1 day of water, 2 recipes, 1 planned meal, 1 gut check-in');
  });

  it('is idempotent: a second import of the same file skips everything', () => {
    const first = planImport(JSON.stringify(backup), emptyRaw());
    const raw = { ...emptyRaw(), entries: first.entries, weights: first.weights, water: first.water, recipes: first.recipes, plan: first.plan, symptoms: first.symptoms, settings: [{ id: 's', ...first.settings }] };
    const again = planImport(JSON.stringify(backup), raw);
    expect(summary(again)).toBe('nothing new');
    expect(again.skipped).toBe(9);
    expect(again.settings).toBeNull();
  });

  it('never overwrites existing settings or an existing weight for the day', () => {
    const raw = { ...emptyRaw(), settings: [{ id: 's', sex: 'female' as const, units: 'metric' as const }], weights: [{ id: 'x', date: '2026-11-20', kg: 70 }] };
    const p = planImport(JSON.stringify(backup), raw);
    expect(p.settings?.sex).toBeUndefined();
    expect(p.settings?.units).toBeUndefined();
    expect(p.weights.map((w) => w.date)).toEqual(['2026-11-22']);
  });

  it('rejects files that are not backups', () => {
    expect(() => planImport('not json', emptyRaw())).toThrow(ImportError);
    expect(() => planImport('{"version":2,"logs":[]}', emptyRaw())).toThrow(/isn't an EatWell backup/);
  });

  it('makes PocketBase-format ids', () => {
    for (const id of ['l1', 'a much longer id with spaces and ünïcode', '']) expect(importId('entry', id)).toMatch(/^[a-z0-9]{15}$/);
    expect(importId('entry', 'l1')).not.toBe(importId('plan', 'l1'));
  });
});
