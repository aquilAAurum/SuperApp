import { describe, expect, it } from 'vitest';
import { addEventItem, emptyEvent, eventGroceries, eventOf, eventProblem, eventSource, parseHeadcount, type EventDraft } from './events.ts';
import { upcOf, type Grocery } from './plan.ts';

const ready = (patch: Partial<EventDraft> = {}): EventDraft => ({ name: 'Cookout', date: '2026-12-20', headcount: '12', items: [{ name: 'Hot dog rolls', qty: 2, upc: '072250011372' }], ...patch });

describe('EW-15 event shopping', () => {
  it('needs a name, a real date, a headcount of 1..100 and at least one item', () => {
    expect(eventProblem(ready())).toBeNull();
    expect(eventProblem(ready({ name: '  ' }))).toMatch(/name/);
    expect(eventProblem(ready({ date: '' }))).toMatch(/date/);
    expect(eventProblem(ready({ date: '2026-02-30' }))).toMatch(/date/);
    expect(eventProblem(ready({ headcount: '0' }))).toMatch(/Headcount/);
    expect(eventProblem(ready({ headcount: '2.5' }))).toMatch(/Headcount/);
    expect(eventProblem(ready({ items: [] }))).toMatch(/item/);
    expect(parseHeadcount('100')).toBe(100);
    expect(parseHeadcount('101')).toBeNull();
    expect(emptyEvent()).toEqual({ name: '', date: '', headcount: '', items: [] });
  });

  it('adding the same product again raises its quantity (same UPC, else same name)', () => {
    let items = addEventItem([], { name: 'Hot dog rolls', qty: 1, upc: '0072250011372' });
    items = addEventItem(items, { name: 'Rolls, hot dog (8 ct)', qty: 1, upc: '072250011372' });
    items = addEventItem(items, { name: '  chips ', qty: 1 });
    items = addEventItem(items, { name: 'Chips', qty: 3 });
    items = addEventItem(items, { name: '   ', qty: 1 });
    expect(items).toEqual([
      { name: 'Hot dog rolls', qty: 2, upc: '072250011372' },
      { name: 'chips', qty: 4 },
    ]);
  });

  it('turns the event into shopping list rows that carry the event and the UPC', () => {
    const list: Grocery[] = [{ id: 'g1', name: 'chips', qty: 1, checked: false, source: 'manual' }];
    const { add, bump } = eventGroceries(ready({ items: [{ name: 'Hot dog rolls', qty: 2, upc: '072250011372' }, { name: 'Chips', qty: 3 }] }), list);
    expect(add).toEqual([{ name: 'Hot dog rolls', qty: 2, aisle: 'Bakery', checked: false, source: 'ev:Cookout;upc:072250011372' }]);
    expect(bump).toEqual([{ item: list[0], qty: 3 }]);
    expect(upcOf(add[0]!)).toBe('072250011372');
    expect(eventOf(add[0]!)).toBe('Cookout');
    expect(eventOf({ source: 'manual' })).toBeNull();
    expect(eventSource('Family; reunion')).toBe('ev:Family reunion');
  });
});
