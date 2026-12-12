// Event planner pure model (SA-2026-016 RB-5, simplified in Recipe Book 0.3.0; Addendum §10): an event is a name, a
// date and a headcount; its items are recipes from the book (scaled to the headcount) or products found by name, UPC
// lookup or the server's product search (each keeping its UPC). One action puts everything on EatWell's shopping list
// over the durable `recipes.groceries.send` topic. Also the Send-to-EatWell payload builders the Cook View uses.
// No DOM, no network, no clock.
import { fmtQty, round, scaleFactor, cleanUpc, type Ingredient, type Recipe } from './model.ts';

export const EVENTS_COLLECTION = 'recipes_events';
export const ITEMS_COLLECTION = 'recipes_event_items';
/** Guest rows from the 0.1/0.2 planner. No longer shown; only read so deleting an event also deletes them. */
export const GUESTS_COLLECTION = 'recipes_event_guests';

// Mirrors packages/contracts/src/bus.ts (subapps import only the SDK); the shell validates the same limits.
export const TOPIC_MENU_SEND = 'recipes.menu.send';
export const TOPIC_GROCERIES_SEND = 'recipes.groceries.send';
export const MENU_MAX_ITEMS = 50;
export const GROCERIES_MAX_ITEMS = 200;
const BUS_TRANSFER_ID_MAX_LEN = 64;

export const EVENT_STATUSES = ['planning', 'finalized', 'archived'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const EVENT_LIMITS = { title: 120, notes: 4000, headcountMax: 200, itemsMax: 100, itemTitle: 120, qtyMax: 999, servingsMax: 1000 } as const;

/**
 * `course` value that marks a product item. recipes_event_items has no product or UPC column and the server schema is
 * fixed for a subapp-only release, so a product is `{ recipe_id: '', course: 'Product', title: name, servings: how
 * many, notes: 'upc:<digits>' }`. Older free-text "ideas" (any other course, no recipe) still read as plain items.
 */
export const PRODUCT_COURSE = 'Product';

export interface GatheringEvent {
  id: string;
  title: string;
  date: string;
  headcount: number | null;
  /** Notes written with the 0.1/0.2 planner: still shown, no longer edited. */
  notes: string;
  status: EventStatus;
}
export interface EventItem {
  id: string;
  event_id: string;
  /** 0.1/0.2 board column; ignored by the 0.3.0 planner (every item counts). */
  status: 'confirmed' | 'maybe';
  course: string;
  /** Linked Recipe Book recipe, or '' for a product or an older free-text idea. */
  recipe_id: string;
  title: string;
  /** Recipe: fixed servings set by the older planner (null = scale to the headcount). Product: how many to buy. */
  servings: number | null;
  /** 0.1/0.2: a guest's name when they bring the dish. Such items are not bought. */
  bringing: string;
  notes: string;
  sort_order: number;
}
export interface Guest {
  id: string;
  event_id: string;
}

// ------------------------------------------------------------------ rows from the mirror

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const posNum = (v: unknown, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : null);
const isObj = (row: unknown): Record<string, unknown> => (row && typeof row === 'object' ? (row as Record<string, unknown>) : {});

export function normalizeEvent(row: unknown): GatheringEvent {
  const r = isObj(row);
  const hc = typeof r.headcount === 'number' && Number.isInteger(r.headcount) && r.headcount >= 1 && r.headcount <= EVENT_LIMITS.headcountMax ? r.headcount : null;
  return {
    id: str(r.id, 40),
    title: str(r.title, EVENT_LIMITS.title) || 'Untitled event',
    date: /^\d{4}-\d{2}-\d{2}$/.test(str(r.date, 10)) ? str(r.date, 10) : '',
    headcount: hc,
    notes: str(r.notes, EVENT_LIMITS.notes),
    status: (EVENT_STATUSES as readonly string[]).includes(r.status as string) ? (r.status as EventStatus) : 'planning',
  };
}

export function normalizeItem(row: unknown): EventItem {
  const r = isObj(row);
  return {
    id: str(r.id, 40),
    event_id: str(r.event_id, 40),
    status: r.status === 'maybe' ? 'maybe' : 'confirmed',
    course: str(r.course, 40),
    recipe_id: str(r.recipe_id, 40),
    title: str(r.title, EVENT_LIMITS.itemTitle).trim() || 'Untitled item',
    servings: posNum(r.servings, EVENT_LIMITS.servingsMax),
    bringing: str(r.bringing, 120).trim(),
    notes: str(r.notes, 2000),
    sort_order: typeof r.sort_order === 'number' && Number.isFinite(r.sort_order) ? Math.max(0, Math.floor(r.sort_order)) : 0,
  };
}

export const normalizeGuest = (row: unknown): Guest => {
  const r = isObj(row);
  return { id: str(r.id, 40), event_id: str(r.event_id, 40) };
};

// ------------------------------------------------------------------ the event form: name, date, headcount

export interface EventDraft { title: string; date: string; headcount: string }
export const emptyEventDraft = (): EventDraft => ({ title: '', date: '', headcount: '' });
export const draftOfEvent = (e: GatheringEvent): EventDraft => ({ title: e.title, date: e.date, headcount: e.headcount === null ? '' : String(e.headcount) });

export function parseHeadcount(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= EVENT_LIMITS.headcountMax ? n : null;
}

const validDate = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** Why Save is disabled, or null: a name, a real date and a headcount of 1..200. */
export function eventBlocker(d: EventDraft): string | null {
  if (!d.title.trim()) return 'Give the event a name';
  if (!validDate(d.date)) return 'Pick the date of the event';
  if (parseHeadcount(d.headcount) === null) return `Headcount is a whole number from 1 to ${EVENT_LIMITS.headcountMax}`;
  return null;
}

/** The fields `data.create` / `data.update` take. Only these three: older notes and status are left as they are. */
export function eventRecord(d: EventDraft): Record<string, unknown> {
  return { title: d.title.trim().slice(0, EVENT_LIMITS.title), date: d.date, headcount: parseHeadcount(d.headcount) ?? 0 };
}

/** Upcoming first (soonest), then undated, then past (most recent first). Archived past events go to the end. */
export function sortEvents(events: GatheringEvent[], today: string): { upcoming: GatheringEvent[]; past: GatheringEvent[] } {
  const upcoming = events.filter((e) => !e.date || e.date >= today).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.title.localeCompare(b.title));
  const past = events.filter((e) => !upcoming.includes(e)).sort((a, b) => b.date.localeCompare(a.date));
  return { upcoming, past };
}

// ------------------------------------------------------------------ items

export type ItemKind = 'recipe' | 'product' | 'idea';
export const itemKind = (it: Pick<EventItem, 'recipe_id' | 'course'>): ItemKind => (it.recipe_id ? 'recipe' : it.course === PRODUCT_COURSE ? 'product' : 'idea');

/** The UPC stored on a product item (`upc:<digits>` in its notes), or null. */
export function itemUpc(it: Pick<EventItem, 'notes'>): string | null {
  const m = /(?:^|\s|;)upc:(\d{8,14})(?:$|\s|;)/.exec(it.notes);
  return m ? m[1]! : null;
}

/** Servings a recipe item is made for: a fixed count from the older planner, else the headcount, else the recipe's yield. */
export const recipeServings = (it: Pick<EventItem, 'servings'>, recipe: Pick<Recipe, 'yield_servings'> | undefined, headcount: number | null): number | null =>
  it.servings ?? headcount ?? recipe?.yield_servings ?? null;

/** Next `sort_order`: items stay in the order they were added. */
export const nextOrder = (items: readonly EventItem[]): number => (items.length ? Math.max(...items.map((i) => i.sort_order)) + 1 : 0);

export interface ProductPick { name: string; upc?: string | null; brand?: string }

/** Record for a recipe item: no fixed servings, so it follows the event's headcount. */
export const recipeItemRecord = (eventId: string, r: Pick<Recipe, 'id' | 'title'>, sortOrder: number): Record<string, unknown> => ({
  event_id: eventId,
  status: 'confirmed',
  course: '',
  recipe_id: r.id,
  title: r.title.slice(0, EVENT_LIMITS.itemTitle),
  sort_order: sortOrder,
});

/**
 * Adding a product: a new item, or one more of the same product already on the event (same UPC, else same name).
 * Returns the write to make, or null when there is nothing usable (no name) or the event is full.
 */
export function productWrite(
  items: readonly EventItem[],
  eventId: string,
  p: ProductPick,
): { kind: 'create'; record: Record<string, unknown> } | { kind: 'update'; id: string; servings: number } | null {
  const name = p.name.replace(/\s+/g, ' ').trim().slice(0, EVENT_LIMITS.itemTitle);
  if (!name) return null;
  const upc = p.upc ? cleanUpc(p.upc) : null;
  const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const same = items.find((i) => itemKind(i) === 'product' && (upc && itemUpc(i) ? itemUpc(i) === upc : key(i.title) === key(name)));
  if (same) return { kind: 'update', id: same.id, servings: Math.min(EVENT_LIMITS.qtyMax, (same.servings ?? 1) + 1) };
  if (items.length >= EVENT_LIMITS.itemsMax) return null;
  return { kind: 'create', record: { event_id: eventId, status: 'confirmed', course: PRODUCT_COURSE, recipe_id: '', title: name, servings: 1, notes: upc ? `upc:${upc}` : '', sort_order: nextOrder(items) } };
}

/** A quantity typed for a product: whole number 1..999, else null. */
export function parseQty(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= EVENT_LIMITS.qtyMax ? n : null;
}

/** The small line under an item on the event screen. */
export function itemMeta(it: EventItem, recipe: Recipe | undefined, headcount: number | null): string {
  const kind = itemKind(it);
  if (kind === 'product') {
    const upc = itemUpc(it);
    return ['Product', upc ? `UPC ${upc}` : 'no UPC'].join(' · ');
  }
  const brings = it.bringing ? `${it.bringing} brings it, not bought` : '';
  if (kind === 'idea') return ['Item', brings].filter(Boolean).join(' · ');
  if (!recipe) return ['Recipe not on this phone yet', brings].filter(Boolean).join(' · ');
  const n = recipeServings(it, recipe, headcount);
  const f = n && recipe.yield_servings ? scaleFactor(recipe.yield_servings, n) : null;
  return ['Recipe', n ? `${n} servings${f && f !== 1 ? ` (${round(f, 2)}×)` : ''}` : '', brings].filter(Boolean).join(' · ');
}

// ------------------------------------------------------------------ Add to shopping list (the one action)

/** Stable 52-bit hash as hex (cyrb53): deterministic ids from content, never random. */
export function hash53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/**
 * Deterministic `transferId`: the same screen (same `nonce`) sending the same content always gets the same id, so a
 * retry or a double tap is a no-op; opening it again gets a new nonce, so a deliberate second send goes through.
 */
export function transferId(kind: 'menu' | 'groc', scope: string, parts: unknown, nonce: string): string {
  const id = `${kind}-${hash53(`${kind}|${scope}|${JSON.stringify(parts)}|${nonce}`)}`;
  return id.slice(0, BUS_TRANSFER_ID_MAX_LEN);
}

export const STAPLES = ['salt', 'pepper', 'water', 'oil', 'olive oil', 'flour', 'all-purpose flour', 'sugar', 'butter', 'baking powder', 'baking soda', 'vanilla'] as const;
export const isStaple = (name: string): boolean => {
  const n = name.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return STAPLES.some((s) => n === s || n.endsWith(` ${s}`) || n.startsWith(`${s} `)) && !/butternut|peanut butter|apple butter|sugar snap/.test(n);
};

export interface GroceryLine { qty?: number; unit?: string; name: string; sources: number; /** UPC of a product, or of an ingredient added by barcode. */ upc?: string }

const keyOf = (i: { name: string; unit?: string }): string => `${i.name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/s$/, '')}|${i.unit ?? ''}`;

function addLine(merged: Map<string, GroceryLine>, l: { name: string; unit?: string; qty?: number; upc?: string | null }): void {
  const k = keyOf(l);
  const upc = l.upc ? (cleanUpc(l.upc) ?? undefined) : undefined;
  const prev = merged.get(k);
  if (!prev) merged.set(k, { name: l.name, ...(l.unit ? { unit: l.unit } : {}), ...(l.qty !== undefined ? { qty: l.qty } : {}), sources: 1, ...(upc ? { upc } : {}) });
  else {
    prev.sources++;
    if (l.qty !== undefined) prev.qty = (prev.qty ?? 0) + l.qty;
    if (!prev.upc && upc) prev.upc = upc;
  }
}

/** Scaled ingredient lines of dishes, merged by name + unit (incompatible units stay separate). Barcode UPCs ride along. */
export function mergeIngredients(dishes: { recipe: Recipe; servings: number | null }[]): GroceryLine[] {
  const merged = new Map<string, GroceryLine>();
  for (const { recipe, servings } of dishes) {
    const factor = servings ? scaleFactor(recipe.yield_servings, servings) : 1;
    for (const ing of recipe.ingredients as Ingredient[]) addLine(merged, { name: ing.name, unit: ing.unit, qty: ing.qty === undefined ? undefined : ing.qty * factor, upc: ing.product?.upc });
  }
  return [...merged.values()];
}

export interface EventShopping {
  lines: GroceryLine[];
  /** Items left off the list, with why (a guest brings it, or the recipe is not on this phone). */
  skipped: string[];
}

/** Everything the event needs, as shopping-list lines: recipe ingredients scaled to the headcount, plus products. */
export function eventShopping(items: readonly EventItem[], recipeOf: (id: string) => Recipe | undefined, headcount: number | null): EventShopping {
  const merged = new Map<string, GroceryLine>();
  const skipped: string[] = [];
  for (const it of [...items].sort((a, b) => a.sort_order - b.sort_order)) {
    if (it.bringing) {
      skipped.push(`${it.title} (${it.bringing} brings it)`);
      continue;
    }
    const kind = itemKind(it);
    if (kind === 'product') addLine(merged, { name: it.title, qty: it.servings ?? 1, upc: itemUpc(it) });
    else if (kind === 'idea') addLine(merged, { name: it.title });
    else {
      const recipe = recipeOf(it.recipe_id);
      if (!recipe) {
        skipped.push(`${it.title} (recipe not on this phone)`);
        continue;
      }
      for (const l of mergeIngredients([{ recipe, servings: recipeServings(it, recipe, headcount) }])) addLine(merged, l);
    }
  }
  return { lines: [...merged.values()], skipped };
}

export const lineText = (l: GroceryLine): string => [l.qty === undefined ? '' : fmtQty(l.qty).text, l.unit ?? '', l.name].filter(Boolean).join(' ') + (l.sources > 1 ? ` (from ${l.sources} dishes)` : '');

export interface MenuRow { recipeId: string; name: string; servings: number }
export interface MenuPayload { transferId: string; targetDate: string; meal: string; eventTitle?: string; items: { recipeId: string; name: string; servings: number }[] }

/** `recipes.menu.send` payload; null when nothing is selected. */
export function menuPayload(rows: MenuRow[], date: string, meal: string, eventTitle: string, nonce: string, scope: string): MenuPayload | null {
  const items = rows.filter((r) => r.recipeId && r.servings > 0).slice(0, MENU_MAX_ITEMS).map((r) => ({ recipeId: r.recipeId.slice(0, 200), name: r.name.slice(0, 200), servings: round(Math.min(r.servings, 100_000), 1) }));
  if (!items.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { transferId: transferId('menu', scope, { date, meal, items }, nonce), targetDate: date, meal, ...(eventTitle ? { eventTitle: eventTitle.slice(0, 200) } : {}), items };
}

export interface GroceryPayload { transferId: string; sourceLabel: string; items: { qty?: number; unit?: string; name: string }[] }

/** EatWell's UPC tag (its grocery rows carry `;upc:<digits>`); the bus item shape is fixed, so it rides on `name`. */
export const UPC_TAG = ';upc:';

/**
 * `recipes.groceries.send` payload; null when there are no lines. The shell refuses unknown item keys (contracts
 * `GROCERY_ITEM`: qty, unit, name, aisle), so a UPC travels as EatWell's own `;upc:<digits>` tag at the end of
 * `name`. EatWell 1.1.1 strips it from the name and keeps it on the row, so its store links search that product.
 */
export function groceryPayload(lines: GroceryLine[], sourceLabel: string, nonce: string, scope: string): GroceryPayload | null {
  const items = lines.slice(0, GROCERIES_MAX_ITEMS).map((l) => {
    const tag = l.upc ? `${UPC_TAG}${l.upc}` : '';
    return { ...(l.qty !== undefined ? { qty: round(Math.min(l.qty, 100_000), 2) } : {}), ...(l.unit ? { unit: l.unit.slice(0, 200) } : {}), name: l.name.slice(0, 200 - tag.length) + tag };
  });
  if (!items.length) return null;
  return { transferId: transferId('groc', scope, items, nonce), sourceLabel: sourceLabel.slice(0, 200), items };
}
