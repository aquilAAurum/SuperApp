import { describe, expect, it } from 'vitest';
import type { BusEvent } from '@superapp/sdk';
import { sentKey, splitUpcTag, unsentRecipes } from './bridge.ts';
import { coreRecipeFoods, HANDLED_MAX, ingestGroceries, ingestMenu, legacyExportPayloads, RECIPE_BOOK_LABEL, rememberHandled, TOPIC_GROCERIES_SEND, TOPIC_MENU_SEND, transferKey } from './bridge.ts';
import { normalizeUpc, upcFromRef, upcOf, withUpc } from './plan.ts';
import { aisleFor, cleanSearchName, copyWeek, formatIngredient, GROCERY_STORES, storeSearchUrl,groceriesForWeek, groupByAisle, mergeIntoList, parseIngredient, plannedKcal, weekDays, weekStart, type PlanItem, type Recipe } from './plan.ts';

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

describe('grocery store search links (T-91)', () => {
  it("lists Target and Shaw's", () => {
    expect(GROCERY_STORES).toEqual([
      { id: 'target', label: 'Target' },
      { id: 'shaws', label: "Shaw's" },
    ]);
  });

  it('uses the fixed https templates with the encoded name', () => {
    expect(storeSearchUrl('target', 'milk')).toBe('https://www.target.com/s?searchTerm=milk');
    expect(storeSearchUrl('shaws', 'milk')).toBe('https://www.shaws.com/shop/search-results.html?q=milk');
  });

  it('encodes spaces, ampersands, quotes, hash, plus, accents and emoji', () => {
    expect(storeSearchUrl('target', 'honeycrisp apples & pears')).toBe('https://www.target.com/s?searchTerm=honeycrisp%20apples%20%26%20pears');
    const odd = `"ben's" #1 c++ café 🍎`;
    expect(storeSearchUrl('shaws', odd)).toBe('https://www.shaws.com/shop/search-results.html?q=' + encodeURIComponent(odd));
    expect(storeSearchUrl('target', 'a#b+c')).toContain('a%23b%2Bc');
    expect(storeSearchUrl('target', 'café')).toContain('caf%C3%A9');
  });

  it('strips control characters and collapses whitespace', () => {
    expect(storeSearchUrl('target', '  oat\u0000\u0007milk \n\t  1%  ')).toBe('https://www.target.com/s?searchTerm=oat%20milk%201%25');
    expect(storeSearchUrl('shaws', 'a\u0000b')).toBe('https://www.shaws.com/shop/search-results.html?q=a%20b');
  });

  it('is null for empty or whitespace-only names', () => {
    expect(storeSearchUrl('target', '')).toBeNull();
    expect(storeSearchUrl('shaws', '  \n\t\u0000 ')).toBeNull();
  });

  it('caps the name at 100 characters', () => {
    expect(storeSearchUrl('target', 'x'.repeat(150))).toBe('https://www.target.com/s?searchTerm=' + 'x'.repeat(100));
    expect(cleanSearchName('y'.repeat(99) + ' zzz')).toBe('y'.repeat(99));
  });

  it('carries only the name: no quantity, unit, aisle or health data', () => {
    const g = { name: 'honeycrisp apples', qty: 2, unit: 'lb', aisle: 'Produce', source: 'Chicken stir fry', note: '1200 kcal' };
    for (const store of ['target', 'shaws'] as const) {
      const u = storeSearchUrl(store, g.name)!;
      expect(u).toMatch(/^https:\/\//);
      const term = u.slice(u.indexOf('=') + 1);
      expect(decodeURIComponent(term)).toBe('honeycrisp apples');
      for (const leak of ['2 ', ' lb', 'Produce', 'stir', 'kcal']) expect(decodeURIComponent(term)).not.toContain(leak);
    }
  });
});

describe('Recipe Book bridge (RB-7, RB-8, T-101)', () => {
  const ev = (topic: string, transferId: string, payload: Record<string, unknown>, sourceApp = 'recipes'): BusEvent => ({ id: `e-${transferId}`, topic, transferId, sourceApp, payload, createdAt: '2026-12-09T00:00:00Z' });

  it('lists saved core recipes as Recipe Book foods and skips deleted or odd rows', () => {
    const foods = coreRecipeFoods([
      { recipe_id: 'r2', title: 'Zucchini soup', nutrition: { kcal: 180.4, carb_g: 20 }, ingredients: [{ name: 'zucchini' }] },
      { recipe_id: 'r1', title: 'Apple pie', favorite: true },
      { recipe_id: 'r3', title: 'Gone', deleted: true },
      { recipe_id: 'r4' },
      null,
      'x',
    ]);
    expect(foods.map((f) => f.name)).toEqual(['Apple pie', 'Zucchini soup']);
    expect(foods[1]).toMatchObject({ ref: 'c:r2', brand: RECIPE_BOOK_LABEL, source: 'recipe', kcal: 180, carbs_g: 20, ingredients: ['zucchini'] });
    expect(foods[0]!.favorite).toBe(true);
  });

  it('ingests a menu once per transferId, validating the payload', () => {
    const e = ev(TOPIC_MENU_SEND, 't1', { targetDate: '2026-12-10', meal: 'lunch', items: [{ recipeId: 'r1', name: 'Soup', servings: 2, nutrition: { kcal: 100 } }, { recipeId: '', name: 'bad', servings: 1 }, { recipeId: 'r2', name: 'Neg', servings: -1 }] });
    const first = ingestMenu(e, [], [])!;
    expect(first.count).toBe(1);
    expect(first.rows[0]).toMatchObject({ date: '2026-12-10', meal: 'lunch', name: 'Soup', servings: 2, food_ref: 'c:r1', kcal: 100, transfer_id: 'recipes.menu.send|t1' });
    expect(ingestMenu(e, [first.key], [])).toBeNull();
    expect(ingestMenu(e, [], [{ ...first.rows[0]!, id: 'p1' } as PlanItem & { transfer_id: string }])).toBeNull();
    expect(ingestMenu({ ...e, sourceApp: 'other' }, [], [])).toBeNull();
    expect(ingestMenu(ev(TOPIC_MENU_SEND, 't2', { targetDate: '2026-02-31', items: [] }), [], [])!.count).toBe(0);
  });

  it('ingests groceries once per transferId and merges repeats', () => {
    const e = ev(TOPIC_GROCERIES_SEND, 'g1', { sourceLabel: 'Sunday', items: [{ name: 'Milk', qty: 1, unit: 'l' }, { name: 'milk', qty: 2, unit: 'l' }, { name: '', qty: 1 }] });
    const res = ingestGroceries(e, [], [])!;
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toMatchObject({ qty: 3, source: 'recipes:Sunday', transfer_id: 'recipes.groceries.send|g1' });
    expect(ingestGroceries(e, rememberHandled([], res.key), [])).toBeNull();
    // the same id on the other topic is a different event
    expect(transferKey(TOPIC_MENU_SEND, 'g1')).not.toBe(transferKey(TOPIC_GROCERIES_SEND, 'g1'));
  });

  it('1.1.1: a UPC sent by Recipe Book (`;upc:` tag on the name) rides on the row, so store links search that product', () => {
    const e = ev(TOPIC_GROCERIES_SEND, 'g2', {
      sourceLabel: 'Cookout',
      items: [
        { name: 'Greek Yogurt, Strawberry;upc:0818290011565', qty: 12 },
        { name: 'greek yogurt, strawberry', qty: 2 },
        { name: 'Paper plates;upc:12', qty: 1 },
        { name: 'milk', qty: 2, unit: 'cup' },
      ],
    });
    const rows = ingestGroceries(e, [], [])!.rows;
    expect(rows.map((r) => [r.name, r.qty, r.source])).toEqual([
      ['Greek Yogurt, Strawberry', 14, 'recipes:Cookout;upc:818290011565'],
      ['Paper plates;upc:12', 1, 'recipes:Cookout'],
      ['milk', 2, 'recipes:Cookout'],
    ]);
    expect(upcOf(rows[0]!)).toBe('818290011565');
    expect(storeSearchUrl('target', rows[0]!.name, upcOf(rows[0]!))).toBe('https://www.target.com/s?searchTerm=818290011565');
    // A long event name is cut so the UPC always fits the 40-character `source`.
    // The tag is cut before the 80-character name limit, so a long name keeps its UPC.
    expect(splitUpcTag(`${'x'.repeat(150)};upc:072250011372`)).toEqual({ name: 'x'.repeat(80), upc: '072250011372' });
    expect(splitUpcTag(42)).toEqual({ name: '', upc: null });
    const long = ingestGroceries(ev(TOPIC_GROCERIES_SEND, 'g3', { sourceLabel: 'Family reunion at the lake house 2027', items: [{ name: 'Rolls;upc:072250011372' }] }), [], [])!.rows[0]!;
    expect(long.source!.length).toBeLessThanOrEqual(40);
    expect(upcOf(long)).toBe('072250011372');
    // Rows EatWell 1.1.0's removed event planner wrote still read their UPC.
    expect(upcOf({ source: 'ev:Cookout;upc:072250011372' })).toBe('072250011372');
  });

  it('remembers at most HANDLED_MAX ids without repeats', () => {
    let hs: string[] = [];
    for (let i = 0; i < HANDLED_MAX + 5; i++) hs = rememberHandled(hs, `k${i}`);
    hs = rememberHandled(hs, `k${HANDLED_MAX + 4}`);
    expect(hs).toHaveLength(HANDLED_MAX);
    expect(hs.at(-1)).toBe(`k${HANDLED_MAX + 4}`);
    expect(hs).not.toContain('k0');
  });

  it('exports legacy recipes in deterministic payloads', () => {
    const r = { id: 'a1', name: 'Chili', ingredients: [{ name: 'beans', qty: 2 }], kcal: 300 } as Recipe;
    const out = legacyExportPayloads([r, { ...r, id: 'a2', deleted: true } as Recipe]);
    expect(out).toHaveLength(1);
    expect(out[0]!.transferId).toMatch(/^legacy-00-a1-[a-z0-9]+$/);
    expect(out[0]!.transferId.length).toBeLessThanOrEqual(64);
    expect(legacyExportPayloads([r])).toEqual(out);
    // An edited recipe is a new transfer, not a duplicate the bus would drop.
    expect(legacyExportPayloads([{ ...r, kcal: 310 }])[0]!.transferId).not.toBe(out[0]!.transferId);
  });

  it('EW-16: the export is lossless (full notes, every ingredient line, all seven nutrients)', () => {
    const notes = 'n'.repeat(5000);
    const ingredients = Array.from({ length: 100 }, (_, i) => ({ name: `item ${i}`, qty: i + 1, unit: 'g' }));
    const r = { id: 'a1', version: 3, name: 'Big pot', yield_servings: 8, notes, ingredients, favorite: true, kcal: 400, protein_g: 30, carbs_g: 40, fat_g: 12, fiber_g: 9, sugar_g: 6, sodium_mg: 820 } as Recipe;
    const [p] = legacyExportPayloads([r]);
    expect(p!.payload.items).toEqual([{ id: 'a1', name: 'Big pot', favorite: true, yield_servings: 8, notes, ingredients, kcal: 400, protein_g: 30, carbs_g: 40, fat_g: 12, fiber_g: 9, sugar_g: 6, sodium_mg: 820 }]);
    // Under the server's 16 KB event payload cap even at the schema's limits.
    expect(JSON.stringify(p!.payload).length).toBeLessThan(16_000);
  });

  it('EW-16: only recipes not yet sent in their current version are sent automatically', () => {
    const a = { id: 'a1', version: 1, name: 'Chili' } as Recipe;
    const b = { id: 'b2', version: 2, name: 'Soup' } as Recipe;
    const gone = { id: 'c3', version: 1, name: 'Old', deleted: true } as Recipe;
    expect(unsentRecipes([a, b, gone], []).map((r) => r.id)).toEqual(['a1', 'b2']);
    expect(unsentRecipes([a, b], [sentKey(a), sentKey(b)])).toEqual([]);
    expect(unsentRecipes([a, { ...b, version: 3 }], [sentKey(a), sentKey(b)]).map((r) => r.id)).toEqual(['b2']);
    expect(sentKey({ id: 'x' })).toBe('x@0');
  });
});

describe('EW-14 grocery UPCs', () => {
  it('normalizes barcodes to what stores index (EAN-13 with a leading 0 → UPC-A)', () => {
    expect(normalizeUpc('0818290011565')).toBe('818290011565');
    expect(normalizeUpc('0 81829-00115 65')).toBe('818290011565');
    expect(normalizeUpc('818290011565')).toBe('818290011565');
    expect(normalizeUpc('4006381333931')).toBe('4006381333931');
    expect(normalizeUpc('12345670')).toBe('12345670');
    expect(normalizeUpc('1234567')).toBeNull();
    expect(normalizeUpc('abc123456789')).toBeNull();
    expect(normalizeUpc(undefined)).toBeNull();
  });

  it('carries the UPC in source within 40 characters and reads it back', () => {
    expect(withUpc('manual', '0818290011565')).toBe('manual;upc:818290011565');
    expect(upcOf({ source: 'manual;upc:818290011565' })).toBe('818290011565');
    expect(withUpc(undefined, '818290011565')).toBe('upc:818290011565');
    expect(withUpc('manual;upc:111111111111', '222222222222')).toBe('manual;upc:222222222222');
    expect(withUpc('manual', null)).toBe('manual');
    const long = withUpc('ev:A very long event name for the whole family', '4006381333931');
    expect(long.length).toBeLessThanOrEqual(40);
    expect(upcOf({ source: long })).toBe('4006381333931');
    expect(upcOf({ source: 'plan:2026-12-07' })).toBeNull();
    expect(upcOf({})).toBeNull();
    expect(upcFromRef('off:0818290011565')).toBe('818290011565');
    expect(upcFromRef('b:egg')).toBeNull();
  });

  it('store links search the UPC when known, else the name', () => {
    expect(storeSearchUrl('target', 'Greek Yogurt, Strawberry', '0818290011565')).toBe('https://www.target.com/s?searchTerm=818290011565');
    expect(storeSearchUrl('shaws', 'Greek Yogurt, Strawberry', '818290011565')).toBe('https://www.shaws.com/shop/search-results.html?q=818290011565');
    expect(storeSearchUrl('shaws', '', '818290011565')).toBe('https://www.shaws.com/shop/search-results.html?q=818290011565');
    expect(storeSearchUrl('target', 'milk', 'not-a-upc')).toBe('https://www.target.com/s?searchTerm=milk');
    expect(storeSearchUrl('target', 'milk', null)).toBe('https://www.target.com/s?searchTerm=milk');
  });
});
