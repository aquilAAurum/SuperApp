// Gathering Event Planner pure model (SA-2026-016 R1, RB-5..RB-7): gatherings, the Confirmed vs Maybe board,
// guest dietary cautions with the conflict + coverage matrix, and the Send-to-EatWell payload builders.
// No DOM, no network, no clock. Flags come from @superapp/nutrition, the one engine EatWell uses too.
import { avoidHits, FODMAP_IDS, TRIGGER_BY_ID } from '@superapp/nutrition';
import { fmtQty, round, scaleFactor, triggerLabel, type Ingredient, type Recipe } from './model.ts';

export const EVENTS_COLLECTION = 'recipes_events';
export const ITEMS_COLLECTION = 'recipes_event_items';
export const GUESTS_COLLECTION = 'recipes_event_guests';

// Mirrors packages/contracts/src/bus.ts (subapps import only the SDK); the shell validates the same limits.
export const TOPIC_MENU_SEND = 'recipes.menu.send';
export const TOPIC_GROCERIES_SEND = 'recipes.groceries.send';
export const MENU_MAX_ITEMS = 50;
export const GROCERIES_MAX_ITEMS = 200;
const BUS_TRANSFER_ID_MAX_LEN = 64;

export const EVENT_COURSES = ['Appetizer', 'Main', 'Side', 'Salad', 'Bread', 'Dessert', 'Drink', 'Other'] as const;
export type EventCourse = (typeof EVENT_COURSES)[number];
export const EVENT_STATUSES = ['planning', 'finalized', 'archived'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];
export type DishStatus = 'confirmed' | 'maybe';

export const EVENT_LIMITS = { title: 120, notes: 4000, headcountMax: 200, guestName: 60, guestsMax: 40, bringing: 60, dishNotes: 2000, servingsMax: 1000 } as const;
export const UNDO_MS = 8000;

export interface GatheringEvent {
  id: string;
  title: string;
  date: string;
  headcount: number | null;
  notes: string;
  status: EventStatus;
}
export interface EventItem {
  id: string;
  event_id: string;
  status: DishStatus;
  course: EventCourse;
  /** Linked Recipe Book recipe, or '' for a free-text idea. */
  recipe_id: string;
  title: string;
  servings: number | null;
  /** '' = the host cooks it; otherwise the guest's name. */
  bringing: string;
  /** Owner-applied caution tags (trigger ids), shown as "Your tag". */
  manual_triggers: string[];
  notes: string;
  sort_order: number;
}
export interface Guest {
  id: string;
  event_id: string;
  name: string;
  /** Optional `core_people` reference (id only; no contact details are read). */
  person_id: string;
  avoid_ids: string[];
}

// ------------------------------------------------------------------ rows from the mirror

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const posNum = (v: unknown, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : null);
const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && TRIGGER_BY_ID.has(x)))] : []);
const asCourse = (v: unknown): EventCourse => (EVENT_COURSES as readonly string[]).includes(v as string) ? (v as EventCourse) : 'Other';

const isObj = (row: unknown): Record<string, unknown> => (row && typeof row === 'object' ? (row as Record<string, unknown>) : {});

export function normalizeEvent(row: unknown): GatheringEvent {
  const r = isObj(row);
  const hc = typeof r.headcount === 'number' && Number.isInteger(r.headcount) && r.headcount >= 1 && r.headcount <= EVENT_LIMITS.headcountMax ? r.headcount : null;
  return {
    id: str(r.id, 40),
    title: str(r.title, EVENT_LIMITS.title) || 'Untitled gathering',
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
    status: r.status === 'confirmed' ? 'confirmed' : 'maybe',
    course: asCourse(r.course),
    recipe_id: str(r.recipe_id, 40),
    title: str(r.title, EVENT_LIMITS.title) || 'Untitled dish',
    servings: posNum(r.servings, EVENT_LIMITS.servingsMax),
    bringing: str(r.bringing, EVENT_LIMITS.bringing).trim(),
    manual_triggers: ids(r.manual_triggers),
    notes: str(r.notes, EVENT_LIMITS.dishNotes),
    sort_order: typeof r.sort_order === 'number' && Number.isFinite(r.sort_order) ? Math.max(0, Math.floor(r.sort_order)) : 0,
  };
}

export function normalizeGuest(row: unknown): Guest {
  const r = isObj(row);
  return { id: str(r.id, 40), event_id: str(r.event_id, 40), name: str(r.name, EVENT_LIMITS.guestName).trim() || 'Guest', person_id: str(r.person_id, 40), avoid_ids: ids(r.avoid_ids) };
}

// ------------------------------------------------------------------ gathering form

export interface EventDraft { title: string; date: string; headcount: string; notes: string; status: EventStatus }
export const emptyEventDraft = (): EventDraft => ({ title: '', date: '', headcount: '', notes: '', status: 'planning' });
export const draftOfEvent = (e: GatheringEvent): EventDraft => ({ title: e.title, date: e.date, headcount: e.headcount === null ? '' : String(e.headcount), notes: e.notes, status: e.status });

/** Why Save is disabled, or null (B4.1): a name is required, headcount is 1–200 when given. */
export function eventBlocker(d: EventDraft): string | null {
  if (!d.title.trim()) return 'Add a name for the gathering';
  if (d.headcount.trim() && parseHeadcount(d.headcount) === null) return `Headcount must be a whole number from 1 to ${EVENT_LIMITS.headcountMax}`;
  if (d.date && !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return 'Pick a valid date';
  return null;
}

export function parseHeadcount(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= EVENT_LIMITS.headcountMax ? n : null;
}

/** The fields `data.create` / `data.update` take for a gathering; empty optionals are omitted. */
export function eventRecord(d: EventDraft): Record<string, unknown> {
  const out: Record<string, unknown> = { title: d.title.trim().slice(0, EVENT_LIMITS.title), notes: d.notes.slice(0, EVENT_LIMITS.notes), status: d.status, date: d.date };
  const hc = parseHeadcount(d.headcount);
  if (hc !== null) out.headcount = hc;
  return out;
}

/** Upcoming first (soonest), then undated, then past (most recent first). */
export function sortEvents(events: GatheringEvent[], today: string): { upcoming: GatheringEvent[]; past: GatheringEvent[] } {
  const live = events.filter((e) => e.status !== 'archived' || e.date >= today);
  const upcoming = live.filter((e) => !e.date || e.date >= today).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.title.localeCompare(b.title));
  const past = events.filter((e) => !upcoming.includes(e)).sort((a, b) => b.date.localeCompare(a.date));
  return { upcoming, past };
}

// ------------------------------------------------------------------ the board

export interface CourseGroup { course: EventCourse; items: EventItem[] }

/** Dishes of one status grouped by course (only non-empty), in course order then `sort_order`. */
export function boardGroups(items: EventItem[], status: DishStatus): CourseGroup[] {
  return EVENT_COURSES.map((course) => ({ course, items: items.filter((i) => i.status === status && i.course === course).sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title)) })).filter((g) => g.items.length);
}

/** `sort_order` that puts a dish at the end of its course in the target status. */
export function nextSortOrder(items: EventItem[], status: DishStatus, course: EventCourse): number {
  const orders = items.filter((i) => i.status === status && i.course === course).map((i) => i.sort_order);
  return orders.length ? Math.max(...orders) + 1 : 0;
}

/** Swap `sort_order` with the neighbour in the same status + course. Returns the two updates, or null at an edge. */
export function reorder(items: EventItem[], id: string, by: -1 | 1): { id: string; sort_order: number }[] | null {
  const me = items.find((i) => i.id === id);
  if (!me) return null;
  const group = items.filter((i) => i.status === me.status && i.course === me.course).sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title));
  const at = group.findIndex((i) => i.id === id);
  const other = group[at + by];
  if (!other) return null;
  // Normalise so two dishes with equal sort_order still swap visibly.
  const a = group.map((g, i) => ({ id: g.id, sort_order: i }));
  const x = a[at]!;
  const y = a[at + by]!;
  [x.sort_order, y.sort_order] = [y.sort_order, x.sort_order];
  return [x, y];
}

export const suggestedServings = (recipe: Recipe | undefined, headcount: number | null): number | null => {
  if (!recipe || !headcount) return null;
  const base = recipe.yield_servings ?? 0;
  if (!base) return headcount;
  return Math.max(1, Math.min(EVENT_LIMITS.servingsMax, Math.ceil(headcount / base) * base));
};

// ------------------------------------------------------------------ guests and the conflict matrix (RB-5/RB-6)

export type CellState = 'conflict' | 'caution' | 'safe' | 'unchecked';
export const CELL_TEXT: Record<CellState, string> = { conflict: '✕ Conflict', caution: '△ Caution', safe: '⊙ Safe', unchecked: 'ⓘ Not checked' };
const WORST: Record<CellState, number> = { conflict: 3, caution: 2, unchecked: 1, safe: 0 };

export interface Cell { state: CellState; /** Who/what triggered it, e.g. `Gluten: breadcrumbs`. */ reasons: string[] }

/** Restriction choices on the guests sheet: Top-9 allergens, gluten, FODMAP families, onion, garlic, spicy, caffeine, alcohol. */
export const GUEST_RESTRICTIONS: { id: string; label: string }[] = [
  ...['dairy', 'egg', 'peanut', 'tree_nuts', 'soy', 'fish', 'shellfish', 'sesame', 'gluten', 'onion', 'garlic', 'spicy', 'caffeine', 'alcohol', ...FODMAP_IDS]
    .filter((id, i, a) => a.indexOf(id) === i && TRIGGER_BY_ID.has(id))
    .map((id) => ({ id, label: triggerLabel(id) })),
];

/** "Low FODMAP" is the five FODMAP families together. */
export const LOW_FODMAP_IDS: readonly string[] = FODMAP_IDS;
export const isLowFodmap = (avoid: readonly string[]): boolean => FODMAP_IDS.every((id) => avoid.includes(id));

/** A short word for a guest's restrictions: `Low FODMAP, Gluten, Peanut`. */
export function restrictionWords(avoid: readonly string[]): string[] {
  const low = isLowFodmap(avoid);
  return [...(low ? ['Low FODMAP'] : []), ...avoid.filter((id) => !(low && FODMAP_IDS.includes(id))).map(triggerLabel)];
}

/** How one dish fares for one guest. Ingredient scan → Conflict naming the ingredient; the owner's own tags → Caution; an idea with nothing to scan is never "Safe". */
export function judge(item: EventItem, guest: Guest, recipe: Recipe | undefined): Cell {
  if (!guest.avoid_ids.length) return { state: 'safe', reasons: [] };
  const reasons: string[] = [];
  let scanned = false;
  if (item.recipe_id && recipe && recipe.ingredients.length) {
    scanned = true;
    for (const ing of recipe.ingredients) {
      const hits = avoidHits({ name: ing.name, ingredients: [ing.name] }, guest.avoid_ids);
      for (const hit of hits) reasons.push(`${hit.label}: ${ing.name}`);
    }
  }
  const tagged = item.manual_triggers.filter((t) => guest.avoid_ids.includes(t));
  if (reasons.length) return { state: 'conflict', reasons: [...new Set(reasons)] };
  if (tagged.length) return { state: 'caution', reasons: tagged.map((t) => `${triggerLabel(t)}? (your tag)`) };
  return { state: scanned ? 'safe' : 'unchecked', reasons: [] };
}

export interface DishLine { worst: CellState; text: string; /** `Aunt Sarah (Gluten): breadcrumbs` per issue. */ details: string[] }

/** The per-card safety line (B4.3): worst state first, then `for N of M guests`. */
export function dishLine(item: EventItem, guests: Guest[], recipeOf: (id: string) => Recipe | undefined): DishLine {
  const restricted = guests.filter((g) => g.avoid_ids.length);
  if (!restricted.length) return { worst: 'unchecked', text: guests.length ? 'No restrictions to check' : 'No guest cautions added', details: [] };
  const cells = restricted.map((g) => ({ g, cell: judge(item, g, item.recipe_id ? recipeOf(item.recipe_id) : undefined) }));
  const worst = cells.reduce<CellState>((w, c) => (WORST[c.cell.state] > WORST[w] ? c.cell.state : w), 'safe');
  const safeN = cells.filter((c) => c.cell.state === 'safe').length;
  const details = cells.flatMap(({ g, cell }) =>
    cell.reasons.map((r) => {
      const at = r.indexOf(': ');
      return at < 0 ? `${g.name} (${r})` : `${g.name} (${r.slice(0, at)}): ${r.slice(at + 2)}`;
    }),
  );
  const word = worst === 'conflict' ? '✕ Conflict' : worst === 'caution' ? '△ Caution' : worst === 'unchecked' ? 'ⓘ Not checked (idea)' : '⊙ Safe for all';
  return { worst, text: worst === 'safe' ? `${word} · ${safeN} of ${restricted.length} restricted guests` : `${word} · safe for ${safeN} of ${restricted.length} guests`, details };
}

export interface Gap { guest: string; course: EventCourse; safe: number; total: number }

/** Coverage (RB-6): per restricted guest and course with Confirmed dishes (Main always counts), how many are safe for them. */
export function coverage(items: EventItem[], guests: Guest[], recipeOf: (id: string) => Recipe | undefined): { all: Gap[]; gaps: Gap[] } {
  const confirmed = items.filter((i) => i.status === 'confirmed');
  const courses = EVENT_COURSES.filter((c) => c === 'Main' || confirmed.some((i) => i.course === c));
  const all: Gap[] = [];
  for (const g of guests.filter((x) => x.avoid_ids.length)) {
    for (const course of courses) {
      const dishes = confirmed.filter((i) => i.course === course);
      const safe = dishes.filter((i) => judge(i, g, i.recipe_id ? recipeOf(i.recipe_id) : undefined).state === 'safe').length;
      all.push({ guest: g.name, course, safe, total: dishes.length });
    }
  }
  return { all, gaps: all.filter((x) => x.safe === 0) };
}

export interface MatrixGuest { guest: Guest; rows: { item: EventItem; cell: Cell }[] }

/** Per-guest stacked cards (the 360 px layout of B4.3): every dish, Confirmed first, then Maybe. */
export function matrixByGuest(items: EventItem[], guests: Guest[], recipeOf: (id: string) => Recipe | undefined): MatrixGuest[] {
  const ordered = [...items.filter((i) => i.status === 'confirmed'), ...items.filter((i) => i.status === 'maybe')];
  return guests.filter((g) => g.avoid_ids.length).map((guest) => ({ guest, rows: ordered.map((item) => ({ item, cell: judge(item, guest, item.recipe_id ? recipeOf(item.recipe_id) : undefined) })) }));
}

export interface Summary { confirmed: number; maybe: number; planned: number; headcount: number | null; short: number | null }

export function summarize(items: EventItem[], headcount: number | null): Summary {
  const confirmed = items.filter((i) => i.status === 'confirmed');
  const planned = round(confirmed.reduce((s, i) => s + (i.servings ?? 0), 0), 1);
  return { confirmed: confirmed.length, maybe: items.length - confirmed.length, planned, headcount, short: headcount ? Math.max(0, headcount - planned) : null };
}

// ------------------------------------------------------------------ Send to EatWell (RB-6/RB-7)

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
 * Deterministic `transferId`: the same modal (same `nonce`) sending the same content always gets the same id, so a retry
 * is a no-op; opening the modal again gets a new nonce, so a deliberate second send goes through. Never over 64 characters.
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

export interface GroceryLine { qty?: number; unit?: string; name: string; sources: number }

const keyOf = (i: Ingredient): string => `${i.name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/s$/, '')}|${i.unit ?? ''}`;

/** Scaled ingredient lines of dishes, merged by name + unit (incompatible units stay separate). */
export function mergeIngredients(dishes: { recipe: Recipe; servings: number | null }[]): GroceryLine[] {
  const merged = new Map<string, GroceryLine>();
  for (const { recipe, servings } of dishes) {
    const factor = servings ? scaleFactor(recipe.yield_servings, servings) : 1;
    for (const ing of recipe.ingredients) {
      const k = keyOf(ing);
      const qty = ing.qty === undefined ? undefined : ing.qty * factor;
      const prev = merged.get(k);
      if (!prev) merged.set(k, { name: ing.name, ...(ing.unit ? { unit: ing.unit } : {}), ...(qty !== undefined ? { qty } : {}), sources: 1 });
      else {
        prev.sources++;
        if (qty !== undefined) prev.qty = (prev.qty ?? 0) + qty;
      }
    }
  }
  return [...merged.values()];
}

export const lineText = (l: GroceryLine): string => [l.qty === undefined ? '' : fmtQty(l.qty).text, l.unit ?? '', l.name].filter(Boolean).join(' ') + (l.sources > 1 ? ` (from ${l.sources} dishes)` : '');

export interface MenuRow { recipeId: string; name: string; servings: number }
export interface MenuPayload { transferId: string; targetDate: string; meal: string; eventTitle?: string; items: { recipeId: string; name: string; servings: number }[] }

/** `recipes.menu.send` payload; null when nothing is selected. Ideas are never included (no recipe). */
export function menuPayload(rows: MenuRow[], date: string, meal: string, eventTitle: string, nonce: string, scope: string): MenuPayload | null {
  const items = rows.filter((r) => r.recipeId && r.servings > 0).slice(0, MENU_MAX_ITEMS).map((r) => ({ recipeId: r.recipeId.slice(0, 200), name: r.name.slice(0, 200), servings: round(Math.min(r.servings, 100_000), 1) }));
  if (!items.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { transferId: transferId('menu', scope, { date, meal, items }, nonce), targetDate: date, meal, ...(eventTitle ? { eventTitle: eventTitle.slice(0, 200) } : {}), items };
}

export interface GroceryPayload { transferId: string; sourceLabel: string; items: { qty?: number; unit?: string; name: string }[] }

/** `recipes.groceries.send` payload; null when there are no lines. */
export function groceryPayload(lines: GroceryLine[], sourceLabel: string, nonce: string, scope: string): GroceryPayload | null {
  const items = lines.slice(0, GROCERIES_MAX_ITEMS).map((l) => ({ ...(l.qty !== undefined ? { qty: round(Math.min(l.qty, 100_000), 2) } : {}), ...(l.unit ? { unit: l.unit.slice(0, 200) } : {}), name: l.name.slice(0, 200) }));
  if (!items.length) return null;
  return { transferId: transferId('groc', scope, items, nonce), sourceLabel: sourceLabel.slice(0, 200), items };
}
