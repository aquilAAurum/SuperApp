// @superapp/nutrition (ADR-024 #15): one deterministic flag engine for EatWell, Recipe Book and the
// core_recipes projection, so the apps can never disagree on whether a dish is safe (RB-4, T-103).
import { estimateGutFlags } from './gut-flags.ts';
import { avoidHits, detectTriggers, TRIGGER_BY_ID, type Scannable, type TriggerHit } from './triggers.ts';

export * from './triggers.ts';
export * from './gut-flags.ts';

/** Shown wherever flags appear (T-103, D18). Wording is mandated by ADR-024 #15. */
export const NUTRITION_DISCLAIMER =
  "Ingredient-scanning help only, not medical advice. Cannot detect cross-contamination, 'may contain' statements, or unlabelled packaged sub-ingredients.";

/** The US top-9 allergens: milk and wheat (gluten) are listed under Sensitivities in the engine, the rest under Allergens. */
export const TOP9_IDS: ReadonlySet<string> = new Set(['dairy', 'egg', 'peanut', 'tree_nuts', 'soy', 'fish', 'shellfish', 'sesame', 'gluten']);

export interface SwapHint{ id: string; label: string; hint: string }

/** Swap hints for the triggers a person avoids that a food hits (conservative: only the avoid list). */
export function swapHints(food: Scannable, avoid: string[]): SwapHint[] {
  return avoidHits(food, avoid).flatMap((h: TriggerHit) => {
    const hint = TRIGGER_BY_ID.get(h.id)?.hint;
    return hint ? [{ id: h.id, label: h.label, hint }] : [];
  });
}

export interface Flags {
  /** Every trigger present (FODMAP, sensitivities, allergens, gut). Never filtered by notes (T-103). */
  hits: TriggerHit[];
  /** The subset on the personal avoid list. */
  avoided: TriggerHit[];
  fodmap: 'low' | 'caution' | 'high';
  flareSafe: boolean;
  allergenIds: string[];
}

/** The full flag set for a dish: the one function Recipe Book, EatWell and the server projection share. */
export function flagsFor(food: Scannable, avoid: string[] = []): Flags {
  const hits = detectTriggers(food);
  const gut = estimateGutFlags(food);
  return {
    hits,
    avoided: avoid.length ? hits.filter((h) => avoid.includes(h.id)) : [],
    fodmap: gut.fodmap,
    flareSafe: gut.flareSafe,
    allergenIds: hits.filter((h) => TOP9_IDS.has(h.id)).map((h) => h.id),
  };
}
