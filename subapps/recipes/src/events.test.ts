import { describe, expect, it } from 'vitest';
import { legacyRecipeId, legacyRecipes } from './bridge.ts';
import { normalizeRecipe, type Recipe } from './model.ts';
import {
  boardGroups,
  coverage,
  dishLine,
  eventBlocker,
  emptyEventDraft,
  eventRecord,
  groceryPayload,
  isLowFodmap,
  isStaple,
  judge,
  matrixByGuest,
  menuPayload,
  mergeIngredients,
  normalizeEvent,
  normalizeGuest,
  normalizeItem,
  nextSortOrder,
  reorder,
  restrictionWords,
  sortEvents,
  summarize,
  suggestedServings,
  transferId,
  lineText,
  type EventItem,
  type Guest,
} from './events.ts';

const recipe = (id: string, title: string, lines: string[], yieldN = 4): Recipe =>
  normalizeRecipe({ id, title, yield_servings: yieldN, ingredients: lines.map((l) => ({ name: l })) });
const stuffing = recipe('r1', 'Herb stuffing', ['bread crumbs', 'butter', 'celery']);
const turkey = recipe('r2', 'Roast turkey', ['turkey', 'olive oil', 'thyme']);
const recipes = new Map([stuffing, turkey].map((r) => [r.id, r]));
const recipeOf = (id: string) => recipes.get(id);

const dish = (over: Partial<EventItem>): EventItem => ({ id: 'i1', event_id: 'e1', status: 'confirmed', course: 'Main', recipe_id: '', title: 'Dish', servings: null, bringing: '', manual_triggers: [], notes: '', sort_order: 0, ...over });
const guest = (name: string, avoid: string[]): Guest => ({ id: `g-${name}`, event_id: 'e1', name, person_id: '', avoid_ids: avoid });

describe('rows from the mirror', () => {
  it('normalises malformed rows without throwing', () => {
    expect(normalizeEvent(null).title).toBe('Untitled gathering');
    expect(normalizeEvent({ title: 'T', date: 'nope', headcount: 9999, status: 'x' })).toMatchObject({ date: '', headcount: null, status: 'planning' });
    expect(normalizeItem({ status: 'confirmed', course: 'Nope', manual_triggers: ['peanut', 'bogus'] })).toMatchObject({ status: 'confirmed', course: 'Other', manual_triggers: ['peanut'] });
    expect(normalizeGuest({ name: '  ', avoid_ids: 'x' })).toMatchObject({ name: 'Guest', avoid_ids: [] });
  });
});

describe('gathering form', () => {
  it('needs a name and a sane headcount, and omits empty optionals', () => {
    const d = emptyEventDraft();
    expect(eventBlocker(d)).toMatch(/name/);
    d.title = 'Thanksgiving 2026';
    expect(eventBlocker(d)).toBeNull();
    d.headcount = '0';
    expect(eventBlocker(d)).toMatch(/Headcount/);
    d.headcount = '14';
    expect(eventRecord(d)).toMatchObject({ title: 'Thanksgiving 2026', headcount: 14, status: 'planning' });
    d.headcount = '';
    expect(eventRecord(d)).not.toHaveProperty('headcount');
  });

  it('lists upcoming soonest first and past most recent first', () => {
    const mk = (id: string, date: string) => normalizeEvent({ id, title: id, date });
    const { upcoming, past } = sortEvents([mk('a', '2026-11-26'), mk('b', '2026-01-02'), mk('c', '2026-12-25'), mk('d', '2025-12-25')], '2026-06-01');
    expect(upcoming.map((e) => e.id)).toEqual(['a', 'c']);
    expect(past.map((e) => e.id)).toEqual(['b', 'd']);
  });
});

describe('Confirmed vs Maybe board', () => {
  const items = [dish({ id: 'a', course: 'Side', sort_order: 1 }), dish({ id: 'b', course: 'Side', sort_order: 0 }), dish({ id: 'c', course: 'Main' }), dish({ id: 'd', status: 'maybe', course: 'Dessert' })];

  it('groups by course in course order, per status', () => {
    expect(boardGroups(items, 'confirmed').map((g) => [g.course, g.items.map((i) => i.id)])).toEqual([['Main', ['c']], ['Side', ['b', 'a']]]);
    expect(boardGroups(items, 'maybe').map((g) => g.course)).toEqual(['Dessert']);
  });

  it('puts a promoted dish at the end of its course and swaps neighbours', () => {
    expect(nextSortOrder(items, 'confirmed', 'Side')).toBe(2);
    expect(nextSortOrder(items, 'maybe', 'Main')).toBe(0);
    expect(reorder(items, 'b', 1)).toEqual([{ id: 'b', sort_order: 1 }, { id: 'a', sort_order: 0 }]);
    expect(reorder(items, 'b', -1)).toBeNull();
  });

  it('summarises counts and planned servings against headcount', () => {
    const s = summarize([dish({ servings: 16 }), dish({ id: 'x', servings: 4, status: 'maybe' })], 20);
    expect(s).toMatchObject({ confirmed: 1, maybe: 1, planned: 16, short: 4 });
    expect(summarize([], null).short).toBeNull();
  });

  it('suggests (never forces) servings from headcount and yield', () => {
    expect(suggestedServings(turkey, 14)).toBe(16);
    expect(suggestedServings(undefined, 14)).toBeNull();
  });
});

describe('guest cautions and the conflict matrix', () => {
  const sarah = guest('Aunt Sarah', ['gluten']);
  const ben = guest('Ben', ['peanut']);

  it('flags a linked dish by the ingredient that triggers it', () => {
    const cell = judge(dish({ recipe_id: 'r1' }), sarah, stuffing);
    expect(cell.state).toBe('conflict');
    expect(cell.reasons.join(' ')).toContain('bread crumbs');
    expect(judge(dish({ recipe_id: 'r2' }), sarah, turkey).state).toBe('safe');
  });

  it('never calls an untagged idea safe; a matching own tag is a caution', () => {
    expect(judge(dish({}), sarah, undefined).state).toBe('unchecked');
    expect(judge(dish({ manual_triggers: ['gluten'] }), sarah, undefined)).toMatchObject({ state: 'caution' });
    expect(judge(dish({}), guest('Open', []), undefined).state).toBe('safe');
  });

  it('writes the per-card line worst-first and names guest, restriction and ingredient', () => {
    const line = dishLine(dish({ recipe_id: 'r1' }), [sarah, ben], recipeOf);
    expect(line.worst).toBe('conflict');
    expect(line.text).toContain('✕ Conflict');
    expect(line.details[0]).toMatch(/^Aunt Sarah \(Gluten\): bread crumbs/);
    expect(dishLine(dish({ recipe_id: 'r2' }), [sarah], recipeOf).text).toContain('Safe for all');
    expect(dishLine(dish({}), [], recipeOf).text).toBe('No guest cautions added');
  });

  it('reports a restricted guest with 0 safe Mains, counting only Confirmed dishes', () => {
    const items = [dish({ id: 'm', course: 'Main', recipe_id: 'r1' }), dish({ id: 'm2', status: 'maybe', course: 'Main', recipe_id: 'r2' })];
    const { gaps } = coverage(items, [sarah, ben], recipeOf);
    expect(gaps).toContainEqual({ guest: 'Aunt Sarah', course: 'Main', safe: 0, total: 1 });
    expect(gaps.find((g) => g.guest === 'Ben')).toBeUndefined();
    expect(coverage([], [sarah], recipeOf).gaps).toEqual([{ guest: 'Aunt Sarah', course: 'Main', safe: 0, total: 0 }]);
  });

  it('builds one stacked card per restricted guest, Confirmed first', () => {
    const items = [dish({ id: 'maybe1', status: 'maybe', recipe_id: 'r2' }), dish({ id: 'conf1', recipe_id: 'r1' })];
    const m = matrixByGuest(items, [sarah, guest('None', [])], recipeOf);
    expect(m).toHaveLength(1);
    expect(m[0]!.rows.map((r) => r.item.id)).toEqual(['conf1', 'maybe1']);
  });

  it('words restrictions, with the five FODMAP families as Low FODMAP', () => {
    const low = ['fructans', 'gos', 'lactose', 'fructose', 'polyols'];
    expect(isLowFodmap(low)).toBe(true);
    expect(restrictionWords([...low, 'peanut'])).toEqual(['Low FODMAP', 'Peanut']);
  });
});

describe('EatWell legacy recipe move (RB-9)', () => {
  it('derives the same 15-character id for the same legacy recipe, and reads only safe fields', () => {
    const payload = { items: [{ id: 'abc123', name: 'Chili', yield_servings: 6, kcal: 410, ingredients: [{ qty: 2, unit: 'can', name: 'beans' }, { name: '' }, 'x'], notes: 'n' }, { id: '', name: 'No id' }, 7] };
    const a = legacyRecipes(payload);
    expect(a).toHaveLength(1);
    expect(a[0]!.id).toMatch(/^[a-z0-9]{15}$/);
    expect(legacyRecipes(payload)[0]!.id).toBe(a[0]!.id);
    expect(legacyRecipeId('other')).not.toBe(a[0]!.id);
    expect(a[0]!.record).toMatchObject({ title: 'Chili', yield_servings: 6, ingredients: [{ qty: 2, unit: 'can', name: 'beans' }], nutrition: { kcal: 410 }, source_kind: 'manual' });
  });

  it('ignores a payload with the wrong shape', () => {
    expect(legacyRecipes(null)).toEqual([]);
    expect(legacyRecipes({ items: 'x' })).toEqual([]);
  });
});

describe('Send to EatWell payloads', () => {
  it('scales and merges ingredients by name and unit across dishes', () => {
    const a = normalizeRecipe({ id: 'a', title: 'A', yield_servings: 4, ingredients: [{ qty: 2, unit: 'cup', name: 'flour' }, { qty: 1, unit: 'tsp', name: 'salt' }] });
    const b = normalizeRecipe({ id: 'b', title: 'B', yield_servings: 2, ingredients: [{ qty: 1, unit: 'cup', name: 'Flour' }, { qty: 1, name: 'egg' }] });
    const lines = mergeIngredients([{ recipe: a, servings: 8 }, { recipe: b, servings: 2 }]);
    const flour = lines.find((l) => l.name.toLowerCase() === 'flour')!;
    expect(flour.qty).toBe(5);
    expect(flour.sources).toBe(2);
    expect(lineText(flour)).toContain('from 2 dishes');
    expect(lines).toHaveLength(3);
  });

  it('builds a menu payload from linked recipes only and derives a deterministic transferId', () => {
    const rows = [{ recipeId: 'r2', name: 'Roast turkey', servings: 16 }];
    const p = menuPayload(rows, '2026-11-26', 'dinner', 'Thanksgiving', 'n1', 'e1')!;
    expect(p).toMatchObject({ targetDate: '2026-11-26', meal: 'dinner', eventTitle: 'Thanksgiving', items: [{ recipeId: 'r2', servings: 16 }] });
    expect(menuPayload(rows, '2026-11-26', 'dinner', 'Thanksgiving', 'n1', 'e1')!.transferId).toBe(p.transferId);
    expect(menuPayload(rows, '2026-11-26', 'dinner', 'Thanksgiving', 'n2', 'e1')!.transferId).not.toBe(p.transferId);
    expect(p.transferId.length).toBeLessThanOrEqual(64);
    expect(menuPayload([], '2026-11-26', 'dinner', '', 'n1', 'e1')).toBeNull();
    expect(menuPayload(rows, '', 'dinner', '', 'n1', 'e1')).toBeNull();
  });

  it('caps grocery items at 200 and omits empty fields', () => {
    const lines = Array.from({ length: 250 }, (_, i) => ({ name: `item ${i}`, sources: 1 }));
    expect(groceryPayload(lines, 'Thanksgiving', 'n', 'e1')!.items).toHaveLength(200);
    expect(groceryPayload([{ name: 'salt', sources: 1 }], 'x', 'n', 'e1')!.items[0]).toEqual({ name: 'salt' });
    expect(groceryPayload([], 'x', 'n', 'e1')).toBeNull();
    expect(transferId('groc', 'e', [], 'n')).toMatch(/^groc-/);
  });

  it('recognises pantry staples without catching look-alikes', () => {
    expect(['salt', 'Olive oil', 'all-purpose flour', 'black pepper'].every(isStaple)).toBe(true);
    expect(['peanut butter', 'butternut squash', 'turkey'].some(isStaple)).toBe(false);
  });
});
