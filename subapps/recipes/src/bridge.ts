// EatWell → Recipe Book legacy recipe move (RB-9, SA-2026-016 RB-Q2). EatWell may only write its own collections,
// so it emits the durable `eatwell.recipes.export` topic and Recipe Book (which owns recipes_recipes) creates the rows.
// Ids are derived from the legacy id, so receiving the same recipe twice never makes a second copy.
import { hash53 } from './events.ts';

export const TOPIC_EXPORT = 'eatwell.recipes.export';

/** A 15-character PocketBase-format id derived from the EatWell recipe id. */
export const legacyRecipeId = (legacyId: string): string => `l${hash53(`eatwell-recipe|${legacyId}`).slice(0, 14)}`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max).trim() : '');
const pos = (v: unknown, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : undefined);

export interface LegacyRecipe { id: string; record: Record<string, unknown> }

/** Untrusted bus payload → recipes_recipes create data (never throws; bad rows are skipped). */
export function legacyRecipes(payload: unknown): LegacyRecipe[] {
  if (!isObj(payload) || !Array.isArray(payload.items)) return [];
  const out: LegacyRecipe[] = [];
  for (const raw of payload.items.slice(0, 20)) {
    if (!isObj(raw)) continue;
    const legacy = text(raw.id, 40);
    const title = text(raw.name, 120);
    if (!legacy || !title) continue;
    const ingredients = (Array.isArray(raw.ingredients) ? raw.ingredients : []).slice(0, 100).flatMap((i) => {
      if (!isObj(i)) return [];
      const name = text(i.name, 120);
      if (!name) return [];
      const qty = pos(i.qty, 100_000);
      const unit = text(i.unit, 20);
      return [{ name, ...(qty !== undefined ? { qty } : {}), ...(unit ? { unit } : {}) }];
    });
    const record: Record<string, unknown> = {
      title,
      course: '',
      tags: ['from EatWell'],
      ingredients,
      steps: [],
      source_kind: 'manual',
      source_url: '',
      source_author: '',
      notes: text(raw.notes, 8000),
      dietary_notes: '',
      favorite: raw.favorite === true,
    };
    const y = pos(raw.yield_servings, 1000);
    if (y !== undefined) record.yield_servings = y;
    // Per serving, in the keys the server projection (and EatWell's picker) read.
    const nutrition: Record<string, number> = {};
    for (const [from, to, max] of [['kcal', 'kcal', 20000], ['protein_g', 'protein_g', 2000], ['carbs_g', 'carb_g', 2000], ['fat_g', 'fat_g', 2000]] as const) {
      const v = raw[from];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max) nutrition[to] = v;
    }
    if (Object.keys(nutrition).length) record.nutrition = nutrition;
    out.push({ id: legacyRecipeId(legacy), record });
  }
  return out;
}
