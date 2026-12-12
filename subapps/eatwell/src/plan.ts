// Meal plan and groceries (SA-2026-008 R3, inside EatWell): pure logic, unit-tested in plan.test.ts.
// Recipes hold ingredient lines; the plan puts recipes or foods on days; the grocery list is built
// from a week's plan (scaled by planned servings, merged by item and unit) plus manual items.
import { addDays, parseYmd, round, stem, ymd, type Meal, type Nutrients } from './model.ts';

export interface Ingredient {
  qty?: number;
  unit?: string;
  name: string;
}

export interface Recipe extends Partial<Nutrients> {
  id: string;
  version?: number;
  deleted?: boolean;
  name: string;
  /** Servings the recipe makes. Nutrients are per serving. */
  yield_servings?: number;
  ingredients?: Ingredient[];
  notes?: string;
  favorite?: boolean;
}

export interface PlanItem extends Partial<Nutrients> {
  id: string;
  version?: number;
  deleted?: boolean;
  date: string;
  meal: Meal;
  name: string;
  /** recipe id, builtin/db food ref, own food id, or empty for a note. */
  recipe_id?: string;
  food_ref?: string;
  servings?: number;
  serving_label?: string;
  /** Diary entry created from this item ("Log it"), so it is not logged twice. */
  logged_entry?: string;
}

export const AISLES = ['Produce', 'Meat & fish', 'Dairy & eggs', 'Bakery', 'Pantry', 'Frozen', 'Drinks', 'Other'] as const;
export type Aisle = (typeof AISLES)[number];

export interface Grocery {
  id: string;
  version?: number;
  deleted?: boolean;
  name: string;
  qty?: number;
  unit?: string;
  aisle?: Aisle;
  checked?: boolean;
  /**
   * 'plan:<week>' when added from a week's plan, 'manual', 'eatwell' (restock), or 'recipes:<label>' (Recipe Book, incl. its event planner).
   * 'ev:<event>' rows were written by EatWell 1.1.0's removed event planner and read like any other row.
   * A known UPC rides along as a `;upc:<digits>` suffix (EW-14): the server schema has no upc column, and `source`
   * (text, 40 chars) is the one field nothing else reads. Read it with upcOf(), write it with withUpc().
   */
  source?: string;
}

// ------------------------------------------------------------------ weeks (Monday first)

export function weekStart(date: string): string {
  const d = parseYmd(date);
  const dow = (d.getDay() + 6) % 7; // Mon=0
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow));
}
export const weekDays = (start: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(start, i));

// ------------------------------------------------------------------ ingredient lines

const UNIT_ALIASES: Record<string, string> = {
  cup: 'cup', cups: 'cup', c: 'cup',
  tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tbs: 'tbsp', tbl: 'tbsp',
  tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  g: 'g', gram: 'g', grams: 'g', kg: 'kg', kilogram: 'kg', kilograms: 'kg',
  ml: 'ml', l: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  can: 'can', cans: 'can', jar: 'jar', jars: 'jar', pkg: 'pkg', package: 'pkg', packages: 'pkg', pack: 'pkg', packs: 'pkg',
  clove: 'clove', cloves: 'clove', slice: 'slice', slices: 'slice', bunch: 'bunch', bunches: 'bunch',
  head: 'head', heads: 'head', pinch: 'pinch',
  gallon: 'gallon', gallons: 'gallon', gal: 'gallon', quart: 'quart', quarts: 'quart', qt: 'quart', pint: 'pint', pints: 'pint', pt: 'pint',
  stick: 'stick', sticks: 'stick', piece: 'piece', pieces: 'piece', loaf: 'loaf', loaves: 'loaf', box: 'box', boxes: 'box', dozen: 'dozen', bag: 'bag', bags: 'bag', bottle: 'bottle', bottles: 'bottle',
};
const VULGAR: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };

function parseQty(tokens: string[]): { qty?: number; used: number } {
  let qty = 0;
  let used = 0;
  for (const t of tokens.slice(0, 2)) {
    let v: number | null = null;
    const m = /^(\d+)?([¼½¾⅓⅔⅛])$/.exec(t);
    if (/^\d+([.,]\d+)?$/.test(t)) v = Number(t.replace(',', '.'));
    else if (/^\d+\/\d+$/.test(t)) {
      const [a, b] = t.split('/').map(Number);
      v = b ? a! / b : null;
    } else if (m) v = Number(m[1] ?? 0) + VULGAR[m[2]!]!;
    else if (/^\d+(-|–)\d+$/.test(t)) v = Number(t.split(/-|–/)[1]); // "2-3" → buy the larger
    if (v === null) break;
    // "1 1/2": a whole number followed by a fraction; never two whole numbers.
    if (used === 1 && Number.isInteger(v) && v >= 1) break;
    qty += v;
    used++;
  }
  return used ? { qty: round(qty, 3), used } : { used: 0 };
}

/** "1 1/2 cups brown rice" → { qty: 1.5, unit: 'cup', name: 'brown rice' }. Free text stays the name. */
export function parseIngredient(line: string): Ingredient | null {
  const text = line.replace(/\s+/g, ' ').trim().replace(/^[-•*]\s*/, '');
  if (!text) return null;
  const tokens = text.split(' ');
  const { qty, used } = parseQty(tokens);
  let i = used;
  let unit: string | undefined;
  const u = tokens[i]?.toLowerCase().replace(/\.$/, '');
  if (qty !== undefined && u && UNIT_ALIASES[u] && tokens.length > i + 1) {
    unit = UNIT_ALIASES[u];
    i++;
  }
  if (tokens[i]?.toLowerCase() === 'of') i++;
  const name = tokens.slice(i).join(' ').trim().slice(0, 80);
  if (!name) return qty === undefined ? null : { name: text.slice(0, 80) };
  return { ...(qty !== undefined ? { qty } : {}), ...(unit ? { unit } : {}), name };
}

const PLURAL_UNIT: Record<string, string> = { cup: 'cups', can: 'cans', jar: 'jars', clove: 'cloves', slice: 'slices', bunch: 'bunches', head: 'heads', bag: 'bags', bottle: 'bottles', gallon: 'gallons', quart: 'quarts', pint: 'pints', stick: 'sticks', piece: 'pieces', loaf: 'loaves', box: 'boxes', pinch: 'pinches' };

export function formatIngredient(g: { qty?: number; unit?: string; name: string }): string {
  const q = g.qty === undefined ? '' : fmtQty(g.qty);
  const unit = g.unit && g.qty !== undefined && g.qty > 1 ? (PLURAL_UNIT[g.unit] ?? g.unit) : g.unit;
  return [q, unit, g.name].filter(Boolean).join(' ');
}

export function fmtQty(n: number): string {
  const whole = Math.floor(n);
  const frac = n - whole;
  const near = (x: number) => Math.abs(frac - x) < 0.02;
  const f = near(0.25) ? '¼' : near(0.5) ? '½' : near(0.75) ? '¾' : near(1 / 3) ? '⅓' : near(2 / 3) ? '⅔' : '';
  if (frac < 0.02) return String(whole);
  if (f) return whole ? `${whole}${f}` : f;
  return String(round(n, 2));
}

// ------------------------------------------------------------------ aisles

const AISLE_WORDS: [Aisle, string[]][] = [
  ['Frozen', ['frozen', 'ice cream', 'popsicle']],
  ['Drinks', ['juice', 'soda', 'water', 'coffee', 'tea', 'beer', 'wine', 'kombucha', 'seltzer']],
  ['Dairy & eggs', ['milk', 'cheese', 'yogurt', 'yoghurt', 'butter', 'cream', 'egg', 'cheddar', 'mozzarella', 'parmesan', 'feta', 'kefir', 'half and half']],
  ['Meat & fish', ['chicken', 'beef', 'pork', 'turkey', 'bacon', 'sausage', 'ham', 'steak', 'lamb', 'salmon', 'tuna', 'cod', 'shrimp', 'fish', 'tilapia', 'ground']],
  ['Bakery', ['bread', 'bagel', 'bun', 'roll', 'tortilla', 'pita', 'naan', 'croissant', 'muffin', 'baguette', 'sourdough']],
  ['Produce', ['apple', 'banana', 'orange', 'lemon', 'lime', 'berry', 'strawberr', 'blueberr', 'grape', 'melon', 'avocado', 'tomato', 'potato', 'onion', 'garlic', 'carrot', 'celery', 'lettuce', 'spinach', 'kale', 'broccoli', 'cauliflower', 'pepper', 'cucumber', 'zucchini', 'squash', 'mushroom', 'herb', 'cilantro', 'parsley', 'basil', 'ginger', 'scallion', 'green onion', 'cabbage', 'corn', 'peach', 'pear', 'mango', 'pineapple', 'salad', 'asparagus', 'bean sprout', 'green bean']],
  ['Pantry', ['rice', 'pasta', 'noodle', 'flour', 'sugar', 'salt', 'oil', 'vinegar', 'sauce', 'broth', 'stock', 'bean', 'lentil', 'oat', 'cereal', 'spice', 'cumin', 'paprika', 'honey', 'syrup', 'peanut butter', 'jam', 'canned', 'can ', 'cracker', 'chip', 'nut', 'almond', 'quinoa', 'couscous', 'soy', 'ketchup', 'mustard', 'mayo', 'salsa', 'baking', 'vanilla', 'cocoa', 'chocolate', 'tomato paste']],
];

export function aisleFor(name: string): Aisle {
  const n = ` ${name.toLowerCase()} `;
  if (/\bfrozen\b/.test(n)) return 'Frozen';
  if (/\bcanned\b|\bdried\b|\bpaste\b/.test(n)) return 'Pantry';
  for (const [aisle, words] of AISLE_WORDS) if (words.some((w) => n.includes(w))) return aisle;
  return 'Other';
}

// ------------------------------------------------------------------ plan → groceries

/** Normalised identity for merging: singular words, lowercase, no punctuation. */
export const itemKey = (name: string, unit?: string) =>
  `${name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean).map(stem).join(' ')}|${unit ?? ''}`;

/**
 * Ingredients needed for the planned recipes in [start, start+6], scaled by planned servings /
 * recipe yield and merged by item and unit. Items without a quantity merge by name only.
 */
export function groceriesForWeek(plan: PlanItem[], recipes: Recipe[], start: string): Ingredient[] {
  const end = addDays(start, 6);
  const byId = new Map(recipes.filter((r) => !r.deleted).map((r) => [r.id, r]));
  const merged = new Map<string, Ingredient>();
  for (const p of plan) {
    if (p.deleted || p.date < start || p.date > end || !p.recipe_id) continue;
    const r = byId.get(p.recipe_id);
    if (!r?.ingredients?.length) continue;
    const factor = (p.servings ?? 1) / Math.max(1, r.yield_servings ?? 1);
    for (const ing of r.ingredients) {
      const key = itemKey(ing.name, ing.unit);
      const prev = merged.get(key);
      const qty = ing.qty === undefined ? undefined : ing.qty * factor;
      if (!prev) merged.set(key, { name: ing.name, ...(ing.unit ? { unit: ing.unit } : {}), ...(qty !== undefined ? { qty } : {}) });
      else if (qty !== undefined) prev.qty = (prev.qty ?? 0) + qty;
    }
  }
  return [...merged.values()].map((g) => (g.qty === undefined ? g : { ...g, qty: roundUpQty(g.qty, g.unit) }));
}

/** Shopping quantities: whole items and packages round up; measures keep a quarter step. */
function roundUpQty(q: number, unit?: string): number {
  if (!unit || ['can', 'jar', 'pkg', 'bag', 'bottle', 'head', 'bunch', 'clove', 'slice', 'dozen', 'stick', 'piece', 'loaf', 'box'].includes(unit)) return Math.ceil(q - 1e-9);
  if (unit === 'g' || unit === 'ml') return Math.ceil(q);
  return Math.ceil(q * 4 - 1e-9) / 4;
}

/**
 * Which plan-derived items to add to the list: skips anything already on the list unchecked with
 * the same name and unit (the owner may have added it by hand), and tops up the quantity instead.
 */
export function mergeIntoList(list: Grocery[], needed: Ingredient[]): { add: Omit<Grocery, 'id'>[]; bump: { item: Grocery; qty: number }[] } {
  const open = new Map(list.filter((g) => !g.deleted && !g.checked).map((g) => [itemKey(g.name, g.unit), g]));
  const add: Omit<Grocery, 'id'>[] = [];
  const bump: { item: Grocery; qty: number }[] = [];
  for (const n of needed) {
    const have = open.get(itemKey(n.name, n.unit));
    if (!have) add.push({ name: n.name, ...(n.unit ? { unit: n.unit } : {}), ...(n.qty !== undefined ? { qty: n.qty } : {}), aisle: aisleFor(n.name), checked: false });
    else if (n.qty !== undefined && (have.qty ?? 0) < n.qty) bump.push({ item: have, qty: n.qty });
  }
  return { add, bump };
}

export function groupByAisle(list: Grocery[]): { aisle: Aisle; items: Grocery[] }[] {
  const live = list.filter((g) => !g.deleted);
  return AISLES.map((aisle) => ({
    aisle,
    items: live
      .filter((g) => (g.aisle && (AISLES as readonly string[]).includes(g.aisle) ? g.aisle : aisleFor(g.name)) === aisle)
      .sort((a, b) => Number(Boolean(a.checked)) - Number(Boolean(b.checked)) || a.name.localeCompare(b.name)),
  })).filter((g) => g.items.length);
}

/** Planned calories for a day (planned servings × per-serving kcal). */
export function plannedKcal(plan: PlanItem[], date: string): number {
  return plan.filter((p) => !p.deleted && p.date === date).reduce((s, p) => s + (p.kcal ?? 0) * (p.servings ?? 1), 0);
}

/** Copy a week's plan onto another week (same weekday and meal), without the "logged" link. */
export function copyWeek(plan: PlanItem[], from: string, to: string): Omit<PlanItem, 'id'>[] {
  const end = addDays(from, 6);
  const shift = Math.round((parseYmd(to).getTime() - parseYmd(from).getTime()) / 864e5);
  return plan
    .filter((p) => !p.deleted && p.date >= from && p.date <= end)
    .map(({ id: _id, version: _v, deleted: _d, logged_entry: _l, ...rest }) => ({ ...rest, date: addDays(rest.date, shift) }));
}

// ------------------------------------------------------------------ grocery store links (P2-4 S4, T-91)

export const GROCERY_STORES = [
  { id: 'target', label: 'Target' },
  { id: 'shaws', label: "Shaw's" },
] as const;
export type GroceryStoreId = (typeof GROCERY_STORES)[number]['id'];

/** An item name as it is searched and announced: control characters dropped, spaces collapsed, 100 characters at most. */
export function cleanSearchName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).trim();
}

const STORE_SEARCH: Record<GroceryStoreId, string> = {
  target: 'https://www.target.com/s?searchTerm=',
  shaws: 'https://www.shaws.com/shop/search-results.html?q=',
};

/**
 * A barcode as stores index it: digits only, 8 to 14 of them. An EAN-13 with a leading 0 (how Open Food Facts
 * returns US products) becomes its 12-digit UPC-A. null for anything else.
 */
export function normalizeUpc(code: string | null | undefined): string | null {
  const d = String(code ?? '').replace(/[\s-]/g, '');
  if (!/^\d{8,14}$/.test(d)) return null;
  if (d.length === 13 && d.startsWith('0')) return d.slice(1);
  if (d.length === 14 && d.startsWith('00')) return d.slice(2);
  return d;
}

const SOURCE_MAX = 40;
const UPC_TAG = /(?:^|;)upc:(\d{8,14})$/;

/** The UPC carried on a grocery row (`source` suffix), or null. */
export function upcOf(g: { source?: string }): string | null {
  const m = UPC_TAG.exec(g.source ?? '');
  return m ? normalizeUpc(m[1]) : null;
}

/** `source` with a UPC attached (replacing any earlier one); the origin part is cut so the whole fits 40 characters. */
export function withUpc(source: string | undefined, upc: string | null | undefined): string {
  const base = (source ?? '').replace(UPC_TAG, '');
  const code = normalizeUpc(upc);
  if (!code) return base.slice(0, SOURCE_MAX);
  const tag = `upc:${code}`;
  const room = SOURCE_MAX - tag.length - 1;
  const head = base.slice(0, Math.max(0, room)).trim();
  return head ? `${head};${tag}` : tag;
}

/** The UPC from a food ref of a packaged food (`off:<barcode>`), or null. */
export const upcFromRef = (ref: string | undefined): string | null => (ref?.startsWith('off:') ? normalizeUpc(ref.slice(4)) : null);

/**
 * Fixed https: search link for a store (T-91). With a known UPC the link searches that exact product number
 * (EW-14) and carries nothing else; otherwise only the item's name goes in it. null when there is neither.
 */
export function storeSearchUrl(store: GroceryStoreId, name: string, upc?: string | null): string | null {
  const code = normalizeUpc(upc);
  if (code) return STORE_SEARCH[store] + code;
  const cleaned = cleanSearchName(name);
  return cleaned ? STORE_SEARCH[store] + encodeURIComponent(cleaned) : null;
}
