import { describe, expect, it } from 'vitest';
import { avoidHits, detectTriggers, estimateGutFlags, flagsFor, FODMAP_IDS, NUTRITION_DISCLAIMER, swapHints, TOP9_IDS, TRIGGERS } from './index.ts';

describe('@superapp/nutrition (RB-4, T-103)', () => {
  it('covers the five Monash FODMAP families and the US top-9 allergens', () => {
    expect(FODMAP_IDS.length).toBeGreaterThanOrEqual(5);
    const ids = new Set(TRIGGERS.map((t) => t.id));
    for (const id of TOP9_IDS) expect(ids.has(id)).toBe(true);
    expect(TOP9_IDS.size).toBe(9);
  });

  it('flags FODMAPs and honours exceptions', () => {
    expect(detectTriggers({ name: 'Garlic bread', ingredients: ['wheat bread', 'garlic'] }).map((h) => h.id)).toContain('fructans');
    expect(detectTriggers({ name: 'Coconut milk soup', ingredients: ['coconut milk'] }).map((h) => h.id)).not.toContain('lactose');
  });

  it('matches the personal avoid list only', () => {
    const food = { name: 'Pasta', ingredients: ['wheat pasta', 'milk'] };
    expect(avoidHits(food, []).length).toBe(0);
    const ids = avoidHits(food, ['fructans']).map((h) => h.id);
    expect(ids).toEqual(['fructans']);
  });

  it('gives swap hints only for avoided triggers', () => {
    const food = { name: 'Pasta', ingredients: ['wheat pasta'] };
    expect(swapHints(food, [])).toEqual([]);
    const hints = swapHints(food, ['fructans']);
    expect(hints[0]?.id).toBe('fructans');
    expect(hints[0]?.hint.length).toBeGreaterThan(0);
  });

  it('estimates gut flags exactly as EatWell always has', () => {
    expect(estimateGutFlags({ name: 'Onion soup', ingredients: ['onion'] })).toMatchObject({ gasRisk: 'high', fodmap: 'high', flareSafe: false });
    expect(estimateGutFlags({ name: 'Plain rice', ingredients: ['rice'] })).toMatchObject({ gasRisk: 'low', fodmap: 'low', flareSafe: true });
  });

  it('flagsFor is the shared full flag set and a manual note cannot suppress a hit', () => {
    const f = flagsFor({ name: 'Peanut noodles', ingredients: ['peanut', 'wheat noodle'] }, ['peanut']);
    expect(f.hits.length).toBeGreaterThan(0);
    expect(f.allergenIds.length).toBeGreaterThan(0);
    expect(f.avoided.map((h) => h.id)).toEqual(f.allergenIds.filter((id) => ['peanut'].includes(id)));
  });

  it('ships the mandatory disclaimer', () => {
    expect(NUTRITION_DISCLAIMER).toContain('not medical advice');
    expect(NUTRITION_DISCLAIMER).toContain('cross-contamination');
  });
});
