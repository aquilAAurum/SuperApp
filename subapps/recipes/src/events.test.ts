import { describe, expect, it } from 'vitest';
import { legacyRecipeId, legacyRecipes } from './bridge.ts';
import { normalizeRecipe, type Recipe } from './model.ts';
import {
  emptyEventDraft,
  eventBlocker,
  eventRecord,
  eventShopping,
  groceryPayload,
  isStaple,
  itemKind,
  itemMeta,
  itemUpc,
  lineText,
  menuPayload,
  mergeIngredients,
  nextOrder,
  normalizeEvent,
  normalizeGuest,
  normalizeItem,
  parseQty,
  productWrite,
  recipeItemRecord,
  recipeServings,
  sortEvents,
  transferId,
  type EventItem,
} from './events.ts';

const recipe = (id: string, title: string, lines: string[], yieldN = 4): Recipe =>
  normalizeRecipe({ id, title, yield_servings: yieldN, ingredients: lines.map((l) => ({ name: l })) });
const item = (over: Partial<EventItem>): EventItem => ({ id: 'i1', event_id: 'e1', status: 'confirmed', course: '', recipe_id: '', title: 'Item', servings: null, bringing: '', notes: '', sort_order: 0, ...over });

describe('rows from the mirror', () => {
  it('normalises malformed rows without throwing, and still reads 0.1/0.2 rows', () => {
    expect(normalizeEvent(null).title).toBe('Untitled event');
    expect(normalizeEvent({ title: 'T', date: 'nope', headcount: 9999, status: 'x' })).toMatchObject({ date: '', headcount: null, status: 'planning' });
    const old = normalizeItem({ id: 'a', event_id: 'e1', status: 'maybe', course: 'Dessert', recipe_id: '', title: 'Mom’s pie', servings: 8, bringing: 'Mom', manual_triggers: ['gluten'], notes: 'n' });
    expect(old).toMatchObject({ status: 'maybe', course: 'Dessert', title: 'Mom’s pie', bringing: 'Mom' });
    expect(itemKind(old)).toBe('idea');
    expect(normalizeGuest({ id: 'g', event_id: 'e1', name: 'Ava', avoid_ids: ['dairy'] })).toEqual({ id: 'g', event_id: 'e1' });
  });
});

describe('the event form: name, date, headcount', () => {
  it('needs a name, a real date and a headcount of 1..200', () => {
    const d = emptyEventDraft();
    expect(eventBlocker(d)).toMatch(/name/);
    d.title = 'Cookout';
    expect(eventBlocker(d)).toMatch(/date/);
    d.date = '2026-02-30';
    expect(eventBlocker(d)).toMatch(/date/);
    d.date = '2026-12-20';
    expect(eventBlocker(d)).toMatch(/Headcount/);
    d.headcount = '0';
    expect(eventBlocker(d)).toMatch(/Headcount/);
    d.headcount = '12';
    expect(eventBlocker(d)).toBeNull();
    // Only the three fields: an older event's notes and status are left alone on edit.
    expect(eventRecord(d)).toEqual({ title: 'Cookout', date: '2026-12-20', headcount: 12 });
  });

  it('lists upcoming soonest first and past most recent first', () => {
    const mk = (id: string, date: string) => normalizeEvent({ id, title: id, date });
    const { upcoming, past } = sortEvents([mk('a', '2026-11-26'), mk('b', '2026-01-02'), mk('c', '2026-12-25'), mk('d', '2025-12-25')], '2026-06-01');
    expect(upcoming.map((e) => e.id)).toEqual(['a', 'c']);
    expect(past.map((e) => e.id)).toEqual(['b', 'd']);
  });
});

describe('items: recipes scaled to the headcount, products with UPCs', () => {
  const chili = recipe('r1', 'Chili', ['beans', 'tomatoes'], 4);

  it('a recipe item follows the headcount (a fixed count from the older planner wins)', () => {
    expect(recipeItemRecord('e1', chili, 3)).toEqual({ event_id: 'e1', status: 'confirmed', course: '', recipe_id: 'r1', title: 'Chili', sort_order: 3 });
    expect(recipeServings(item({ recipe_id: 'r1' }), chili, 12)).toBe(12);
    expect(recipeServings(item({ recipe_id: 'r1', servings: 8 }), chili, 12)).toBe(8);
    expect(recipeServings(item({ recipe_id: 'r1' }), chili, null)).toBe(4);
    expect(itemMeta(item({ recipe_id: 'r1' }), chili, 12)).toBe('Recipe · 12 servings (3×)');
    expect(itemMeta(item({ recipe_id: 'gone' }), undefined, 12)).toBe('Recipe not on this phone yet');
  });

  it('a product keeps its UPC; adding the same product again counts one more', () => {
    const first = productWrite([], 'e1', { name: ' Greek Yogurt,  Strawberry ', upc: '0 81829-00115 65' });
    expect(first).toEqual({ kind: 'create', record: { event_id: 'e1', status: 'confirmed', course: 'Product', recipe_id: '', title: 'Greek Yogurt, Strawberry', servings: 1, notes: 'upc:0818290011565', sort_order: 0 } });
    const yogurt = normalizeItem({ id: 'y', ...(first as { record: Record<string, unknown> }).record });
    expect(itemKind(yogurt)).toBe('product');
    expect(itemUpc(yogurt)).toBe('0818290011565');
    expect(itemMeta(yogurt, undefined, 12)).toBe('Product · UPC 0818290011565');
    expect(productWrite([yogurt], 'e1', { name: 'Strawberry yogurt (other name)', upc: '0818290011565' })).toEqual({ kind: 'update', id: 'y', servings: 2 });
    expect(productWrite([yogurt], 'e1', { name: 'greek yogurt, strawberry' })).toEqual({ kind: 'update', id: 'y', servings: 2 });
    expect(productWrite([yogurt], 'e1', { name: 'Paper plates', upc: 'abc' })).toMatchObject({ kind: 'create', record: { title: 'Paper plates', notes: '', sort_order: 1 } });
    expect(productWrite([], 'e1', { name: '   ' })).toBeNull();
    expect(nextOrder([item({ sort_order: 4 }), item({ sort_order: 1 })])).toBe(5);
    expect(parseQty('12')).toBe(12);
    expect(parseQty('0')).toBeNull();
    expect(parseQty('1000')).toBeNull();
    expect(parseQty('2.5')).toBeNull();
  });

  it('builds the shopping list: scaled ingredients (barcode UPCs kept), products, older items; guest-brought ones left off', () => {
    const tacos = normalizeRecipe({ id: 'r2', title: 'Tacos', yield_servings: 4, ingredients: [{ qty: 1, unit: 'lb', name: 'ground beef' }, { qty: 8, name: 'tortillas', product: { upc: '0012345678905', name: 'Tortillas' } }] });
    const book = new Map([tacos].map((r) => [r.id, r]));
    const items = [
      item({ id: 'a', recipe_id: 'r2', title: 'Tacos', sort_order: 0 }),
      item({ id: 'b', course: 'Product', title: 'Greek Yogurt, Strawberry', servings: 12, notes: 'upc:0818290011565', sort_order: 1 }),
      item({ id: 'c', course: 'Bread', title: 'Rolls', sort_order: 2 }),
      item({ id: 'd', course: 'Dessert', title: 'Pie', bringing: 'Mom', sort_order: 3 }),
      item({ id: 'e', recipe_id: 'gone', title: 'Lost dish', sort_order: 4 }),
    ];
    const { lines, skipped } = eventShopping(items, (id) => book.get(id), 12);
    expect(lines).toEqual([
      { name: 'ground beef', unit: 'lb', qty: 3, sources: 1 },
      { name: 'tortillas', qty: 24, sources: 1, upc: '0012345678905' },
      { name: 'Greek Yogurt, Strawberry', qty: 12, sources: 1, upc: '0818290011565' },
      { name: 'Rolls', sources: 1 },
    ]);
    expect(skipped).toEqual(['Pie (Mom brings it)', 'Lost dish (recipe not on this phone)']);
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

  it('carries a UPC as EatWell’s `;upc:` tag on the name (the bus item shape has no upc key)', () => {
    const p = groceryPayload([{ name: 'Greek Yogurt, Strawberry', qty: 12, sources: 1, upc: '0818290011565' }, { name: 'x'.repeat(250), sources: 1, upc: '12345670' }], 'Cookout', 'n', 'e1')!;
    expect(p.items[0]).toEqual({ qty: 12, name: 'Greek Yogurt, Strawberry;upc:0818290011565' });
    expect(p.items[1]!.name).toHaveLength(200);
    expect(p.items[1]!.name.endsWith(';upc:12345670')).toBe(true);
    expect(Object.keys(p.items[0]!).every((k) => ['qty', 'unit', 'name', 'aisle'].includes(k))).toBe(true);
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
