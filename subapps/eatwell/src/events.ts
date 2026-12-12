// Event shopping (EW-15, Nick 2026-12-12): the minimal flow is name, date, headcount, items found by product search
// (SKU/UPC through the server's food lookup, or a typed name), then one tap puts them on the Shopping List.
// Pure and unit-tested. No new collection: the draft is a per-device convenience (localStorage) until it is added,
// and each grocery row carries the event in `source` (`ev:<name>`) plus the item's UPC when known (withUpc).
import { parseYmd, ymd } from './model.ts';
import { aisleFor, itemKey, mergeIntoList, normalizeUpc, withUpc, type Grocery } from './plan.ts';

export const EVENT_LIMITS = { name: 60, headcountMax: 100, items: 60, itemName: 80, qtyMax: 999 } as const;

export interface EventItem {
  name: string;
  qty: number;
  upc?: string;
  brand?: string;
}

export interface EventDraft {
  name: string;
  /** YYYY-MM-DD */
  date: string;
  headcount: string;
  items: EventItem[];
}

export const emptyEvent = (date = ''): EventDraft => ({ name: '', date, headcount: '', items: [] });

/** Whole number of people, 1..100; null otherwise. */
export function parseHeadcount(s: string): number | null {
  const t = s.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= EVENT_LIMITS.headcountMax ? n : null;
}

const validDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(parseYmd(s)) === s;

/** What still stops "Add to shopping list", or null when the event is ready. */
export function eventProblem(d: EventDraft): string | null {
  if (!d.name.trim()) return 'Give the event a name.';
  if (!validDate(d.date)) return 'Pick the date of the event.';
  if (parseHeadcount(d.headcount) === null) return `Headcount is a whole number from 1 to ${EVENT_LIMITS.headcountMax}.`;
  if (!d.items.length) return 'Add at least one item.';
  return null;
}

/** Adds an item, or raises the quantity of the same product (same UPC, else same name). */
export function addEventItem(items: readonly EventItem[], it: EventItem): EventItem[] {
  const name = it.name.replace(/\s+/g, ' ').trim().slice(0, EVENT_LIMITS.itemName);
  if (!name) return [...items];
  const upc = normalizeUpc(it.upc) ?? undefined;
  const qty = Math.min(EVENT_LIMITS.qtyMax, Math.max(1, Math.round(it.qty || 1)));
  const same = (x: EventItem) => (upc && x.upc ? x.upc === upc : itemKey(x.name) === itemKey(name));
  const i = items.findIndex(same);
  if (i >= 0) return items.map((x, j) => (j === i ? { ...x, qty: Math.min(EVENT_LIMITS.qtyMax, x.qty + qty) } : x));
  if (items.length >= EVENT_LIMITS.items) return [...items];
  return [...items, { name, qty, ...(upc ? { upc } : {}), ...(it.brand ? { brand: it.brand.slice(0, 60) } : {}) }];
}

/** `ev:<name>` for grocery rows from this event (the UPC suffix is added per row). */
export const eventSource = (name: string): string => `ev:${name.replace(/[;\s]+/g, ' ').trim()}`;

/** The event name on a grocery row, or null. */
export function eventOf(g: { source?: string }): string | null {
  const m = /^ev:([^;]*)/.exec(g.source ?? '');
  return m && m[1]!.trim() ? m[1]!.trim() : null;
}

/**
 * The event's items as Shopping List writes: new rows (aisle guessed, UPC carried) and quantity bumps for items
 * already open on the list (mergeIntoList: same name, unchecked). Quantities are whole items for the whole group.
 */
export function eventGroceries(d: EventDraft, list: readonly Grocery[]): { add: Omit<Grocery, 'id'>[]; bump: { item: Grocery; qty: number }[] } {
  const src = eventSource(d.name);
  const merged = mergeIntoList([...list], d.items.map((i) => ({ name: i.name, qty: i.qty })));
  const upcBy = new Map(d.items.map((i) => [itemKey(i.name), i.upc]));
  const add = merged.add.map((g) => ({ ...g, aisle: aisleFor(g.name), source: withUpc(src, upcBy.get(itemKey(g.name, g.unit)) ?? null) }));
  return { add, bump: merged.bump };
}
