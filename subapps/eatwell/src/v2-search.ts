// Shopping-list-first search for the add-food sheet (SA-2026-019 EW-7): runs rankFoods() (tiers 1..4) and turns the
// hits into loggable foods grouped by tier. Tier 5 (online lookup) is an explicit button in main.ts and never a result.
import { perServing, searchFoods, type Loggable, type Meal, type Raw } from './model.ts';
import type { PlanItem, Recipe } from './plan.ts';
import { rankFoods, TIER_BADGE, type SearchTier } from './search.ts';

export interface TierGroup {
  tier: SearchTier;
  title: string;
  items: Loggable[];
}

export function tieredResults(a: {
  query: string;
  meal: Meal;
  raw: Raw;
  /** Saved Recipe Book recipes (core_recipes), as loggable foods. */
  coreFoods: Loggable[];
  /** Everything loggable: core recipes + catalog(raw). */
  catalog: Loggable[];
  planItem: (p: PlanItem) => Loggable;
  gentle: boolean;
  isGentle: (f: Loggable) => boolean;
}): TierGroup[] {
  const { raw } = a;
  const recipes: Recipe[] = [...raw.recipes, ...a.coreFoods.map((f): Recipe => ({ id: f.ref, name: f.name, kcal: f.kcal, favorite: f.favorite }))];
  const hits = rankFoods({ query: a.query, meal: a.meal, groceries: raw.groceries, plan: raw.plan, entries: raw.entries, foods: raw.foods, recipes });
  const byRef = new Map(a.catalog.map((f) => [f.ref, f]));
  const seen = new Set<string>();
  const groups = new Map<SearchTier, Loggable[]>();
  const put = (tier: SearchTier, f: Loggable | undefined) => {
    if (!f) return;
    const key = f.ref || `n:${f.name.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    groups.set(tier, [...(groups.get(tier) ?? []), f]);
  };

  for (const hit of hits) {
    switch (hit.source) {
      case 'builtin':
      case 'food':
        put(hit.tier, byRef.get(hit.ref));
        break;
      case 'recipe':
        put(hit.tier, byRef.get(hit.ref) ?? byRef.get(hit.ref.slice(2)));
        break;
      case 'entry': {
        const e = raw.entries.find((x) => x.id === hit.ref);
        if (e) {
          const per = perServing(e);
          put(hit.tier, { ref: e.food_ref || '', name: e.name, brand: e.brand, serving_label: e.serving_label || '1 serving', source: 'recent', favorite: false, ...per, kcal: Math.round(per.kcal) });
        }
        break;
      }
      case 'plan': {
        const p = raw.plan.find((x) => x.id === hit.ref);
        if (p) put(hit.tier, a.planItem(p));
        break;
      }
      case 'grocery':
        // A list item is only loggable when the catalog knows it; otherwise it just stays on the list.
        put(hit.tier, searchFoods(a.catalog, hit.name, 1)[0]);
        break;
    }
  }
  // The reference database (SR28 rows) is part of the Starter DB tier but not of rankFoods' curated set.
  for (const f of searchFoods(a.catalog, a.query)) if (f.source === 'db') put(4, f);

  return ([1, 2, 3, 4] as SearchTier[])
    .map((tier) => {
      const items = groups.get(tier) ?? [];
      return { tier, title: TIER_BADGE[tier], items: a.gentle ? [...items.filter(a.isGentle), ...items.filter((f) => !a.isGentle(f))] : items };
    })
    .filter((g) => g.items.length > 0);
}
