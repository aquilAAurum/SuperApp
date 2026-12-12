// Household portions (EW-13, Nick 2026-12-12): amounts read as pieces and common sizes first ("1 egg",
// "1 sm piece (1 oz)", "1 serving (½ cup · 2.8 oz)"), with oz or g as the secondary indicator. Pure and unit-tested.
//
// Storage stays backward compatible (no schema change):
//  - Logged by a household portion: `servings` = how many, `serving_label` = the portion with its weight, nutrients
//    for the whole amount. That is the same shape as any per-serving food, so every older reader still works.
//  - Logged by weight (g / oz): unchanged, `serving_label` '100 g' and `servings` = grams / 100.
//  - Older entries of either shape display as before (by-weight rows as "4 oz (113 g)").
import { isByWeight, round, type Loggable, type Nutrients, type Settings } from './model.ts';
import { fmtQty } from './plan.ts';

export const G_PER_OZ = 28.3495;

export interface Portion {
  /** Starts with its count: "1 sm piece", "½ cup, chopped", "1 serving". */
  label: string;
  grams: number;
  /** A household measure shown next to the weight, e.g. "½ cup". */
  note?: string;
}

/** Whole pieces of meat, fish and tofu (Nick: "1 sm piece of chicken (1 oz)"). */
export const PIECE_SIZES: readonly Portion[] = [
  { label: '1 sm piece', grams: G_PER_OZ },
  { label: '1 med piece', grams: 3 * G_PER_OZ },
  { label: '1 lg piece', grams: 6 * G_PER_OZ },
];

const PIECEY = /\b(chicken|beef|pork|turkey|steak|salmon|tuna|cod|fish|shrimp|lamb|ham|tilapia|tofu|veal|halibut|trout|haddock|scallops?|chop|tenderloin|fillet|breast|thigh)\b/i;
const NOT_PIECES = /\b(broth|soup|stock|sauce|gravy|salad|sandwich|nuggets?|patty|patties|sausage|spread|dip|canned|ground|juice|frankfurter|bologna|salami|jerky)\b/i;
const DRINKY = /\b(beverage|juice|milk|drink|soda|water|coffee|tea|beer|wine|liquor|smoothie|shake|syrup|oil)\b/i;
const CUP = /^(\d+(?:\.\d+)?|½|¼|¾|⅓|⅔|1\/2|1\/4|3\/4)\s*cups?\b/i;
const FRACTION: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '1/2': 0.5, '1/4': 0.25, '3/4': 0.75 };

/** Grams in one cup, from any "N cup…" household measure; null when there is none. */
function gramsPerCup(portions: readonly [string, number][]): number | null {
  for (const [label, g] of portions) {
    const m = CUP.exec(label.trim());
    if (!m) continue;
    const n = FRACTION[m[1]!] ?? Number(m[1]);
    if (n > 0 && g > 0) return g / n;
  }
  return null;
}

/**
 * Household units for a food logged by weight (per 100 g), most natural first: pieces for meat and fish, then the
 * food's own measures (SR28 or the package label, in their order), then "1 serving (½ cup)" when only other cup
 * sizes are known. Foods with a real serving (builtin, own) return [] and keep their serving.
 */
export function householdPortions(food: Pick<Loggable, 'name' | 'serving_label' | 'portions'>): Portion[] {
  if (!isByWeight(food)) return [];
  const own = (food.portions ?? []).filter(([l, g]) => l && g > 0).map(([label, grams]): Portion => ({ label: label.trim(), grams }));
  const pieces = PIECEY.test(food.name) && !NOT_PIECES.test(food.name) ? [...PIECE_SIZES] : [];
  const out = [...pieces, ...own];
  const hasHalfCup = own.some((p) => /^(½|1\/2)\s*cup/i.test(p.label));
  const perCup = gramsPerCup(food.portions ?? []);
  if (perCup && !hasHalfCup && !DRINKY.test(food.name)) out.push({ label: '1 serving', grams: perCup / 2, note: '½ cup' });
  return out;
}

/** The secondary weight: oz (imperial) or g (metric). */
export function secondaryWeight(grams: number, units: Settings['units']): string {
  if (units === 'metric') return `${Math.max(1, Math.round(grams))} g`;
  const oz = grams / G_PER_OZ;
  return `${oz >= 10 ? Math.round(oz) : Math.max(0.1, round(oz, 1))} oz`;
}

/** "1 sm piece (1 oz)", "½ cup, chopped (2.8 oz)", "1 serving (½ cup · 2.8 oz)": at most 60 characters (serving_label). */
export function portionLabel(p: Portion, units: Settings['units']): string {
  const tail = ` (${[p.note, secondaryWeight(p.grams, units)].filter(Boolean).join(' · ')})`;
  const head = p.label.length + tail.length > 60 ? `${p.label.slice(0, 60 - tail.length - 1).trimEnd()}…` : p.label;
  return `${head}${tail}`;
}

/** Per-portion nutrients of a per-100 g food, unrounded (the diary rounds once, for the whole amount). */
export function perPortion(food: Nutrients, grams: number): Nutrients {
  const f = grams / 100;
  const out: Nutrients = { kcal: food.kcal * f };
  for (const k of ['protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sodium_mg', 'added_sugar_g', 'potassium_mg', 'sat_fat_g', 'caffeine_mg'] as const) {
    const v = food[k];
    if (typeof v === 'number') out[k] = v * f;
  }
  if (food.polyol_flag === true) out.polyol_flag = true;
  return out;
}

/** A by-weight food as one household portion of it: what the diary stores when logged by that portion. */
export function portionFood(food: Loggable, p: Portion, units: Settings['units']): Loggable {
  const { portions: _p, ...rest } = food;
  return { ...rest, ...perPortion(food, p.grams), serving_label: portionLabel(p, units) };
}

const NO_PLURAL = new Set(['oz', 'g', 'kg', 'ml', 'l', 'lb', 'tbsp', 'tsp', 'fl', 'sm', 'med', 'lg', 'small', 'medium', 'large', 'extra', 'thin', 'thick', 'whole']);
const SIZE = new Set(['sm', 'med', 'lg', 'small', 'medium', 'large', 'extra', 'thin', 'thick', 'whole', 'jumbo']);

function plural(word: string): string {
  const w = word.toLowerCase();
  if (NO_PLURAL.has(w) || !/^[a-z]+$/i.test(word) || w.endsWith('s')) return word;
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  if (/(ch|sh|x)$/i.test(word)) return `${word}es`;
  if (w === 'loaf') return `${word.slice(0, -1)}ves`;
  return `${word}s`;
}

/** Scales the weights in a trailing "( … )" group: "(1 oz)" × 2 → "(2 oz)", "(½ cup · 2.8 oz)" × 2 → "(½ cup · 5.6 oz)". */
function scaleWeights(text: string, n: number): string {
  return text.replace(/\(([^()]*)\)\s*$/, (_all, inner: string) => {
    const weights = inner.replace(/(\d+(?:\.\d+)?)\s?(oz|g|ml)\b/g, (_m, v: string, u: string) => `${u === 'oz' ? round(Number(v) * n, 1) : Math.round(Number(v) * n)} ${u}`);
    const cups = weights.replace(/(\d+(?:\.\d+)?|½|¼|¾|⅓|⅔)\s?cups?\b/g, (_m, v: string) => {
      const total = (FRACTION[v] ?? Number(v)) * n;
      return `${fmtQty(total)} ${total > 1 ? 'cups' : 'cup'}`;
    });
    return `(${cups})`;
  });
}

/**
 * How an amount reads in the diary and plan: "1 egg (50 g)", "2 eggs (100 g)", "2 sm pieces (2 oz)",
 * "1½ cups, chopped (7.4 oz)" from servings and a serving label. Labels without a leading "1 " read "2 × <label>".
 */
export function amountText(servings: number | undefined, label: string | undefined): string {
  const n = typeof servings === 'number' && servings > 0 ? servings : 1;
  const l = (label ?? '').trim();
  if (!l) return n === 1 ? '' : `${fmtQty(n)} servings`;
  if (n === 1) return l;
  const m = /^1 (.+)$/.exec(l);
  if (!m) return `${fmtQty(n)} × ${l}`;
  const words = m[1]!.split(' ');
  // Pluralise the noun: the first word, or the one after a size word ("sm piece" → "sm pieces").
  const i = SIZE.has(words[0]!.toLowerCase()) && words.length > 1 ? 1 : 0;
  const bare = words[i]!.replace(/[,;]$/, '');
  if (!bare.startsWith('(')) words[i] = plural(bare) + words[i]!.slice(bare.length);
  return `${fmtQty(n)} ${scaleWeights(words.join(' '), n)}`;
}
