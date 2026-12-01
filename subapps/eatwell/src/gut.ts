// Gut health (SA-2026-008 R2 slice 3), ported from the deprecated eatwell-app (lib/gut.ts,
// lib/symptoms.ts) onto EatWell's records. Pure; unit-tested in gut.test.ts.
//
// - estimateGutFlags: gas / FODMAP / flare-safe summary from the trigger engine.
// - findSuspects: compares how often check-ins were "bad" when a trigger group or food was eaten
//   4–30 h before vs when it wasn't. Correlation, not proof: a shortlist to test with an
//   elimination-and-reintroduction trial, ideally with a clinician.
import type { Entry, Meal } from './model.ts';
import { parseYmd } from './model.ts';
import type { Recipe } from './plan.ts';
import { detectTriggers, FODMAP_IDS, impliedIngredients, TRIGGER_BY_ID, type Scannable } from './triggers.ts';

export type Level = 'low' | 'medium' | 'high';
export interface GutFlags {
  gasRisk: Level;
  fodmap: 'low' | 'caution' | 'high';
  flareSafe: boolean;
}

const CRUCIFEROUS = /(?<![a-z])(broccoli|cabbage|cauliflower|brussels|kale|bok choy|carbonated|soda|sparkling)/;
const FODMAP_CAUTION = /(?<![a-z])(avocado|sweet potato|broccoli|almond|cottage cheese|blueberr|cranberr|raisin|dried|oat)/;

export function estimateGutFlags(food: Scannable): GutFlags {
  const hits = new Set(detectTriggers(food).map((h) => h.id));
  const text = [food.name, ...(food.ingredients?.length ? food.ingredients : impliedIngredients(food.name))].join(' ').toLowerCase();
  const fodmapHits = FODMAP_IDS.filter((id) => hits.has(id));
  const gasRisk: Level =
    hits.has('gos') || hits.has('onion') || hits.has('garlic') || hits.has('sugar_alcohols') || CRUCIFEROUS.test(text)
      ? 'high'
      : hits.has('lactose') || hits.has('fructans') || hits.has('fructose') || hits.has('polyols')
        ? 'medium'
        : 'low';
  const fodmap = fodmapHits.length ? 'high' : FODMAP_CAUTION.test(text) ? 'caution' : 'low';
  return { gasRisk, fodmap, flareSafe: !hits.has('roughage') && !hits.has('spicy') && gasRisk !== 'high' };
}

// ------------------------------------------------------------------ check-ins

export const SYMPTOM_KINDS = ['pain', 'bloating', 'gas', 'urgency', 'fatigue', 'nausea'] as const;
export type SymptomKind = (typeof SYMPTOM_KINDS)[number];
export const SYMPTOM_LABEL: Record<SymptomKind, string> = { pain: 'Pain / cramps', bloating: 'Bloating', gas: 'Gas', urgency: 'Urgency', fatigue: 'Fatigue', nausea: 'Nausea' };
export const BRISTOL = ['Hard lumps', 'Lumpy', 'Cracked', 'Smooth', 'Soft blobs', 'Mushy', 'Watery'] as const;

/** eatwell_symptoms record. */
export interface Symptom {
  id: string;
  version?: number;
  deleted?: boolean;
  date: string;
  /** When the check-in was made, ISO instant. */
  at: string;
  /** 0 (great) – 10 (worst). */
  overall: number;
  scores?: Partial<Record<SymptomKind, number>>;
  /** Bristol stool scale 1–7. */
  bristol?: number;
  notes?: string;
}

export const isBad = (s: Pick<Symptom, 'overall' | 'scores'>) => s.overall >= 5 || Object.values(s.scores ?? {}).some((v) => (v ?? 0) >= 6);

// ------------------------------------------------------------------ suspects

const MEAL_HOUR: Record<Meal, number> = { breakfast: 8, lunch: 12.5, dinner: 18.5, snack: 15.5 };
const H = 3_600_000;
export const WINDOW = { from: 4 * H, to: 30 * H };

/** When a logged food was eaten: its logged time, else its day at the meal's usual hour. */
export function eatenAt(e: Pick<Entry, 'date' | 'meal' | 'logged_at'>): number {
  if (e.logged_at) {
    const t = Date.parse(e.logged_at);
    if (Number.isFinite(t)) return t;
  }
  return parseYmd(e.date).getTime() + MEAL_HOUR[e.meal] * H;
}

/** Name + ingredient lines for an entry; recipes contribute their ingredient names. */
export function scannableEntry(e: Pick<Entry, 'name' | 'food_ref'>, recipes: Map<string, Recipe>): Scannable {
  const r = e.food_ref?.startsWith('r:') ? recipes.get(e.food_ref.slice(2)) : undefined;
  return { name: e.name, ingredients: r?.ingredients?.map((i) => i.name) };
}

export interface Suspect {
  key: string;
  label: string;
  kind: 'trigger' | 'food';
  /** Check-ins with this in the window before them. */
  exposed: number;
  exposedBad: number;
  /** Share of bad check-ins without it. */
  baseline: number;
  lift: number;
}

export function findSuspects(entries: Entry[], symptoms: Symptom[], recipes: Recipe[], minExposed = 3): { suspects: Suspect[]; checkins: number; badRate: number } {
  const checkins = symptoms.filter((s) => !s.deleted);
  if (checkins.length < 5) return { suspects: [], checkins: checkins.length, badRate: 0 };
  const byId = new Map(recipes.filter((r) => !r.deleted).map((r) => [r.id, r]));
  const meals = entries.filter((e) => !e.deleted).map((e) => ({ t: eatenAt(e), food: e.name, triggers: detectTriggers(scannableEntry(e, byId)).map((h) => h.id) }));

  const exposures = checkins.map((s) => {
    const at = Date.parse(s.at);
    const inWin = meals.filter((m) => at - m.t >= WINDOW.from && at - m.t <= WINDOW.to);
    return { bad: isBad(s), keys: new Set([...inWin.flatMap((m) => m.triggers.map((t) => `t:${t}`)), ...inWin.map((m) => `f:${m.food}`)]) };
  });
  const totalBad = exposures.filter((e) => e.bad).length;
  const suspects: Suspect[] = [];
  for (const key of new Set(exposures.flatMap((e) => [...e.keys]))) {
    const withK = exposures.filter((e) => e.keys.has(key));
    const without = exposures.filter((e) => !e.keys.has(key));
    if (withK.length < minExposed || without.length < 2) continue;
    const exposedBad = withK.filter((e) => e.bad).length;
    const rate = exposedBad / withK.length;
    const baseline = without.filter((e) => e.bad).length / without.length;
    const lift = baseline === 0 ? (rate > 0 ? 9 : 1) : rate / baseline;
    if (exposedBad >= 2 && lift >= 1.5 && rate - baseline >= 0.2) {
      const isTrigger = key.startsWith('t:');
      const id = key.slice(2);
      suspects.push({ key, kind: isTrigger ? 'trigger' : 'food', label: isTrigger ? (TRIGGER_BY_ID.get(id)?.label ?? id) : id, exposed: withK.length, exposedBad, baseline: Math.round(baseline * 100) / 100, lift: Math.round(lift * 10) / 10 });
    }
  }
  suspects.sort((a, b) => b.lift - a.lift || b.exposed - a.exposed);
  return { suspects: suspects.slice(0, 8), checkins: checkins.length, badRate: totalBad / checkins.length };
}
