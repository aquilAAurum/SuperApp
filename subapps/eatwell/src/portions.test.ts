import { describe, expect, it } from 'vitest';
import { PER_100G, perServing, scale, type Loggable } from './model.ts';
import { amountText, G_PER_OZ, householdPortions, perPortion, portionFood, portionLabel, secondaryWeight } from './portions.ts';

const db = (name: string, portions: [string, number][], kcal = 100): Loggable => ({ ref: 'u:x', name, serving_label: PER_100G, source: 'db', favorite: false, kcal, protein_g: 20, portions });

describe('EW-13 household portions', () => {
  it('meat and fish start with piece sizes (sm 1 oz, med 3 oz, lg 6 oz), then their own measures', () => {
    const p = householdPortions(db('Chicken, broilers or fryers, breast, meat only, cooked, roasted', [['1 cup, chopped or diced', 140]]));
    expect(p.map((x) => x.label)).toEqual(['1 sm piece', '1 med piece', '1 lg piece', '1 cup, chopped or diced', '1 serving']);
    expect(p[0]!.grams).toBeCloseTo(G_PER_OZ);
    expect(portionLabel(p[0]!, 'imperial')).toBe('1 sm piece (1 oz)');
    expect(portionLabel(p[1]!, 'metric')).toBe('1 med piece (85 g)');
  });

  it('keeps the food database order first for everything else, so existing defaults do not move', () => {
    const rice = householdPortions(db('Rice, white, long-grain, regular, cooked, enriched', [['1 cup', 158]]));
    expect(rice[0]).toEqual({ label: '1 cup', grams: 158 });
    expect(householdPortions(db('Chicken broth', [['1 cup', 240]])).map((x) => x.label)).toEqual(['1 cup', '1 serving']);
  });

  it('adds "1 serving (½ cup)" from a cup size, unless ½ cup is already there or it is a drink', () => {
    const broccoli = householdPortions(db('Broccoli, cooked, boiled, drained, without salt', [['½ cup, chopped', 78]]));
    expect(broccoli.map((x) => x.label)).toEqual(['½ cup, chopped']);
    expect(portionLabel(broccoli[0]!, 'imperial')).toBe('½ cup, chopped (2.8 oz)');
    const peas = householdPortions(db('Peas, green, cooked', [['1 cup', 160]]));
    expect(peas[1]).toEqual({ label: '1 serving', grams: 80, note: '½ cup' });
    expect(portionLabel(peas[1]!, 'imperial')).toBe('1 serving (½ cup · 2.8 oz)');
    expect(householdPortions(db('Milk, whole', [['1 cup', 244]])).map((x) => x.label)).toEqual(['1 cup']);
  });

  it('foods with a real serving have no household units (they keep their serving)', () => {
    expect(householdPortions({ name: 'Egg', serving_label: '1 egg (50 g)', portions: [] })).toEqual([]);
  });

  it('labels fit the 60-character serving label', () => {
    const long = { label: '1 unit, (yield from 1 lb ready-to-cook chicken) with extra words here', grams: 52 };
    const l = portionLabel(long, 'imperial');
    expect(l.length).toBeLessThanOrEqual(60);
    expect(l.endsWith('(1.8 oz)')).toBe(true);
  });

  it('secondary weight is oz (imperial) or g (metric)', () => {
    expect(secondaryWeight(28.35, 'imperial')).toBe('1 oz');
    expect(secondaryWeight(8.5, 'imperial')).toBe('0.3 oz');
    expect(secondaryWeight(340, 'imperial')).toBe('12 oz');
    expect(secondaryWeight(78, 'metric')).toBe('78 g');
  });

  it('a portion food stores per-portion nutrients that scale back to the same totals as by weight', () => {
    const chicken = db('Chicken breast, roasted', [], 165);
    const p = householdPortions(chicken)[1]!; // med piece, 3 oz
    const f = portionFood(chicken, p, 'imperial');
    expect(f.serving_label).toBe('1 med piece (3 oz)');
    expect(f.portions).toBeUndefined();
    expect(scale(f, 2).kcal).toBe(scale(chicken, (2 * p.grams) / 100).kcal);
    expect(perPortion(chicken, 50).kcal).toBeCloseTo(82.5);
    // Logged as 2 pieces, then edited: per-serving is one piece again.
    const entry = { id: 'e', date: '2026-12-12', meal: 'dinner' as const, name: chicken.name, servings: 2, serving_label: f.serving_label, ...scale(f, 2) };
    expect(perServing(entry).kcal).toBeCloseTo(scale(f, 2).kcal / 2);
  });
});

describe('EW-13 amount text', () => {
  it('reads as pieces and household sizes, weight second', () => {
    expect(amountText(1, '1 egg (50 g)')).toBe('1 egg (50 g)');
    expect(amountText(2, '1 egg (50 g)')).toBe('2 eggs (100 g)');
    expect(amountText(1, '1 sm piece (1 oz)')).toBe('1 sm piece (1 oz)');
    expect(amountText(2, '1 sm piece (1 oz)')).toBe('2 sm pieces (2 oz)');
    expect(amountText(2, '1 serving (½ cup · 2.8 oz)')).toBe('2 servings (1 cup · 5.6 oz)');
    expect(amountText(1.5, '1 cup, chopped (4.9 oz)')).toBe('1½ cups, chopped (7.4 oz)');
    expect(amountText(3, '1 slice (25 g)')).toBe('3 slices (75 g)');
  });

  it('older labels still display', () => {
    expect(amountText(2, '2 slices (16 g)')).toBe('2 × 2 slices (16 g)');
    expect(amountText(1, '170 g container')).toBe('170 g container');
    expect(amountText(undefined, '1 serving')).toBe('1 serving');
    expect(amountText(2, '')).toBe('2 servings');
    expect(amountText(1, undefined)).toBe('');
  });
});
