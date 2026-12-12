// Recipe Book pure model (SA-2026-016 R1, RB-3/RB-4): types, ingredient lines, the serving scaler,
// YouTube step links, the library filter and the dietary engine glue. No DOM, no network, no clock.
// Flags come from @superapp/nutrition, the one engine EatWell uses too, so the apps never disagree (T-103).
import { FODMAP_IDS, flagsFor, TOP9_IDS, TRIGGER_BY_ID, TRIGGERS, type Scannable } from '@superapp/nutrition';

export const COLLECTION = 'recipes_recipes';
export const PROFILE_COLLECTION = 'core_dietary_profile';

export const COURSES = ['Breakfast', 'Lunch', 'Dinner', 'Side', 'Dessert', 'Drink', 'Snack'] as const;
export type Course = (typeof COURSES)[number];

export type SourceKind = 'web' | 'youtube' | 'paste' | 'manual';

/** Label nutrients per 100 g (sodium in mg), as the packaged-food lookup returns them (contracts `FoodProduct`). */
export interface Per100 {
  kcal: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
  fiber_g?: number;
  sugar_g?: number;
  sodium_mg?: number;
}

/** A packaged product an ingredient was added from by barcode (UPC/EAN). Stored inside the ingredient line. */
export interface ProductInfo {
  /** 8 to 14 digits, no spaces. */
  upc: string;
  /** Product name and brand from the label (may be empty when the barcode was unknown). */
  name?: string;
  brand?: string;
  per100?: Per100;
  serving?: { label: string; grams: number };
  /** Label ingredients, capped, so allergen and trigger checks can see inside the package. */
  label?: string[];
}

export interface Ingredient {
  qty?: number;
  unit?: string;
  name: string;
  note?: string;
  group?: string;
  product?: ProductInfo;
}

/** Per-serving nutrition, in the keys the core_recipes projection and EatWell's picker read (`carb_g`). */
export const NUTRITION_KEYS = ['kcal', 'protein_g', 'carb_g', 'fat_g', 'fiber_g', 'sugar_g', 'sodium_mg'] as const;
export type NutritionKey = (typeof NUTRITION_KEYS)[number];
export type RecipeNutrition = Partial<Record<NutritionKey, number>>;
export const NUTRITION_MAX: Record<NutritionKey, number> = { kcal: 20000, protein_g: 2000, carb_g: 2000, fat_g: 2000, fiber_g: 1000, sugar_g: 2000, sodium_mg: 100000 };

export interface Step {
  text: string;
  timestamp_s?: number;
}

export interface Recipe {
  id: string;
  title: string;
  yield_servings: number | null;
  prep_min: number | null;
  cook_min: number | null;
  course: string;
  tags: string[];
  ingredients: Ingredient[];
  steps: Step[];
  source_kind: SourceKind;
  source_url: string;
  source_author: string;
  notes: string;
  dietary_notes: string;
  favorite: boolean;
  /** Per serving; kept from EatWell's legacy recipes (RB-9) and carried through edits. */
  nutrition?: RecipeNutrition;
}

/** What the Draft Review sheet edits and `data.create` saves (no id yet). */
export type RecipeInput = Omit<Recipe, 'id'>;

export const LIMITS = { title: 120, ingredient: 120, step: 500, servingsMax: 99 } as const;

// ------------------------------------------------------------------ rows from the mirror

const str = (v: unknown, max = 8000): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const inRange = (v: unknown, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined);

export const PRODUCT_LIMITS = { name: 120, brand: 80, servingLabel: 60, labelItems: 30, labelItem: 80, labelChars: 600 } as const;
export const UPC_PATTERN = /^\d{8,14}$/;

/** Typed barcode text → digits, or null when it is not 8 to 14 digits once spaces and dashes are gone. */
export function cleanUpc(text: string): string | null {
  const t = text.replace(/[\s-]/g, '');
  return UPC_PATTERN.test(t) ? t : null;
}

/** Label ingredients, bounded by count, length and total size (the ingredients JSON field is 32 KB per recipe). */
export function capLabel(lines: readonly unknown[]): string[] {
  const out: string[] = [];
  let total = 0;
  for (const l of lines.slice(0, PRODUCT_LIMITS.labelItems)) {
    const t = typeof l === 'string' ? l.replace(/\s+/g, ' ').trim().slice(0, PRODUCT_LIMITS.labelItem) : '';
    if (!t) continue;
    if (total + t.length > PRODUCT_LIMITS.labelChars) break;
    out.push(t);
    total += t.length;
  }
  return out;
}

/** Defensive read of a stored or looked-up product; null when it has no valid barcode. */
export function normalizeProduct(v: unknown): ProductInfo | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const p = v as Record<string, unknown>;
  const upc = typeof p.upc === 'string' ? cleanUpc(p.upc) : null;
  if (!upc) return null;
  const out: ProductInfo = { upc };
  const name = str(p.name, PRODUCT_LIMITS.name).trim();
  const brand = str(p.brand, PRODUCT_LIMITS.brand).trim();
  if (name) out.name = name;
  if (brand) out.brand = brand;
  if (p.per100 && typeof p.per100 === 'object') {
    const n = p.per100 as Record<string, unknown>;
    const kcal = inRange(n.kcal, 1000);
    if (kcal !== undefined) {
      const per: Per100 = { kcal };
      for (const [k, max] of [['protein_g', 100], ['carbs_g', 100], ['fat_g', 100], ['fiber_g', 100], ['sugar_g', 100], ['sodium_mg', 100_000]] as const) {
        const x = inRange(n[k], max);
        if (x !== undefined) per[k] = x;
      }
      out.per100 = per;
    }
  }
  if (p.serving && typeof p.serving === 'object') {
    const s = p.serving as Record<string, unknown>;
    const label = str(s.label, PRODUCT_LIMITS.servingLabel).trim();
    const grams = num(s.grams);
    if (label && grams !== null && grams <= 100_000) out.serving = { label, grams };
  }
  if (Array.isArray(p.label)) {
    const label = capLabel(p.label);
    if (label.length) out.label = label;
  }
  return out;
}

/** Per-serving nutrition with only known keys in range; undefined when nothing is left. `carbs_g` is read as `carb_g`. */
export function normalizeNutrition(v: unknown): RecipeNutrition | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const n = v as Record<string, unknown>;
  const out: RecipeNutrition = {};
  for (const k of NUTRITION_KEYS) {
    const x = inRange(k === 'carb_g' ? (n.carb_g ?? n.carbs_g) : n[k], NUTRITION_MAX[k]);
    if (x !== undefined) out[k] = x;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Defensive read of a synced row: anything malformed becomes an empty field, never a crash. */
export function normalizeRecipe(row: unknown): Recipe {
  const r = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>;
  const ingredients: Ingredient[] = (Array.isArray(r.ingredients) ? r.ingredients : []).flatMap((x: unknown) => {
    if (!x || typeof x !== 'object') return [];
    const i = x as Record<string, unknown>;
    const name = str(i.name, LIMITS.ingredient).trim();
    if (!name) return [];
    const qty = num(i.qty);
    const out: Ingredient = { name };
    if (qty !== null) out.qty = qty;
    if (str(i.unit, 20)) out.unit = str(i.unit, 20);
    if (str(i.note, 200)) out.note = str(i.note, 200);
    if (str(i.group, 80)) out.group = str(i.group, 80);
    const product = normalizeProduct(i.product);
    if (product) out.product = product;
    return [out];
  });
  const steps: Step[] = (Array.isArray(r.steps) ? r.steps : []).flatMap((x: unknown) => {
    if (!x || typeof x !== 'object') return [];
    const s = x as Record<string, unknown>;
    const text = str(s.text, LIMITS.step).trim();
    if (!text) return [];
    const t = s.timestamp_s;
    return [typeof t === 'number' && Number.isInteger(t) && t >= 0 && t < 86_400 ? { text, timestamp_s: t } : { text }];
  });
  const kind = r.source_kind;
  const nutrition = normalizeNutrition(r.nutrition);
  return {
    id: str(r.id, 40),
    title: str(r.title, LIMITS.title) || 'Untitled recipe',
    yield_servings: num(r.yield_servings),
    prep_min: num(r.prep_min),
    cook_min: num(r.cook_min),
    course: str(r.course, 40),
    tags: (Array.isArray(r.tags) ? r.tags : []).filter((t): t is string => typeof t === 'string').slice(0, 20),
    ingredients,
    steps,
    source_kind: kind === 'web' || kind === 'youtube' || kind === 'paste' ? kind : 'manual',
    source_url: isHttpsUrl(r.source_url) ? (r.source_url as string) : '',
    source_author: str(r.source_author, 120),
    notes: str(r.notes),
    dietary_notes: str(r.dietary_notes, 2000),
    favorite: r.favorite === true,
    ...(nutrition ? { nutrition } : {}),
  };
}

export function emptyInput(): RecipeInput {
  return { title: '', yield_servings: null, prep_min: null, cook_min: null, course: '', tags: [], ingredients: [], steps: [], source_kind: 'manual', source_url: '', source_author: '', notes: '', dietary_notes: '', favorite: false };
}

/** The fields `data.create` / `data.update` take; empty optionals are omitted so the schema's limits hold. */
export function toRecord(r: RecipeInput): Record<string, unknown> {
  const out: Record<string, unknown> = {
    title: r.title.trim().slice(0, LIMITS.title),
    course: r.course,
    tags: r.tags,
    ingredients: r.ingredients.map((i) => ({ ...i, name: i.name.trim().slice(0, LIMITS.ingredient) })).filter((i) => i.name),
    steps: r.steps.map((s) => ({ ...s, text: s.text.trim().slice(0, LIMITS.step) })).filter((s) => s.text),
    source_kind: r.source_kind,
    source_url: isHttpsUrl(r.source_url) ? r.source_url : '',
    source_author: r.source_author,
    notes: r.notes,
    dietary_notes: r.dietary_notes,
    favorite: r.favorite,
  };
  if (r.yield_servings !== null) out.yield_servings = r.yield_servings;
  if (r.prep_min !== null) out.prep_min = r.prep_min;
  if (r.cook_min !== null) out.cook_min = r.cook_min;
  if (r.nutrition && Object.keys(r.nutrition).length) out.nutrition = r.nutrition;
  out.ingredients = fitIngredients(out.ingredients as Ingredient[]);
  return out;
}

/** The ingredients JSON field holds 32 KB (server migration 1766700000). */
export const INGREDIENTS_MAX_BYTES = 32_000;
const fits = (list: Ingredient[]): boolean => JSON.stringify(list).length <= INGREDIENTS_MAX_BYTES;

/**
 * Keeps barcode details inside the 32 KB field: label lists go first, then a product name that only repeats the
 * line's name. The barcode, brand, nutrients and serving always stay. Past that, `saveBlocker` asks for fewer lines.
 */
export function fitIngredients(list: Ingredient[]): Ingredient[] {
  if (fits(list)) return list;
  const noLabels = list.map((i) => {
    if (!i.product?.label) return i;
    const { label: _label, ...product } = i.product;
    return { ...i, product };
  });
  if (fits(noLabels)) return noLabels;
  return noLabels.map((i) => {
    if (!i.product?.name || i.product.name !== i.name) return i;
    const { name: _name, ...product } = i.product;
    return { ...i, product };
  });
}

/** A new ingredient line from a barcode lookup: the label name, the product kept on the line, quantity left to the cook. */
export function ingredientFromProduct(p: { barcode: string | null; name: string; brand: string; per100: Per100; serving: { label: string; grams: number } | null; ingredients: string[] }, code: string): Ingredient {
  const product = normalizeProduct({ upc: p.barcode ?? code, name: p.name, brand: p.brand, per100: p.per100, serving: p.serving, label: p.ingredients }) ?? { upc: code };
  const name = (product.name ?? '').slice(0, LIMITS.ingredient);
  return { name, product };
}

/** "UPC 0818290011565 · Demo Dairy · 80 kcal per 100 g · 1 container (150 g)": the product line shown under an ingredient. */
export function productLine(p: ProductInfo): string {
  return [
    `UPC ${p.upc}`,
    p.brand ?? '',
    p.name ?? '',
    p.per100 ? `${round(p.per100.kcal, 0)} kcal per 100 g` : '',
    p.serving ? `serving ${p.serving.label}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "Per serving: 520 kcal · protein 30 g · carbs 60 g · fat 12 g". */
export function nutritionLine(n: RecipeNutrition): string {
  const parts: string[] = [];
  if (n.kcal !== undefined) parts.push(`${round(n.kcal, 0)} kcal`);
  const g = (k: NutritionKey, label: string, unit = 'g') => n[k] !== undefined && parts.push(`${label} ${round(n[k]!, 1)} ${unit}`);
  g('protein_g', 'protein');
  g('carb_g', 'carbs');
  g('fat_g', 'fat');
  g('fiber_g', 'fiber');
  g('sugar_g', 'sugar');
  g('sodium_mg', 'sodium', 'mg');
  return parts.length ? `Per serving: ${parts.join(' · ')}` : '';
}

/** Why Save is disabled, or null when it can go ahead (B3). */
export function saveBlocker(r: RecipeInput): string | null {
  if (!r.title.trim()) return 'Add a title and at least one ingredient or step';
  if (!r.ingredients.some((i) => i.name.trim()) && !r.steps.some((s) => s.text.trim())) return 'Add a title and at least one ingredient or step';
  if (!fits(fitIngredients(r.ingredients))) return 'Too many ingredient details to save: remove some lines';
  return null;
}

export function isHttpsUrl(v: unknown): boolean {
  if (typeof v !== 'string' || v.length === 0 || v.length > 2048 || /\s/.test(v)) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && u.hostname !== '' && u.username === '' && u.password === '';
  } catch {
    return false;
  }
}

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
  head: 'head', heads: 'head', pinch: 'pinch', dash: 'dash',
  gallon: 'gallon', gallons: 'gallon', quart: 'quart', quarts: 'quart', qt: 'quart', pint: 'pint', pints: 'pint',
  stick: 'stick', sticks: 'stick', piece: 'piece', pieces: 'piece', bag: 'bag', bags: 'bag', bottle: 'bottle', bottles: 'bottle',
};
const PLURAL_UNIT: Record<string, string> = { cup: 'cups', can: 'cans', jar: 'jars', clove: 'cloves', slice: 'slices', bunch: 'bunches', head: 'heads', bag: 'bags', bottle: 'bottles', gallon: 'gallons', quart: 'quarts', pint: 'pints', stick: 'sticks', piece: 'pieces', pinch: 'pinches', dash: 'dashes', pkg: 'pkgs' };
const VULGAR: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };

export const round = (n: number, d = 2): number => Math.round(n * 10 ** d) / 10 ** d;

function readQty(tokens: string[]): { qty?: number; used: number } {
  let qty = 0;
  let used = 0;
  for (const t of tokens.slice(0, 2)) {
    let v: number | null = null;
    const m = /^(\d+)?([¼½¾⅓⅔⅛⅜⅝⅞])$/.exec(t);
    if (/^\d+([.,]\d+)?$/.test(t)) v = Number(t.replace(',', '.'));
    else if (/^\d+\/\d+$/.test(t)) {
      const [a, b] = t.split('/').map(Number);
      v = b ? a! / b : null;
    } else if (m) v = Number(m[1] ?? 0) + VULGAR[m[2]!]!;
    else if (/^\d+(-|–)\d+$/.test(t)) v = Number(t.split(/-|–/)[1]); // a range "2-3": use the larger
    if (v === null) break;
    if (used === 1 && Number.isInteger(v) && v >= 1) break; // never two whole numbers
    qty += v;
    used++;
  }
  return used ? { qty: round(qty, 3), used } : { used: 0 };
}

/** "1 1/2 cups brown rice, rinsed" → { qty: 1.5, unit: 'cup', name: 'brown rice', note: 'rinsed' }. Free text stays the name. */
export function parseIngredient(line: string): Ingredient | null {
  const text = line.replace(/\s+/g, ' ').trim().replace(/^[-•*▢☐□]\s*/, '');
  if (!text) return null;
  const tokens = text.split(' ');
  const { qty, used } = readQty(tokens);
  let i = used;
  let unit: string | undefined;
  const u = tokens[i]?.toLowerCase().replace(/\.$/, '');
  if (qty !== undefined && u && UNIT_ALIASES[u] && tokens.length > i + 1) {
    unit = UNIT_ALIASES[u];
    i++;
  }
  if (tokens[i]?.toLowerCase() === 'of') i++;
  let name = tokens.slice(i).join(' ').trim();
  let note: string | undefined;
  const comma = name.indexOf(',');
  if (comma > 0 && comma < name.length - 1) {
    note = name.slice(comma + 1).trim().slice(0, 200);
    name = name.slice(0, comma).trim();
  }
  name = name.slice(0, LIMITS.ingredient);
  if (!name) return qty === undefined ? null : { name: text.slice(0, LIMITS.ingredient) };
  return { ...(qty !== undefined ? { qty } : {}), ...(unit ? { unit } : {}), name, ...(note ? { note } : {}) };
}

/** The Quantity box: '' → undefined (no quantity), "1 1/2" or "1½" → 1.5, anything else → null (invalid). */
export function parseQtyText(text: string): number | null | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const tokens = t.split(/\s+/);
  const { qty, used } = readQty(tokens);
  return qty !== undefined && used === tokens.length && qty > 0 && qty <= 100_000 ? qty : null;
}

export type Route = { kind: 'recipe'; id: string } | { kind: 'import'; url: string } | null;

/** Deep links `/recipe/:id` and `/import?url`. Route text is untrusted: it only selects a screen or prefills a field (T-66). */
export function parseRoute(route: string): Route {
  const m = /^\/recipe\/([A-Za-z0-9]{1,40})$/.exec(route);
  if (m) return { kind: 'recipe', id: m[1]! };
  if (route.startsWith('/import')) {
    const q = route.indexOf('?');
    const url = q < 0 ? null : new URLSearchParams(route.slice(q + 1)).get('url');
    return { kind: 'import', url: url && isHttpsUrl(url) ? url : '' };
  }
  return null;
}

const EIGHTHS:[number, string][] = [[0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.375, '⅜'], [0.5, '½'], [0.625, '⅝'], [2 / 3, '⅔'], [0.75, '¾'], [0.875, '⅞']];

/** A quantity as clean text (`1½`, `¾`); `exact` is false when it had to be rounded to the nearest ⅛ (B2.1 "about"). */
export function fmtQty(n: number): { text: string; exact: boolean } {
  if (!(n > 0)) return { text: '0', exact: true };
  const whole = Math.floor(n + 1e-9);
  const frac = n - whole;
  if (whole > 0 && frac < 0.02) return { text: String(whole), exact: frac < 0.005 };
  if (frac > 0.94) return { text: String(whole + 1), exact: false };
  let best = EIGHTHS[0]!;
  for (const e of EIGHTHS) if (Math.abs(frac - e[0]) < Math.abs(frac - best[0])) best = e;
  const exact = Math.abs(frac - best[0]) < 0.01;
  if (!exact && n >= 10) return { text: String(Math.round(n)), exact: false };
  return { text: `${whole || ''}${best[1]}`, exact };
}

export interface ScaledLine { text: string; approx: boolean }

/** One ingredient at `factor`× as display text. Unitless lines with no quantity are returned as written, never dropped. */
export function scaleIngredient(ing: Ingredient, factor = 1): ScaledLine {
  const note = ing.note ? `, ${ing.note}` : '';
  if (ing.qty === undefined) return { text: `${ing.name}${note}`, approx: false };
  const q = fmtQty(ing.qty * factor);
  const total = ing.qty * factor;
  const unit = ing.unit ? (total > 1 ? (PLURAL_UNIT[ing.unit] ?? ing.unit) : ing.unit) : '';
  return { text: [q.text, unit, ing.name].filter(Boolean).join(' ') + note, approx: !q.exact };
}

// ------------------------------------------------------------------ serving scaler

export const SCALE_PRESETS = [
  { label: '½×', factor: 0.5 },
  { label: '1×', factor: 1 },
  { label: '1.5×', factor: 1.5 },
  { label: '2×', factor: 2 },
] as const;

/** Parses the Servings box: whole 1–99, else null (the UI keeps the last valid value and says `Enter 1 to 99`). */
export function parseServings(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,2}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= LIMITS.servingsMax ? n : null;
}

/** Multiplier for a target serving count; 1 when the recipe has no stated yield. */
export function scaleFactor(base: number | null, target: number): number {
  return base && base > 0 ? target / base : target;
}

export const fmtFactor = (f: number): string => `${round(f, 2)}×`;

// ------------------------------------------------------------------ time and YouTube

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** "0:42", "1:02:03" or plain seconds → seconds; null when invalid. */
export function parseClock(text: string): number | null {
  const t = text.trim();
  if (/^\d{1,5}$/.test(t)) return Number(t);
  const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return null;
  const sec = Number(m[3]);
  const min = Number(m[2]);
  if (sec > 59 || (m[1] !== undefined && min > 59)) return null;
  return Number(m[1] ?? 0) * 3600 + min * 60 + sec;
}

const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** The 11-character video id of a watch / youtu.be / shorts link, or null (T-100: strict host allowlist). */
export function youtubeId(url: string): string | null {
  if (!isHttpsUrl(url)) return null;
  const u = new URL(url);
  if (!YT_HOSTS.has(u.hostname)) return null;
  const id =
    u.hostname === 'youtu.be'
      ? (u.pathname.slice(1).split('/')[0] ?? null)
      : u.pathname === '/watch'
        ? u.searchParams.get('v')
        : (/^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[1] ?? null);
  return id && YT_ID.test(id) ? id : null;
}

/** `https://youtu.be/<id>?t=<int>` for a step; built only from a validated id and an integer (never free text). */
export function stepLink(sourceUrl: string, seconds: number | undefined): string | null {
  const id = youtubeId(sourceUrl);
  if (!id || seconds === undefined || !Number.isInteger(seconds) || seconds < 0 || seconds > 86_400) return null;
  return `https://youtu.be/${id}?t=${seconds}`;
}

export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

// ------------------------------------------------------------------ dietary engine (RB-4)

export type FlagKind = 'FODMAP' | 'Allergen' | 'Sensitivity';

export interface IngredientFlag {
  id: string;
  kind: FlagKind;
  label: string;
  /** Glyph + words, never colour alone: `◆ FODMAP · Fructans (garlic)`. */
  text: string;
  avoided: boolean;
}

/** Gentle culinary swap ideas (cooking hints, not guarantees; always shown secondary to the flag). */
export const SWAPS: Record<string, string> = {
  fructans: 'garlic-infused oil, green onion tops or chives, rice pasta',
  garlic: 'garlic-infused oil',
  onion: 'green onion tops or chives',
  gluten: 'rice pasta, gluten-free flour or tamari',
  gos: 'canned and well-rinsed lentils in small portions, or firm tofu',
  lactose: 'lactose-free milk or almond milk',
  dairy: 'a dairy-free milk or lactose-free product',
  fructose: 'maple syrup instead of honey',
  polyols: 'a smaller portion, or a different vegetable',
};

const GLYPH: Record<FlagKind, string> = { FODMAP: '◆', Allergen: '△', Sensitivity: '●' };

function kindOf(id: string): FlagKind {
  if (FODMAP_IDS.includes(id)) return 'FODMAP';
  if (TOP9_IDS.has(id)) return 'Allergen';
  return 'Sensitivity';
}

/** What the engine scans for one line: its name, plus the package label when it was added by barcode. */
const scanLines = (ing: Ingredient): string[] => [ing.name, ...(ing.product?.label ?? [])];
const asFood = (ing: Ingredient): Scannable => ({ name: ing.name, ingredients: scanLines(ing) });

/** Flags on one ingredient line, with the personal avoid list applied. */
export function ingredientFlags(ing: Ingredient, avoid: readonly string[]): IngredientFlag[] {
  const f = flagsFor(asFood(ing), [...avoid]);
  return f.hits.map((h) => {
    const kind = kindOf(h.id);
    const what = kind === 'Allergen' ? `Contains ${h.label}` : `${kind === 'FODMAP' ? 'FODMAP' : 'Sensitivity'} · ${h.label}`;
    return { id: h.id, kind, label: h.label, text: `${GLYPH[kind]} ${what} (${h.matches.join(', ')})`, avoided: avoid.includes(h.id) };
  });
}

export const AVOID_TEXT = '✕ On your avoid list';

/** The swap ideas that apply to an ingredient's flags: only for FODMAP/sensitivity hits or avoided items. */
export function swapIdeas(flags: IngredientFlag[]): string[] {
  const out: string[] = [];
  for (const f of flags) {
    const s = SWAPS[f.id];
    if (s && (f.avoided || f.kind !== 'Allergen' || f.id === 'dairy' || f.id === 'gluten') && !out.includes(s)) out.push(s);
  }
  return out;
}

export type FodmapLevel = 'low' | 'caution' | 'high';
export const FODMAP_LABEL: Record<FodmapLevel, string> = { low: '⊙ Low FODMAP', caution: '△ FODMAP Caution', high: '✕ High FODMAP' };

export interface RecipeFlags {
  fodmap: FodmapLevel;
  flareSafe: boolean;
  /** Top-9 allergen ids present, in engine order. */
  allergenIds: string[];
  /** Trigger ids on the personal avoid list that the recipe hits. */
  avoidedIds: string[];
}

/** Recipe-level summary, from the same engine call EatWell and the server projection use. */
export function recipeFlags(r: Pick<RecipeInput, 'title' | 'ingredients'>, avoid: readonly string[]): RecipeFlags {
  const f = flagsFor({ name: r.title, ingredients: r.ingredients.flatMap(scanLines) }, [...avoid]);
  return { fodmap: f.fodmap, flareSafe: f.flareSafe, allergenIds: f.allergenIds, avoidedIds: f.avoided.map((h) => h.id) };
}

export const triggerLabel = (id: string): string => TRIGGER_BY_ID.get(id)?.label ?? id;

export interface AvoidGroup { category: string; items: { id: string; label: string; hint: string }[] }

/** The pickable avoid list, grouped as the engine groups it (Dietary Profile Settings). */
export function avoidGroups(): AvoidGroup[] {
  const by = new Map<string, AvoidGroup>();
  for (const t of TRIGGERS) {
    const g = by.get(t.category) ?? { category: t.category, items: [] };
    g.items.push({ id: t.id, label: t.label, hint: t.hint ?? '' });
    by.set(t.category, g);
  }
  return [...by.values()];
}

/** Keeps only ids the engine knows, so a stray value can never silently match nothing. */
export const cleanAvoid = (ids: unknown): string[] =>
  Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === 'string' && TRIGGER_BY_ID.has(x)))] : [];

export const TOP9_FILTERS: { id: string; label: string }[] = [...TOP9_IDS].map((id) => ({ id, label: triggerLabel(id) }));

// ------------------------------------------------------------------ library

export interface LibraryFilter {
  query: string;
  course: string;
  favorites: boolean;
  lowFodmap: boolean;
  flareSafe: boolean;
  avoidClear: boolean;
  /** Top-9 allergen ids a recipe must not contain. */
  excludeAllergens: string[];
}

export const emptyFilter = (): LibraryFilter => ({ query: '', course: '', favorites: false, lowFodmap: false, flareSafe: false, avoidClear: false, excludeAllergens: [] });

export function activeFilterNames(f: LibraryFilter): string[] {
  return [
    ...(f.course ? [f.course] : []),
    ...(f.favorites ? ['Favorites'] : []),
    ...(f.lowFodmap ? ['Low FODMAP'] : []),
    ...(f.flareSafe ? ['Flare-safe'] : []),
    ...(f.avoidClear ? ['My avoid list clear'] : []),
    ...f.excludeAllergens.map((id) => `No ${triggerLabel(id)}`),
    ...(f.query.trim() ? [`“${f.query.trim()}”`] : []),
  ];
}

/** Lower-case words of a search box; a typed barcode with spaces or dashes ("0 81829-00115 65") becomes one run of digits. */
export function queryTerms(query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  if (/^[\d\s-]+$/.test(q) && /\d/.test(q)) return [q.replace(/[\s-]/g, '')];
  return q.split(/\s+/).filter(Boolean);
}

/** The searchable text of one ingredient line: its name, note, and the product name, brand and barcode when present. */
const ingredientTexts = (i: Ingredient): string[] => [i.name, i.note ?? '', i.product?.name ?? '', i.product?.brand ?? '', i.product?.upc ?? ''].map((t) => t.toLowerCase());

/**
 * Case-insensitive partial match: every word must appear in the title, a tag, or an ingredient
 * (name, note, product name, brand or UPC). "garlic rice" finds a dish with both, in any field.
 */
export function matchesQuery(r: Pick<Recipe, 'title' | 'tags' | 'ingredients'>, query: string): boolean {
  const terms = queryTerms(query);
  if (!terms.length) return true;
  const hay = [r.title.toLowerCase(), ...r.tags.map((t) => t.toLowerCase()), ...r.ingredients.flatMap(ingredientTexts)];
  return terms.every((t) => hay.some((x) => x.includes(t)));
}

/** The ingredient lines a search matched (by name, product or UPC), to show why a recipe is listed. Empty when the title says it all. */
export function ingredientHits(r: Pick<Recipe, 'title' | 'tags' | 'ingredients'>, query: string): string[] {
  const terms = queryTerms(query);
  if (!terms.length) return [];
  const title = r.title.toLowerCase();
  const left = terms.filter((t) => !title.includes(t));
  if (!left.length) return [];
  return r.ingredients.filter((i) => ingredientTexts(i).some((x) => left.some((t) => x.includes(t)))).map((i) => i.name || i.product?.name || `UPC ${i.product?.upc ?? ''}`);
}

/** Search (title, tags, ingredients incl. product and UPC) + Course + Dietary pills (AND); favourites first, then A–Z. */
export function filterRecipes(recipes: Recipe[], f: LibraryFilter, avoid: readonly string[]): Recipe[] {
  const out = recipes.filter((r) => {
    if (f.course && r.course !== f.course) return false;
    if (f.favorites && !r.favorite) return false;
    if (!matchesQuery(r, f.query)) return false;
    if (f.lowFodmap || f.flareSafe || f.avoidClear || f.excludeAllergens.length) {
      const fl = recipeFlags(r, avoid);
      if (f.lowFodmap && fl.fodmap !== 'low') return false;
      if (f.flareSafe && !fl.flareSafe) return false;
      if (f.avoidClear && fl.avoidedIds.length) return false;
      if (f.excludeAllergens.some((id) => fl.allergenIds.includes(id))) return false;
    }
    return true;
  });
  return out.sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title));
}

export const totalMinutes = (r: Pick<Recipe, 'prep_min' | 'cook_min'>): number => (r.prep_min ?? 0) + (r.cook_min ?? 0);
