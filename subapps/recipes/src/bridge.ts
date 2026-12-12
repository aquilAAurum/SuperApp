// EatWell → Recipe Book legacy recipe move (RB-9, SA-2026-016 RB-Q2). EatWell may only write its own collections and
// Recipe Book may only read its own (the SDK's data scope is own-prefix or core_*), so EatWell emits the durable
// `eatwell.recipes.export` topic and Recipe Book (which owns recipes_recipes) creates the rows.
// Ids are derived from the legacy id, so receiving the same recipe twice (a replay, a second tap, two events that
// overlap) never makes a second copy: `importPlan` skips ids already present and the shell refuses a second create.
import { hash53 } from './events.ts';
import { LIMITS, NUTRITION_KEYS, NUTRITION_MAX, type Ingredient, type RecipeNutrition } from './model.ts';

export const TOPIC_EXPORT = 'eatwell.recipes.export';
export const FROM_EATWELL_TAG = 'from EatWell';

/** A 15-character PocketBase-format id derived from the EatWell recipe id. */
export const legacyRecipeId = (legacyId: string): string => `l${hash53(`eatwell-recipe|${legacyId}`).slice(0, 14)}`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max).trim() : '');
const pos = (v: unknown, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : undefined);

/** recipes_recipes limits (server migration 1766700000): notes 8000, ingredients ≤ 100 lines here as in eatwell_recipes. */
const NOTES_MAX = 8000;
const INGREDIENTS_MAX = 100;
/** Per-event cap on items (EatWell sends ≤ 20; a little headroom, never unbounded). */
const ITEMS_MAX = 50;

/** EatWell recipe keys that have a Recipe Book field. Anything else that is a plain value is kept in the notes. */
const KNOWN_KEYS = new Set(['id', 'name', 'favorite', 'yield_servings', 'notes', 'ingredients', 'kcal', 'protein_g', 'carbs_g', 'carb_g', 'fat_g', 'fiber_g', 'sugar_g', 'sodium_mg', 'version', 'deleted', 'owner', 'origin_device', 'created', 'updated']);
const KNOWN_ING_KEYS = new Set(['name', 'qty', 'unit']);

/** A plain value as short text for the "kept from EatWell" lines; objects and lists are skipped. */
const plain = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 200) : typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'boolean' ? (v ? 'yes' : 'no') : '');

export interface LegacyRecipe { id: string; legacyId: string; record: Record<string, unknown> }

function ingredientOf(i: unknown): Ingredient | null {
  if (!isObj(i)) return null;
  const full = typeof i.name === 'string' ? i.name.replace(/\s+/g, ' ').trim() : '';
  if (!full) return null;
  const name = full.slice(0, LIMITS.ingredient);
  const qty = pos(i.qty, 100_000);
  const unit = text(i.unit, 20);
  // No counterpart: a name longer than Recipe Book's 120 characters, and any extra keys. Both go into the line's note.
  const extra = [
    full.length > LIMITS.ingredient ? full : '',
    ...Object.keys(i)
      .filter((k) => !KNOWN_ING_KEYS.has(k) && plain(i[k]))
      .map((k) => `${k}: ${plain(i[k])}`),
  ].filter(Boolean);
  const note = extra.join('; ').slice(0, 200);
  return { name, ...(qty !== undefined ? { qty } : {}), ...(unit ? { unit } : {}), ...(note ? { note } : {}) };
}

/** Per serving, in the keys the server projection and EatWell's picker read (`carb_g`; EatWell's `carbs_g` maps there). */
function nutritionOf(raw: Record<string, unknown>): RecipeNutrition {
  const out: RecipeNutrition = {};
  for (const k of NUTRITION_KEYS) {
    const v = k === 'carb_g' ? (raw.carbs_g ?? raw.carb_g) : raw[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= NUTRITION_MAX[k]) out[k] = v;
  }
  return out;
}

/** Untrusted bus payload → recipes_recipes create data (never throws; bad rows are skipped, repeats inside one payload once). */
export function legacyRecipes(payload: unknown): LegacyRecipe[] {
  if (!isObj(payload) || !Array.isArray(payload.items)) return [];
  const out: LegacyRecipe[] = [];
  const seen = new Set<string>();
  for (const raw of payload.items.slice(0, ITEMS_MAX)) {
    if (!isObj(raw)) continue;
    const legacy = text(raw.id, 40);
    const title = text(raw.name, LIMITS.title);
    if (!legacy || !title || seen.has(legacy) || raw.deleted === true) continue;
    seen.add(legacy);
    const ingredients = (Array.isArray(raw.ingredients) ? raw.ingredients : []).slice(0, INGREDIENTS_MAX).map(ingredientOf).filter((i): i is Ingredient => i !== null);
    // Fields with no Recipe Book counterpart are kept, readable, at the end of the notes.
    const kept = Object.keys(raw)
      .filter((k) => !KNOWN_KEYS.has(k) && plain(raw[k]))
      .map((k) => `${k}: ${plain(raw[k])}`);
    const fullName = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (fullName.length > LIMITS.title) kept.unshift(`name: ${fullName.slice(0, 400)}`);
    const own = text(raw.notes, NOTES_MAX);
    const notes = [own, kept.length ? `Kept from EatWell:\n${kept.join('\n')}` : ''].filter(Boolean).join('\n\n').slice(0, NOTES_MAX);
    const record: Record<string, unknown> = {
      title,
      course: '',
      tags: [FROM_EATWELL_TAG],
      ingredients,
      steps: [],
      source_kind: 'manual',
      source_url: '',
      source_author: '',
      notes,
      dietary_notes: '',
      favorite: raw.favorite === true,
    };
    const y = pos(raw.yield_servings, 1000);
    if (y !== undefined) record.yield_servings = y;
    const nutrition = nutritionOf(raw);
    if (Object.keys(nutrition).length) record.nutrition = nutrition;
    out.push({ id: legacyRecipeId(legacy), legacyId: legacy, record });
  }
  return out;
}

/** What one export event should create: recipes whose derived id is not already in Recipe Book (live or deleted). */
export function importPlan(payload: unknown, existingIds: ReadonlySet<string>): { create: LegacyRecipe[]; already: number } {
  const all = legacyRecipes(payload);
  const create = all.filter((r) => !existingIds.has(r.id));
  return { create, already: all.length - create.length };
}

/** The toast after an import run. */
export function importSummary(made: number, already: number): string {
  if (made === 0 && already > 0) return 'Already moved. Nothing was duplicated.';
  if (made === 0) return 'Nothing new from EatWell.';
  return `Added ${made} ${made === 1 ? 'recipe' : 'recipes'} from EatWell.${already ? ` ${already} already here; nothing was duplicated.` : ''}`;
}
