// Shopping-list-first food search (SA-2026-019 EW-7). Pure and fast: tiers 1..4 are ranked locally; tier 5
// (online lookup) is an explicit button in the UI and never a result here.
//   1 In pantry / list     active unchecked groceries + this week's plan
//   2 Recent / Frequent    logged entries (frequency + recency + meal-of-day affinity) and own foods
//   3 Recipe Book          core_recipes
//   4 Starter DB           built-in foods
import { BUILTIN_FOODS, type BuiltinFood } from './foods.ts';
import { addDays, stem, type Entry, type Meal, type OwnFood } from './model.ts';
import { weekStart, type Grocery, type PlanItem, type Recipe } from './plan.ts';

export type SearchTier = 1 | 2 | 3 | 4;
export const TIER_BADGE: Record<SearchTier, string> = { 1: 'In pantry / list', 2: 'Recent / Frequent', 3: 'Recipe Book', 4: 'Starter DB' };

export interface SearchHit {
  tier: SearchTier;
  badge: string;
  name: string;
  /** Where the hit came from, so the UI can open the right editor. */
  source: 'grocery' | 'plan' | 'entry' | 'food' | 'recipe' | 'builtin';
  /** Record id / builtin key (entries use their most recent entry's id). */
  ref: string;
  score: number;
  kcal?: number;
  serving_label?: string;
  gentle?: boolean;
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').trim();
const wordsOf = (s: string) => norm(s).split(/\s+/).filter(Boolean).map(stem);
const identity = (s: string) => wordsOf(s).join(' ');

/** Every query word must prefix a name word. Returns a small relevance bonus, or null for no match. */
function matchScore(name: string, q: string[], phrase: string): number | null {
  const w = wordsOf(name);
  if (!q.every((qw) => w.some((x) => x.startsWith(qw)))) return null;
  let s = 0;
  if (norm(name).startsWith(phrase)) s += 10;
  if (w[0]?.startsWith(q[0]!)) s += 6;
  return s - name.length / 100;
}

export interface RankInput {
  query: string;
  meal?: Meal;
  groceries?: Grocery[];
  plan?: PlanItem[];
  entries?: Entry[];
  foods?: OwnFood[];
  recipes?: Recipe[];
  builtins?: readonly BuiltinFood[];
  gentleOnly?: boolean;
  /** Today, for "this week's plan" and recency (default: the entries' newest date). */
  today?: string;
  limit?: number;
  /** EW-12: rank logged foods (tier 2) ahead of the list (tier 1); a food on both shows as Recent. */
  recentFirst?: boolean;
}

export function rankFoods(i: RankInput): SearchHit[] {
  const q = wordsOf(i.query);
  const phrase = norm(i.query);
  const empty = q.length === 0;
  const seen = new Set<string>();
  const hits: SearchHit[] = [];
  const add = (h: Omit<SearchHit, 'badge' | 'score'> & { score: number }, key: string, bonus: number | null) => {
    if (bonus === null) return;
    const id = identity(key);
    if (seen.has(id)) return;
    seen.add(id);
    hits.push({ ...h, badge: TIER_BADGE[h.tier], score: h.score + bonus });
  };
  const bonus = (name: string) => (empty ? 0 : matchScore(name, q, phrase));

  const live = (i.entries ?? []).filter((e) => !e.deleted);
  const today = i.today ?? live.reduce((m, e) => (e.date > m ? e.date : m), '');
  const ws = today ? weekStart(today) : '';

  // Tier 1: unchecked groceries, then this week's plan.
  const tier1 = () => {
    for (const g of i.groceries ?? []) if (!g.deleted && !g.checked) add({ tier: 1, source: 'grocery', name: g.name, ref: g.id, score: 100 }, g.name, bonus(g.name));
    for (const p of i.plan ?? []) {
      if (p.deleted || !ws || p.date < ws || p.date > addDays(ws, 6)) continue;
      add({ tier: 1, source: 'plan', name: p.name, ref: p.id, score: 90, kcal: p.kcal, serving_label: p.serving_label }, p.name, bonus(p.name));
    }
  };

  // Tier 2: logged foods by frequency + recency + meal affinity, then own foods.
  const tier2 = () => {
    const groups = new Map<string, { e: Entry; n: number; meal: number; newest: string }>();
    for (const e of live) {
      const k = identity(e.name);
      const g = groups.get(k);
      const at = e.logged_at ?? e.date;
      if (!g) groups.set(k, { e, n: 1, meal: e.meal === i.meal ? 1 : 0, newest: at });
      else {
        g.n++;
        if (e.meal === i.meal) g.meal++;
        if (at > g.newest) {
          g.newest = at;
          g.e = e;
        }
      }
    }
    const newestAll = [...groups.values()].reduce((m, g) => (g.newest > m ? g.newest : m), '');
    const newestMs = Date.parse(newestAll) || 0;
    for (const g of groups.values()) {
      const ageDays = newestMs ? Math.max(0, (newestMs - (Date.parse(g.newest) || newestMs)) / 864e5) : 0;
      const freq = Math.min(g.n, 20) * 1.5;
      const recency = Math.max(0, 10 - ageDays / 3);
      const affinity = i.meal && g.n ? (g.meal / g.n) * 8 : 0;
      add({ tier: 2, source: 'entry', name: g.e.name, ref: g.e.id, score: 50 + freq + recency + affinity, kcal: g.e.kcal, serving_label: g.e.serving_label }, g.e.name, bonus(g.e.name));
    }
    for (const f of i.foods ?? []) {
      if (f.deleted || f.builtin_ref) continue;
      add({ tier: 2, source: 'food', name: f.name, ref: f.id, score: 48 + (f.favorite ? 6 : 0), kcal: f.kcal, serving_label: f.serving_label }, f.name, bonus(f.name));
    }
  };
  // Whichever tier runs first claims a food that is in both (identity dedupe).
  if (i.recentFirst) {
    tier2();
    tier1();
  } else {
    tier1();
    tier2();
  }

  // Tier 3: recipes (a query is required; the empty state is tiers 1 and 2 only).
  if (!empty) for (const r of i.recipes ?? []) if (!r.deleted) add({ tier: 3, source: 'recipe', name: r.name, ref: `r:${r.id}`, score: 20 + (r.favorite ? 5 : 0), kcal: r.kcal }, r.name, bonus(r.name));

  // Tier 4: starter DB.
  if (!empty) {
    for (const b of i.builtins ?? BUILTIN_FOODS) {
      if (i.gentleOnly && !b.gentle) continue;
      add({ tier: 4, source: 'builtin', name: b.name, ref: `b:${b.key}`, score: 0, kcal: b.n.kcal, serving_label: b.serving, gentle: b.gentle }, b.name, bonus(b.name));
    }
  }

  // gentleOnly filters the starter DB only; the owner's own list and history are never hidden by guesswork.
  const out = hits;
  const rank = (t: SearchTier) => (i.recentFirst ? [2, 1, 3, 4].indexOf(t) : t);
  out.sort((a, b) => rank(a.tier) - rank(b.tier) || b.score - a.score || a.name.localeCompare(b.name));
  const limit = i.limit ?? (empty ? 12 : 60);
  return out.slice(0, limit);
}
