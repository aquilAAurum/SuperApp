import { describe, expect, it } from 'vitest';
import {
  cleanUpc,
  emptyFilter,
  emptyInput,
  filterRecipes,
  fitIngredients,
  ingredientFlags,
  ingredientFromProduct,
  ingredientHits,
  matchesQuery,
  normalizeRecipe,
  productLine,
  queryTerms,
  recipeFlags,
  saveBlocker,
  toRecord,
  type Ingredient,
  type Recipe,
} from './model.ts';

/** The product shape `sa.food.lookup` returns (contracts FoodProduct), as EatWell gets it. */
const yogurt = {
  barcode: '0818290011565',
  name: 'Greek Yogurt, Strawberry',
  brand: 'Demo Dairy',
  per100: { kcal: 80, protein_g: 7.3, carbs_g: 10, fat_g: 1.3, sugar_g: 8.7, sodium_mg: 30 },
  serving: { label: '1 container (150 g)', grams: 150 },
  ingredients: ['Cultured nonfat milk', 'Cane sugar', 'Strawberries'],
};

const recipe = (over: Partial<Recipe>): Recipe => ({ ...emptyInput(), id: 'r1', title: 'Test', ...over });

describe('Add by barcode (UPC/EAN)', () => {
  it('accepts 8 to 14 digits, ignoring spaces and dashes', () => {
    expect(cleanUpc('0 81829-00115 65')).toBe('0818290011565');
    expect(cleanUpc('12345670')).toBe('12345670');
    expect(cleanUpc('1234567')).toBeNull();
    expect(cleanUpc('123456789012345')).toBeNull();
    expect(cleanUpc('ABC12345')).toBeNull();
  });

  it('makes an ingredient line that carries the UPC, brand, label nutrition, serving and label ingredients', () => {
    const ing = ingredientFromProduct(yogurt, '0818290011565');
    expect(ing).toEqual({
      name: 'Greek Yogurt, Strawberry',
      product: {
        upc: '0818290011565',
        name: 'Greek Yogurt, Strawberry',
        brand: 'Demo Dairy',
        per100: { kcal: 80, protein_g: 7.3, carbs_g: 10, fat_g: 1.3, sugar_g: 8.7, sodium_mg: 30 },
        serving: { label: '1 container (150 g)', grams: 150 },
        label: ['Cultured nonfat milk', 'Cane sugar', 'Strawberries'],
      },
    });
    expect(productLine(ing.product!)).toBe('UPC 0818290011565 · Demo Dairy · Greek Yogurt, Strawberry · 80 kcal per 100 g · serving 1 container (150 g)');
  });

  it('uses the typed code when the product has no barcode, and bounds untrusted product text', () => {
    const odd = ingredientFromProduct({ ...yogurt, barcode: null, name: 'N'.repeat(300), brand: 'B'.repeat(300), per100: { kcal: 5000 } as never, ingredients: Array.from({ length: 100 }, () => 'x'.repeat(200)) }, '12345670');
    expect(odd.product!.upc).toBe('12345670');
    expect(odd.name).toHaveLength(120);
    expect(odd.product!.brand).toHaveLength(80);
    expect(odd.product!.per100).toBeUndefined();
    expect(odd.product!.label!.join('').length).toBeLessThanOrEqual(600);
  });

  it('stores the product on the ingredient and reads it back from the synced row', () => {
    const input = { ...emptyInput(), title: 'Parfait', ingredients: [{ qty: 1, unit: 'cup', ...ingredientFromProduct(yogurt, yogurt.barcode) }, { name: 'granola' }] };
    const rec = toRecord(input);
    const back = normalizeRecipe({ ...rec, id: 'p1' });
    expect(back.ingredients[0]).toEqual(input.ingredients[0]);
    expect(back.ingredients[1]).toEqual({ name: 'granola' });
  });

  it('drops a malformed stored product (no valid barcode) but keeps the line', () => {
    const r = normalizeRecipe({ id: 'x', title: 'X', ingredients: [{ name: 'milk', product: { upc: 'abc', brand: 'Z' } }, { name: 'egg', product: 'nope' }] });
    expect(r.ingredients).toEqual([{ name: 'milk' }, { name: 'egg' }]);
  });

  it('keeps the record under the 32 KB ingredients field by dropping label lists, then repeated product names', () => {
    const many: Ingredient[] = Array.from({ length: 100 }, (_, i) => ingredientFromProduct({ ...yogurt, name: `Product number ${i} with a longer name`, ingredients: Array.from({ length: 30 }, () => 'y'.repeat(19)) }, yogurt.barcode));
    const fitted = fitIngredients(many);
    expect(JSON.stringify(fitted).length).toBeLessThanOrEqual(32_000);
    expect(fitted.every((i) => i.product?.upc === yogurt.barcode && i.product.brand === 'Demo Dairy' && i.product.per100?.kcal === 80 && !i.product.label)).toBe(true);
    expect(saveBlocker({ ...emptyInput(), title: 'Big', ingredients: many })).toBeNull();
    // Small recipes keep everything.
    expect(fitIngredients(many.slice(0, 3))).toEqual(many.slice(0, 3));
    // Beyond what fits even then, Save explains instead of failing on the server.
    const huge: Ingredient[] = Array.from({ length: 300 }, (_, i) => ({ name: `line ${i} ${'q'.repeat(110)}` }));
    expect(saveBlocker({ ...emptyInput(), title: 'Huge', ingredients: huge })).toMatch(/remove some lines/);
  });

  it('scans the package label for allergens and triggers: "Greek Yogurt" flags milk from its label', () => {
    const ing = ingredientFromProduct(yogurt, yogurt.barcode);
    expect(ingredientFlags(ing, []).some((f) => f.id === 'dairy')).toBe(true);
    expect(recipeFlags({ title: 'Parfait', ingredients: [ing] }, []).allergenIds).toContain('dairy');
  });
});

describe('search by ingredient, product and UPC', () => {
  const parfait = recipe({ id: 'p', title: 'Breakfast parfait', ingredients: [{ qty: 1, unit: 'cup', ...ingredientFromProduct(yogurt, yogurt.barcode) }, { name: 'Granola', note: 'toasted oats' }] });
  const stir = recipe({ id: 's', title: 'Chicken stir-fry', tags: ['Weeknight'], ingredients: [{ name: 'Chicken Thighs' }, { name: 'brown rice' }, { name: 'garlic' }] });
  const all = [parfait, stir];
  const find = (q: string) => filterRecipes(all, { ...emptyFilter(), query: q }, []).map((r) => r.id);

  it('matches ingredient names case-insensitively and by part of a word', () => {
    expect(find('CHICKEN THIGH')).toEqual(['s']);
    expect(find('thigh')).toEqual(['s']);
    expect(find('Gran')).toEqual(['p']);
    expect(find('rice')).toEqual(['s']);
  });

  it('every word must match somewhere (title, tag or ingredient), in any order', () => {
    expect(find('garlic rice')).toEqual(['s']);
    expect(find('weeknight garlic')).toEqual(['s']);
    expect(find('garlic granola')).toEqual([]);
  });

  it('matches the product name, brand and UPC of barcode ingredients, and the line note', () => {
    expect(find('strawberry')).toEqual(['p']);
    expect(find('demo dairy')).toEqual(['p']);
    expect(find('0818290011565')).toEqual(['p']);
    expect(find('0 81829-00115 65')).toEqual(['p']);
    expect(find('8290011')).toEqual(['p']);
    expect(find('oats')).toEqual(['p']);
  });

  it('an empty query matches everything; title search still works', () => {
    expect(find('  ')).toEqual(['p', 's']);
    expect(find('parfait')).toEqual(['p']);
    expect(queryTerms(' Garlic  RICE ')).toEqual(['garlic', 'rice']);
    expect(matchesQuery(stir, '')).toBe(true);
  });

  it('names the ingredient lines a search hit, but not when the title alone matched', () => {
    expect(ingredientHits(stir, 'rice')).toEqual(['brown rice']);
    expect(ingredientHits(parfait, '0818290011565')).toEqual(['Greek Yogurt, Strawberry']);
    expect(ingredientHits(stir, 'chicken stir')).toEqual([]);
    expect(ingredientHits(stir, '')).toEqual([]);
  });
});
