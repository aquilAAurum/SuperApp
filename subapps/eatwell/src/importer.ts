// Import a backup from the deprecated standalone EatWell app (aquilAAurum/EatWell eatwell-app,
// `eatwell-backup-YYYY-MM-DD.json`, AppData version 1). Pure: parses untrusted JSON into eatwell_*
// records; main.ts writes them. Ids are derived from the old ids, so importing the same backup
// twice skips what is already there.
import type { Entry, Meal, Raw, Settings, Water, Weight } from './model.ts';
import { TRIGGER_BY_ID } from './triggers.ts';
import { parseIngredient, type Ingredient, type PlanItem, type Recipe } from './plan.ts';
import { SYMPTOM_KINDS, type Symptom } from './gut.ts';

export interface ImportPlan {
  entries: Entry[];
  weights: Weight[];
  water: Water[];
  recipes: Recipe[];
  plan: PlanItem[];
  symptoms: Symptom[];
  /** Profile fields to fill in, only where EatWell has no value yet. */
  settings: Partial<Settings> | null;
  /** Old-app trigger ids the owner avoided (all supported). */
  avoid: string[];
  /** Already present from an earlier import. */
  skipped: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RECORDS = 50_000;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, MAX_RECORDS) : []);
/** Text from the backup with control characters turned into spaces, trimmed and capped. */
const str = (v: unknown, max: number): string =>
  typeof v === 'string'
    ? Array.from(v.slice(0, max * 2), (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('').trim().slice(0, max)
    : '';
const num = (v: unknown, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Stable 15-char PocketBase id from the old app's id (FNV-1a, base36, prefixed by kind). */
export function importId(kind: string, oldId: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (const ch of `${kind}:${oldId}`) {
    a = Math.imul(a ^ ch.charCodeAt(0), 0x01000193);
    b = Math.imul(b ^ ch.charCodeAt(0), 0x5bd1e995);
  }
  return `${kind[0]}${(a >>> 0).toString(36).padStart(7, '0')}${(b >>> 0).toString(36).padStart(7, '0')}`.slice(0, 15).padEnd(15, '0');
}

const MEALS: Record<string, Meal> = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', snack: 'snack' };
const meal = (v: unknown): Meal => MEALS[str(v, 20).toLowerCase()] ?? 'snack';

function nutrients(n: unknown, factor: number): Partial<Entry> {
  if (!isObj(n)) return { kcal: 0 };
  const out: Partial<Entry> = { kcal: Math.round((num(n.calories, 20000) ?? 0) * factor) };
  const map: [string, keyof Entry, number][] = [
    ['protein', 'protein_g', 2000],
    ['carbs', 'carbs_g', 2000],
    ['fat', 'fat_g', 2000],
    ['fiber', 'fiber_g', 1000],
    ['sugar', 'sugar_g', 2000],
  ];
  for (const [from, to, max] of map) {
    const v = num(n[from], max);
    if (v !== undefined) (out as Record<string, number>)[to] = r1(v * factor);
  }
  const na = num(n.sodium, 100000);
  if (na !== undefined) out.sodium_mg = Math.round(na * factor);
  return out;
}

export class ImportError extends Error {}

/** Parses the backup text. Throws ImportError with a message the owner can act on. */
export function planImport(text: string, raw: Raw): ImportPlan {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError("That file isn't a backup (it isn't JSON).");
  }
  if (!isObj(data) || data.version !== 1 || !Array.isArray(data.logs)) throw new ImportError("That file isn't an EatWell backup (eatwell-backup-YYYY-MM-DD.json).");

  const have = new Set([...raw.entries, ...raw.weights, ...raw.water, ...raw.recipes, ...raw.plan, ...raw.symptoms].map((r) => r.id));
  let skipped = 0;
  const fresh = <T extends { id: string }>(r: T): T | null => {
    if (have.has(r.id)) {
      skipped++;
      return null;
    }
    have.add(r.id);
    return r;
  };

  const entries: Entry[] = [];
  for (const l of arr(data.logs)) {
    if (!isObj(l) || !DATE.test(str(l.date, 10)) || !isObj(l.food)) continue;
    // A missing amount means one serving; a corrupt one (negative, absurd) drops the entry.
    const servings = l.servings === undefined ? 1 : num(l.servings, 100);
    if (!servings) continue;
    const food = l.food;
    const name = str(food.name, 120);
    if (!name) continue;
    const ts = num(l.timestamp, 4_102_444_800_000);
    const e = fresh<Entry>({
      id: importId('entry', str(l.id, 100) || `${l.date}:${name}:${ts}`),
      date: str(l.date, 10),
      meal: meal(l.mealType),
      name,
      servings: r1(servings) || 1,
      serving_label: str(food.portion, 60) || '1 serving',
      food_ref: '',
      logged_at: ts ? new Date(ts).toISOString() : '',
      ...nutrients(food.nutrients, servings),
    } as Entry);
    if (e) entries.push(e);
  }

  const weights: Weight[] = [];
  const weightDays = new Set(raw.weights.filter((w) => !w.deleted).map((w) => w.date));
  const lastPerDay = new Map<string, Weight>();
  for (const w of arr(data.weights)) {
    if (!isObj(w) || !DATE.test(str(w.date, 10))) continue;
    const kg = num(w.kg, 1000);
    if (!kg || kg < 1) continue;
    lastPerDay.set(str(w.date, 10), { id: importId('weight', str(w.id, 100) || str(w.date, 10)), date: str(w.date, 10), kg: r1(kg * 10) / 10 });
  }
  for (const w of lastPerDay.values()) {
    if (weightDays.has(w.date)) skipped++;
    else if (fresh(w)) weights.push(w);
  }

  const water: Water[] = [];
  if (isObj(data.water)) {
    for (const [d, ml] of Object.entries(data.water).slice(0, MAX_RECORDS)) {
      const v = num(ml, 10000);
      if (!DATE.test(d) || !v) continue;
      const w = fresh<Water>({ id: importId('water', d), date: d, ml: Math.round(v) });
      if (w) water.push(w);
    }
  }

  const recipes: Recipe[] = [];
  const recipeIds = new Map<string, string>();
  for (const r of arr(data.customRecipes)) {
    if (!isObj(r)) continue;
    const name = str(r.name, 120);
    if (!name) continue;
    const id = importId('recipe', str(r.id, 100) || name);
    recipeIds.set(str(r.id, 100), id);
    const ingredients: Ingredient[] = [];
    for (const c of arr(r.components).slice(0, 100)) {
      if (!isObj(c) || !isObj(c.food)) continue;
      const n = str(c.food.name, 80);
      const qty = num(c.amount, 100000);
      const unit = str(c.unit, 20);
      if (n) ingredients.push({ name: n, ...(qty !== undefined ? { qty } : {}), ...(unit && unit !== 'serving' ? { unit } : {}) });
    }
    if (!ingredients.length) for (const line of arr(r.ingredients).slice(0, 100)) {
      const ing = parseIngredient(str(line, 120));
      if (ing) ingredients.push(ing);
    }
    const per = nutrients(r.nutrients, 1);
    const rec = fresh<Recipe>({ id, name, yield_servings: Math.max(1, Math.min(100, Math.round(num(r.yield, 100) ?? 1))), ingredients, favorite: r.favorite === true, notes: str(r.description, 5000), ...per } as Recipe);
    if (rec) recipes.push(rec);
  }

  const plan: PlanItem[] = [];
  for (const p of arr(data.plan)) {
    if (!isObj(p) || !DATE.test(str(p.date, 10)) || !isObj(p.food)) continue;
    const name = str(p.food.name, 120);
    if (!name) continue;
    const recipeId = recipeIds.get(str(p.recipeId, 100));
    const item = fresh<PlanItem>({
      id: importId('plan', str(p.id, 100) || `${p.date}:${name}`),
      date: str(p.date, 10),
      meal: meal(p.mealType),
      name,
      servings: r1(num(p.servings, 100) ?? 1) || 1,
      serving_label: str(p.food.portion, 60) || '1 serving',
      ...(recipeId ? { recipe_id: recipeId } : {}),
      ...nutrients(p.food.nutrients, 1),
    } as PlanItem);
    if (item) plan.push(item);
  }

  const symptoms: Symptom[] = [];
  for (const x of arr(data.symptoms)) {
    if (!isObj(x) || !DATE.test(str(x.date, 10))) continue;
    const overall = num(x.overall, 10);
    const ts = num(x.timestamp, 4_102_444_800_000);
    if (overall === undefined || !ts) continue;
    const scores: Partial<Record<(typeof SYMPTOM_KINDS)[number], number>> = {};
    if (isObj(x.scores)) for (const k of SYMPTOM_KINDS) {
      const v = num(x.scores[k], 10);
      if (v !== undefined) scores[k] = Math.round(v);
    }
    const bristol = num(x.bristol, 7);
    const sym = fresh<Symptom>({
      id: importId('symptom', str(x.id, 100) || `${x.date}:${ts}`),
      date: str(x.date, 10),
      at: new Date(ts).toISOString(),
      overall: Math.round(overall),
      scores,
      ...(bristol && bristol >= 1 ? { bristol: Math.round(bristol) } : {}),
      ...(str(x.notes, 500) ? { notes: str(x.notes, 500) } : {}),
    });
    if (sym) symptoms.push(sym);
  }
  const settings = profileToSettings(data.profile, raw);
  const avoid = isObj(data.profile) ? arr(data.profile.avoid).filter((a): a is string => typeof a === 'string' && TRIGGER_BY_ID.has(a)) : [];
  if (avoid.length && !raw.settings.some((x) => !x.deleted && (x.avoid ?? []).length)) {
    return { entries, weights, water, recipes, plan, symptoms, settings: { ...(settings ?? {}), avoid }, avoid, skipped };
  }
  return { entries, weights, water, recipes, plan, symptoms, settings, avoid, skipped };
}

const ACTIVITY: Record<string, Settings['activity']> = { sedentary: 'sedentary', light: 'light', moderate: 'moderate', active: 'very', very_active: 'extra' };

function profileToSettings(p: unknown, raw: Raw): Partial<Settings> | null {
  if (!isObj(p)) return null;
  const current = raw.settings.find((s) => !s.deleted) ?? {};
  const out: Partial<Settings> = {};
  const set = <K extends keyof Settings>(k: K, v: Settings[K] | undefined) => {
    if (v !== undefined && (current as Partial<Settings>)[k] === undefined) out[k] = v;
  };
  set('units', p.units === 'metric' || p.units === 'imperial' ? p.units : undefined);
  set('sex', p.sex === 'male' || p.sex === 'female' ? p.sex : undefined);
  const by = num(p.birthYear, 2100);
  set('birth_year', by && by >= 1900 ? Math.round(by) : undefined);
  const h = num(p.heightCm, 260);
  set('height_cm', h && h >= 50 ? r1(h) : undefined);
  set('activity', ACTIVITY[str(p.activity, 20)]);
  const goal = num(p.targetWeightKg, 1000);
  set('goal_kg', goal && goal >= 1 ? r1(goal) : undefined);
  set('rate_kg_week', p.goal === 'lose' ? -0.5 : p.goal === 'gain' ? 0.25 : p.goal === 'maintain' ? 0 : undefined);
  const override = num(p.calorieOverride, 10000);
  set('budget_override', override && override >= 800 ? Math.round(override) : undefined);
  if (isObj(p.macroSplit)) {
    const ms = p.macroSplit;
    const [pr, c, f] = [num(ms.protein, 100), num(ms.carbs, 100), num(ms.fat, 100)];
    if (pr !== undefined && c !== undefined && f !== undefined && Math.round(pr + c + f) === 100 && pr >= 5 && c >= 5 && f >= 5) {
      set('protein_pct', Math.round(pr));
      set('carbs_pct', Math.round(c));
      set('fat_pct', Math.round(f));
    }
  }
  const water = num(p.waterGoalMl, 10000);
  set('water_goal_ml', water ? Math.round(water) : undefined);
  if (typeof p.gutHealthMode === 'boolean') set('gentle_mode', p.gutHealthMode);
  if (typeof p.healthWrite === 'boolean') set('hc_write', p.healthWrite);
  return Object.keys(out).length ? out : null;
}

export function summary(p: ImportPlan): string {
  const parts = [
    [p.entries.length, 'diary entr', 'y', 'ies'],
    [p.weights.length, 'weight', '', 's'],
    [p.water.length, 'day', '', 's'],
    [p.recipes.length, 'recipe', '', 's'],
    [p.plan.length, 'planned meal', '', 's'],
    [p.symptoms.length, 'gut check-in', '', 's'],
  ] as const;
  const listed = parts.filter(([n]) => n > 0).map(([n, w, one, many]) => `${n.toLocaleString()} ${w}${n === 1 ? one : many}${w === 'day' ? ' of water' : ''}`);
  return listed.length ? listed.join(', ') : 'nothing new';
}
