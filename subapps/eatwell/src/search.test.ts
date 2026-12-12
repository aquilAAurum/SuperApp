import { describe, expect, it } from 'vitest';
import { rankFoods } from './search.ts';
import type { Entry } from './model.ts';

const today = '2026-12-10'; // Thursday; week starts 2026-12-07
const entry = (id: string, name: string, meal: Entry['meal'], date: string, at = '12:00'): Entry => ({ id, name, meal, date, kcal: 100, logged_at: `${date}T${at}:00.000Z` });

describe('rankFoods', () => {
  const base = {
    meal: 'breakfast' as const,
    today,
    groceries: [
      { id: 'g1', name: 'Greek yogurt', checked: false },
      { id: 'g2', name: 'Greek salad', checked: true },
      { id: 'g3', name: 'Greek olives', checked: false, deleted: true },
    ],
    plan: [
      { id: 'p1', date: '2026-12-09', meal: 'dinner' as const, name: 'Greek chicken bowl' },
      { id: 'p2', date: '2026-12-20', meal: 'dinner' as const, name: 'Greek lamb' },
      { id: 'p3', date: '2026-12-08', meal: 'lunch' as const, name: 'greek yogurts' },
    ],
    entries: [entry('e1', 'Greek yogurt', 'breakfast', '2026-12-09'), entry('e2', 'Greek yogurt', 'breakfast', '2026-12-08'), entry('e3', 'Greek honey toast', 'snack', '2026-12-01')],
    foods: [{ id: 'f1', name: 'Greek protein shake', kcal: 150 }],
    recipes: [{ id: 'r1', name: 'Greek pasta salad' }],
  };

  it('orders tiers 1 → 4 and dedupes by normalized name', () => {
    const hits = rankFoods({ ...base, query: 'greek' });
    const tiers = hits.map((h) => h.tier);
    expect(tiers).toEqual([...tiers].sort());
    expect(new Set(tiers)).toEqual(new Set([1, 2, 3, 4]));
    const t1 = hits.filter((h) => h.tier === 1).map((h) => h.name);
    expect(t1).toContain('Greek yogurt');
    expect(t1).toContain('Greek chicken bowl');
    expect(t1).not.toContain('Greek salad'); // checked
    expect(t1).not.toContain('Greek olives'); // deleted
    expect(t1).not.toContain('Greek lamb'); // not this week
    expect(t1.filter((n) => /yogurt/i.test(n))).toHaveLength(1); // list + plan + plural deduped
    // already surfaced in tier 1, so not repeated in tier 2
    expect(hits.filter((h) => /^greek yogurt$/i.test(h.name))).toHaveLength(1);
    expect(hits.find((h) => h.name === 'Greek yogurt')!.badge).toBe('In pantry / list');
  });

  it('badges each tier', () => {
    const hits = rankFoods({ ...base, query: 'greek' });
    expect(hits.find((h) => h.name === 'Greek honey toast')).toMatchObject({ tier: 2, badge: 'Recent / Frequent' });
    expect(hits.find((h) => h.name === 'Greek protein shake')).toMatchObject({ tier: 2 });
    expect(hits.find((h) => h.name === 'Greek pasta salad')).toMatchObject({ tier: 3, badge: 'Recipe Book' });
    const starter = rankFoods({ ...base, query: 'oatmeal' });
    expect(starter[0]).toMatchObject({ tier: 4, badge: 'Starter DB' });
  });

  it('ranks frequent, recent, meal-matching foods higher within tier 2', () => {
    const entries = [
      entry('a1', 'Banana', 'snack', '2026-12-01'),
      entry('b1', 'Banana oat bar', 'breakfast', '2026-12-09'),
      entry('b2', 'Banana oat bar', 'breakfast', '2026-12-08'),
      entry('b3', 'Banana oat bar', 'breakfast', '2026-12-07'),
    ];
    const hits = rankFoods({ query: 'banana', meal: 'breakfast', entries, today });
    expect(hits.slice(0, 2).map((h) => h.name)).toEqual(['Banana oat bar', 'Banana']);
  });

  it('empty query returns instant pantry/list and frequent items only', () => {
    const hits = rankFoods({ ...base, query: '  ' });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.tier <= 2)).toBe(true);
    expect(hits[0]!.tier).toBe(1);
    expect(rankFoods({ query: '' })).toEqual([]);
  });

  it('gentleOnly filters the starter DB but not the owner’s own foods', () => {
    const all = rankFoods({ query: 'egg' });
    const gentle = rankFoods({ query: 'egg', gentleOnly: true });
    expect(gentle.length).toBeLessThanOrEqual(all.length);
    expect(gentle.every((h) => h.tier !== 4 || h.gentle)).toBe(true);
    expect(rankFoods({ query: 'chili', gentleOnly: true, foods: [{ id: 'f', name: 'Chili' }] })).toHaveLength(1);
  });

  it('ignores deleted entries and own-food favourites stubs', () => {
    const hits = rankFoods({ query: 'x', entries: [{ ...entry('d', 'Xanthan', 'snack', today), deleted: true }], foods: [{ id: 'f', name: 'Xylitol', builtin_ref: 'b:oats' }] });
    expect(hits.filter((h) => h.tier <= 3)).toEqual([]);
  });

  it('EW-12 recentFirst: logged foods rank ahead of the list, and a food in both shows as recent', () => {
    const hits = rankFoods({ ...base, query: 'greek', recentFirst: true });
    expect(hits[0]).toMatchObject({ tier: 2, name: 'Greek yogurt', source: 'entry' });
    const tiers = hits.map((h) => h.tier);
    const order = [2, 1, 3, 4];
    expect(tiers.map((t) => order.indexOf(t))).toEqual([...tiers.map((t) => order.indexOf(t))].sort((a, b) => a - b));
    expect(hits.filter((h) => ['greek yogurt', 'greek yogurts'].includes(h.name.toLowerCase()))).toHaveLength(1);
    // The list still follows the recents, ahead of Recipe Book and the starter DB.
    expect(hits.find((h) => h.tier === 1)?.name).toBe('Greek chicken bowl');
  });
});
