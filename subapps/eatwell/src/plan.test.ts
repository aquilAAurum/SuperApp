import { describe, expect, it } from 'vitest';
import { aisleFor, copyWeek, formatIngredient, groceriesForWeek, groupByAisle, mergeIntoList, parseIngredient, plannedKcal, weekDays, weekStart, type PlanItem, type Recipe } from './plan.ts';

describe('weeks', () => {
  it('start on Monday', () => {
    expect(weekStart('2026-11-28')).toBe('2026-11-23'); // Saturday
    expect(weekStart('2026-11-23')).toBe('2026-11-23');
    expect(weekStart('2026-11-29')).toBe('2026-11-23'); // Sunday
    expect(weekDays('2026-12-28').at(-1)).toBe('2027-01-03');
  });
});

describe('ingredient lines', () => {
  it.each([
    ['2 cups brown rice', { qty: 2, unit: 'cup', name: 'brown rice' }],
    ['1 1/2 lbs ground beef', { qty: 1.5, unit: 'lb', name: 'ground beef' }],
    ['½ cup milk', { qty: 0.5, unit: 'cup', name: 'milk' }],
    ['1½ tbsp. olive oil', { qty: 1.5, unit: 'tbsp', name: 'olive oil' }],
    ['3 eggs', { qty: 3, name: 'eggs' }],
    ['2-3 cloves of garlic', { qty: 3, unit: 'clove', name: 'garlic' }],
    ['- salt and pepper', { name: 'salt and pepper' }],
    ['1 can black beans', { qty: 1, unit: 'can', name: 'black beans' }],
    ['2 3 apples', { qty: 2, name: '3 apples' }],
    ['400 g chicken thighs', { qty: 400, unit: 'g', name: 'chicken thighs' }],
    ['1 cup', { qty: 1, name: 'cup' }],
  ])('%s', (line, want) => expect(parseIngredient(line)).toEqual(want));

  it('ignores blank lines and formats back', () => {
    expect(parseIngredient('   ')).toBeNull();
    expect(formatIngredient({ qty: 1.5, unit: 'cup', name: 'rice' })).toBe('1½ cups rice');
    expect(formatIngredient({ qty: 0.333, unit: 'cup', name: 'oil' })).toBe('⅓ cup oil');
    expect(formatIngredient({ name: 'salt' })).toBe('salt');
    expect(formatIngredient({ qty: 2, unit: 'clove', name: 'garlic' })).toBe('2 cloves garlic');
    expect(parseIngredient('1 gallon milk')).toEqual({ qty: 1, unit: 'gallon', name: 'milk' });
  });

  it('sorts items into aisles', () => {
    expect(['Bananas', 'chicken thighs', 'Greek yogurt', 'sourdough bread', 'frozen peas', 'olive oil', 'canned tomatoes', 'paper towels', 'Sparkling water'].map(aisleFor)).toEqual([
      'Produce', 'Meat & fish', 'Dairy & eggs', 'Bakery', 'Frozen', 'Pantry', 'Pantry', 'Other', 'Drinks',
    ]);
  });
});

describe('groceries from the plan', () => {
  const recipes: Recipe[] = [
    { id: 'r1', name: 'Stir-fry', yield_servings: 4, ingredients: [{ qty: 2, unit: 'cup', name: 'rice' }, { qty: 1, unit: 'lb', name: 'chicken breast' }, { name: 'soy sauce' }, { qty: 2, name: 'bell peppers' }] },
    { id: 'r2', name: 'Rice bowl', yield_servings: 2, ingredients: [{ qty: 1, unit: 'cup', name: 'rice' }, { qty: 1, name: 'bell pepper' }] },
    { id: 'gone', name: 'Old', deleted: true, ingredients: [{ name: 'x' }] },
  ];
  const plan: PlanItem[] = [
    { id: 'p1', date: '2026-11-23', meal: 'dinner', name: 'Stir-fry', recipe_id: 'r1', servings: 2, kcal: 500 },
    { id: 'p2', date: '2026-11-25', meal: 'lunch', name: 'Rice bowl', recipe_id: 'r2', servings: 2, kcal: 400 },
    { id: 'p3', date: '2026-11-25', meal: 'dinner', name: 'Banana', food_ref: 'b:banana', servings: 1, kcal: 105 },
    { id: 'p4', date: '2026-12-01', meal: 'dinner', name: 'Stir-fry', recipe_id: 'r1', servings: 4 },
    { id: 'p5', date: '2026-11-26', meal: 'dinner', name: 'Old', recipe_id: 'gone', servings: 1 },
  ];

  it('scales by servings / yield and merges singular and plural', () => {
    const g = groceriesForWeek(plan, recipes, '2026-11-23');
    expect(g).toEqual([
      { name: 'rice', unit: 'cup', qty: 2 }, // 2 × 2/4 + 1 × 2/2
      { name: 'chicken breast', unit: 'lb', qty: 0.5 },
      { name: 'soy sauce' },
      { name: 'bell peppers', qty: 2 }, // 2 × 1/2 + 1 × 1 → 2
    ]);
  });

  it('does not duplicate what is already on the list, and tops up quantities', () => {
    const needed = groceriesForWeek(plan, recipes, '2026-11-23');
    const res = mergeIntoList([{ id: 'a', name: 'Rice', unit: 'cup', qty: 1 }, { id: 'b', name: 'soy sauce' }, { id: 'c', name: 'chicken breast', unit: 'lb', checked: true }], needed);
    expect(res.bump).toEqual([{ item: expect.objectContaining({ id: 'a' }), qty: 2 }]);
    expect(res.add.map((a) => a.name)).toEqual(['chicken breast', 'bell peppers']);
    expect(res.add[0]).toMatchObject({ aisle: 'Meat & fish', checked: false });
  });

  it('groups by aisle with unchecked first', () => {
    const groups = groupByAisle([
      { id: '1', name: 'milk', checked: true },
      { id: '2', name: 'yogurt' },
      { id: '3', name: 'apples', aisle: 'Produce' },
      { id: '4', name: 'gone', deleted: true },
    ]);
    expect(groups.map((g) => [g.aisle, g.items.map((i) => i.name)])).toEqual([
      ['Produce', ['apples']],
      ['Dairy & eggs', ['yogurt', 'milk']],
    ]);
  });

  it('totals planned calories and copies a week forward', () => {
    expect(plannedKcal(plan, '2026-11-25')).toBe(905);
    const copied = copyWeek([...plan, { id: 'p6', date: '2026-11-24', meal: 'lunch', name: 'Logged', logged_entry: 'e1' }], '2026-11-23', '2026-11-30');
    expect(copied.map((c) => c.date)).toEqual(['2026-11-30', '2026-12-02', '2026-12-02', '2026-12-03', '2026-12-01']);
    expect(copied.every((c) => !('logged_entry' in c) && !('id' in c))).toBe(true);
  });
});
