// Gas / FODMAP / flare-safe summary from the trigger engine (moved from EatWell's gut.ts, behaviour
// unchanged). Pure. The symptom check-in and suspect-finding code stays in EatWell: it needs EatWell's records.
import { detectTriggers, FODMAP_IDS, impliedIngredients, type Scannable } from './triggers.ts';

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
