// Recipe Book bridge (SA-2026-016 RB-7/RB-8/RB-9, ADR-024 #10/#12, T-101): pure logic, unit-tested in plan.test.ts.
//  - core_recipes (read-only, projected by the server) → picker foods labelled "Recipe Book".
//  - durable bus events recipes.menu.send / recipes.groceries.send → eatwell_plan / eatwell_groceries rows,
//    deduplicated by transferId (delivery is at-least-once, so a replay must never write a second row).
//  - legacy eatwell_recipes → eatwell.recipes.export payloads (Recipe Book derives ids, so re-sending is safe).
// Bus payloads are untrusted: every field is validated and clamped here, and nothing is ever rendered as HTML.
import type { BusEvent } from '@superapp/sdk';
import { MEALS, parseYmd, ymd, type Loggable, type Meal } from './model.ts';
import { AISLES, aisleFor, itemKey, mergeIntoList, normalizeUpc, withUpc, type Aisle, type Grocery, type Ingredient, type PlanItem, type Recipe } from './plan.ts';

export const TOPIC_MENU_SEND = 'recipes.menu.send';
export const TOPIC_GROCERIES_SEND = 'recipes.groceries.send';
export const TOPIC_EXPORT = 'eatwell.recipes.export';
export const RECIPE_BOOK_LABEL = 'Recipe Book';
/** How many handled transfer ids EatWell remembers (most recent kept). The server purges events after 30 days. */
export const HANDLED_MAX = 200;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v: unknown, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined);

// ------------------------------------------------------------------ core_recipes → picker (RB-8)

export interface CoreRecipe {
  id?: string;
  recipe_id?: string;
  title?: string;
  yield_servings?: number;
  ingredients?: unknown;
  nutrition?: unknown;
  favorite?: boolean;
  deleted?: boolean;
}

/** `c:<recipe id>`: the ref of a Recipe Book recipe in EatWell's pickers, diary and plan. */
export const coreRef = (recipeId: string): string => `c:${recipeId}`;

/** Nutrition is per serving, in the projection's keys (`carb_g`; `carbs_g` is accepted too). Missing values stay missing. */
function nutritionOf(raw: unknown): Pick<Loggable, 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g' | 'sugar_g' | 'sodium_mg'> {
  const n = isObj(raw) ? raw : {};
  const out: ReturnType<typeof nutritionOf> = { kcal: Math.round(num(n.kcal, 20000) ?? 0) };
  const set = (k: 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g' | 'sugar_g' | 'sodium_mg', v: unknown, max: number) => {
    const x = num(v, max);
    if (x !== undefined) out[k] = x;
  };
  set('protein_g', n.protein_g, 2000);
  set('carbs_g', n.carbs_g ?? n.carb_g, 2000);
  set('fat_g', n.fat_g, 2000);
  set('fiber_g', n.fiber_g, 2000);
  set('sugar_g', n.sugar_g, 2000);
  set('sodium_mg', n.sodium_mg, 100000);
  return out;
}

/** Saved Recipe Book recipes as loggable foods; deleted or nameless rows are skipped. Never throws on odd rows. */
export function coreRecipeFoods(rows: readonly unknown[]): Loggable[] {
  const out: Loggable[] = [];
  for (const row of rows) {
    if (!isObj(row) || row.deleted === true) continue;
    const id = text(row.recipe_id, 40) || text(row.id, 40);
    const name = text(row.title, 120);
    if (!id || !name) continue;
    const ingredients = (Array.isArray(row.ingredients) ? row.ingredients : []).flatMap((i) => (isObj(i) && text(i.name, 120) ? [text(i.name, 120)] : [])).slice(0, 100);
    out.push({ ref: coreRef(id), name, brand: RECIPE_BOOK_LABEL, serving_label: '1 serving', source: 'recipe', favorite: row.favorite === true, ingredients, ...nutritionOf(row.nutrition) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------ bus inbox (RB-7, T-101)

/** One handled-event key per (topic, transferId): the bus treats the same id on another topic as a different event. */
export const transferKey = (topic: string, transferId: string): string => `${topic}|${transferId}`;

export const isHandled = (key: string, handled: Iterable<string>, rowKeys: Iterable<string | undefined>): boolean => {
  for (const h of handled) if (h === key) return true;
  for (const r of rowKeys) if (r === key) return true;
  return false;
};

/** The new handled list: oldest dropped past HANDLED_MAX, no repeats. */
export const rememberHandled = (handled: readonly string[], key: string): string[] => [...handled.filter((h) => h !== key), key].slice(-HANDLED_MAX);

export interface Ingested<Row> {
  key: string;
  rows: Row[];
  /** Existing open grocery items whose quantity should be raised (groceries only). */
  bump: { item: Grocery; qty: number }[];
  /** Items the event carried that were usable. */
  count: number;
}

export type MenuRow = Omit<PlanItem, 'id'> & { transfer_id: string };
export type GroceryRow = Omit<Grocery, 'id'> & { transfer_id: string };

const validDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(parseYmd(s)) === s;

/** recipes.menu.send → plan rows (scaled by servings). null when the event is not for us, is malformed, or was already handled. */
export function ingestMenu(ev: BusEvent, handled: readonly string[], plan: readonly (PlanItem & { transfer_id?: string })[]): Ingested<MenuRow> | null {
  if (ev.topic !== TOPIC_MENU_SEND || ev.sourceApp !== 'recipes' || !ev.transferId) return null;
  const key = transferKey(ev.topic, ev.transferId);
  if (isHandled(key, handled, plan.map((p) => p.transfer_id))) return null;
  const p = ev.payload;
  const date = text(p.targetDate, 10);
  const meal: Meal = (MEALS as readonly string[]).includes(text(p.meal, 20)) ? (text(p.meal, 20) as Meal) : 'dinner';
  if (!validDate(date) || !Array.isArray(p.items)) return { key, rows: [], bump: [], count: 0 };
  const rows: MenuRow[] = [];
  for (const raw of p.items.slice(0, 50)) {
    if (!isObj(raw)) continue;
    const id = text(raw.recipeId, 40);
    const name = text(raw.name, 120);
    const servings = typeof raw.servings === 'number' && Number.isFinite(raw.servings) && raw.servings > 0 && raw.servings <= 100 ? raw.servings : undefined;
    if (!id || !name || servings === undefined) continue;
    const { kcal, ...rest } = nutritionOf(raw.nutrition);
    const per = isObj(raw.nutrition) && num(raw.nutrition.kcal, 20000) !== undefined ? { kcal, ...rest } : rest;
    rows.push({ date, meal, name, servings, serving_label: '1 serving', recipe_id: '', food_ref: coreRef(id), ...per, transfer_id: key });
  }
  return { key, rows, bump: [], count: rows.length };
}

/**
 * A grocery item name from Recipe Book with its UPC split off. The bus item shape is fixed (contracts `GROCERY_ITEM`:
 * qty, unit, name, aisle; unknown keys are refused), so Recipe Book 0.3.0 sends a known UPC as EatWell's own
 * `;upc:<digits>` tag at the end of `name`. The tag is cut before the name is cleaned and shortened.
 */
export function splitUpcTag(raw: unknown): { name: string; upc: string | null } {
  const full = typeof raw === 'string' ? raw : '';
  const m = /;upc:([\d\s-]{8,20})\s*$/.exec(full);
  return { name: text(m ? full.slice(0, m.index) : full, 80), upc: m ? normalizeUpc(m[1]) : null };
}

/**
 * recipes.groceries.send → grocery rows, merged with the open list by name and unit (mergeIntoList + aisleFor).
 * A UPC sent with an item (splitUpcTag: products added to a Recipe Book event, ingredients added by barcode) rides on
 * the row's `source` as `;upc:<digits>` (withUpc), exactly like EatWell's own rows, so the store links search that
 * product (EW-14). The first valid UPC of merged repeats wins.
 */
export function ingestGroceries(ev: BusEvent, handled: readonly string[], list: readonly (Grocery & { transfer_id?: string })[]): Ingested<GroceryRow> | null {
  if (ev.topic !== TOPIC_GROCERIES_SEND || ev.sourceApp !== 'recipes' || !ev.transferId) return null;
  const key = transferKey(ev.topic, ev.transferId);
  if (isHandled(key, handled, list.map((g) => g.transfer_id))) return null;
  const p = ev.payload;
  if (!Array.isArray(p.items)) return { key, rows: [], bump: [], count: 0 };
  const label = text(p.sourceLabel, 60);
  // Merge repeats inside the event first, so two "milk" lines become one row.
  const needed = new Map<string, Ingredient & { aisle?: Aisle; upc?: string }>();
  for (const raw of p.items.slice(0, 200)) {
    if (!isObj(raw)) continue;
    const { name, upc } = splitUpcTag(raw.name);
    if (!name) continue;
    const unit = text(raw.unit, 20) || undefined;
    const qty = typeof raw.qty === 'number' && Number.isFinite(raw.qty) && raw.qty > 0 && raw.qty <= 100000 ? raw.qty : undefined;
    const aisle = (AISLES as readonly string[]).includes(text(raw.aisle, 20)) ? (text(raw.aisle, 20) as Aisle) : undefined;
    const k = itemKey(name, unit);
    const prev = needed.get(k);
    if (!prev) needed.set(k, { name, ...(unit ? { unit } : {}), ...(qty !== undefined ? { qty } : {}), ...(aisle ? { aisle } : {}), ...(upc ? { upc } : {}) });
    else {
      if (qty !== undefined) prev.qty = (prev.qty ?? 0) + qty;
      if (!prev.upc && upc) prev.upc = upc;
    }
  }
  const items = [...needed.values()];
  const { add, bump } = mergeIntoList([...list], items);
  const byKey = new Map(items.map((i) => [itemKey(i.name, i.unit), i]));
  const origin = label ? `recipes:${label}` : 'recipes';
  const rows: GroceryRow[] = add.map((g) => {
    const it = byKey.get(itemKey(g.name, g.unit));
    return { ...g, aisle: it?.aisle ?? g.aisle ?? aisleFor(g.name), source: withUpc(origin, it?.upc), transfer_id: key };
  });
  return { key, rows, bump, count: items.length };
}

// ------------------------------------------------------------------ legacy eatwell_recipes → Recipe Book (RB-9)

/** Per-event cap: core_events payloads are limited (16 KB server-side), Recipe Book takes up to 20 recipes per event. */
const EXPORT_PAYLOAD_BYTES = 12_000;
const EXPORT_MAX_ITEMS = 20;

/** FNV-1a, base 36: a short stable fingerprint of a payload. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export const legacyRecipes = (recipes: readonly Recipe[]): Recipe[] => recipes.filter((r) => !r.deleted && r.name);

/** Per-serving nutrients sent with each recipe (the eatwell_recipes nutrient fields). */
export const LEGACY_NUTRIENTS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sodium_mg'] as const;

/**
 * What a recipe looks like when it was sent: id + version. An edit (or an import) after a send changes it, so the
 * recipe counts as unsent again. Used for the once-per-launch automatic send (EW-16).
 */
export const sentKey = (r: Pick<Recipe, 'id' | 'version'>): string => `${r.id}@${r.version ?? 0}`;

/** Live recipes not yet sent to Recipe Book in their current version. */
export function unsentRecipes(recipes: readonly Recipe[], sent: Iterable<string>): Recipe[] {
  const done = new Set(sent);
  return legacyRecipes(recipes).filter((r) => !done.has(sentKey(r)));
}

/** Payloads for `eatwell.recipes.export`, split so each stays under the size cap. Recipe Book derives its ids from `id`. */
export function legacyExportPayloads(recipes: readonly Recipe[]): { transferId: string; payload: { items: Record<string, unknown>[] } }[] {
  const items = legacyRecipes(recipes).map((r) => {
    const o: Record<string, unknown> = { id: r.id, name: r.name.slice(0, 120), favorite: Boolean(r.favorite) };
    if (r.yield_servings) o.yield_servings = r.yield_servings;
    // Lossless (EW-16): notes in full, every ingredient line, all seven per-serving nutrients. Recipe Book accepts them all.
    if (r.notes) o.notes = r.notes;
    o.ingredients = (r.ingredients ?? []).map((i) => ({ name: i.name, ...(i.qty !== undefined ? { qty: i.qty } : {}), ...(i.unit ? { unit: i.unit } : {}) }));
    for (const k of LEGACY_NUTRIENTS) if (typeof r[k] === 'number') o[k] = r[k];
    return o;
  });
  const out: { transferId: string; payload: { items: Record<string, unknown>[] } }[] = [];
  let cur: Record<string, unknown>[] = [];
  let size = 0;
  const flush = () => {
    if (!cur.length) return;
    // Deterministic id: resending the same recipes is recognised as a duplicate by the bus. The content hash makes an
    // edited recipe (or a different set starting with the same recipe) a new transfer instead of a dropped duplicate.
    out.push({ transferId: `legacy-${String(out.length).padStart(2, '0')}-${String(cur[0]!.id).slice(0, 24)}-${fnv(JSON.stringify(cur))}`, payload: { items: cur } });
    cur = [];
    size = 0;
  };
  for (const it of items) {
    const n = JSON.stringify(it).length;
    if (cur.length && (size + n > EXPORT_PAYLOAD_BYTES || cur.length >= EXPORT_MAX_ITEMS)) flush();
    cur.push(it);
    size += n;
  }
  flush();
  return out;
}
