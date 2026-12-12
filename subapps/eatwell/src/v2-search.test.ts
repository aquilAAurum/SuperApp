import { describe, expect, it } from 'vitest';
import { catalog, emptyRaw, type Loggable, type Raw } from './model.ts';
import { LOG_ORDER, PLAN_ORDER, tieredResults } from './v2-search.ts';

const raw = (): Raw => ({
  ...emptyRaw(),
  entries: [{ id: 'e1', date: '2026-12-07', meal: 'lunch', name: 'Greek yogurt', servings: 1, serving_label: '170 g container', kcal: 100, logged_at: '2026-12-07T17:00:00.000Z' }],
  groceries: [
    { id: 'g1', name: 'Greek olives', checked: false, source: 'manual;upc:818290011565' },
    { id: 'g2', name: 'Greek yogurt', checked: false, source: 'manual' },
  ],
});
const run = (order: typeof LOG_ORDER) => {
  const r = raw();
  return tieredResults({ query: 'greek', meal: 'lunch', raw: r, coreFoods: [], catalog: catalog(r), planItem: () => ({}) as Loggable, gentle: false, isGentle: () => false, order });
};

describe('EW-12 tiered search for logging', () => {
  it('logging shows recently logged foods first, then the shopping list, then the rest', () => {
    const groups = run(LOG_ORDER);
    expect(groups.map((g) => g.tier).slice(0, 2)).toEqual([2, 1]);
    expect(groups[0]!.items.map((f) => f.name)).toEqual(['Greek yogurt']);
    // A list item the catalog does not know is still offered, with its UPC.
    expect(groups[1]!.items).toEqual([{ ref: 'g:g1', name: 'Greek olives', serving_label: 'UPC 818290011565', source: 'list', favorite: false, kcal: 0 }]);
  });

  it('planning keeps the list first (EW-7)', () => {
    expect(run(PLAN_ORDER)[0]!.tier).toBe(1);
  });
});
