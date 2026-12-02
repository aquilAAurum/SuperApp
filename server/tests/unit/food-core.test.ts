import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
type Product = { barcode: string | null; name: string; brand: string; per100: Record<string, number>; serving: { label: string; grams: number } | null; ingredients: string[] };
const lib = require('../../pb_hooks/lib/food-core.js') as {
  OFF: string;
  barcode: (s: unknown) => string | null;
  query: (s: unknown) => string | null;
  barcodeUrl: (c: string) => string;
  searchUrl: (q: string) => string;
  ingredients: (s: unknown) => string[];
  normalize: (p: unknown) => Product | null;
  normalizeSearch: (j: unknown) => Product[];
  fresh: (t: number, ttl: number, now: number) => boolean;
};

// Shaped like an Open Food Facts v2 product (values illustrative).
const YOGURT = {
  code: '0818290011565',
  product_name: 'Greek Yogurt, Strawberry',
  brands: 'Chobani, Danone',
  serving_size: '1 container (150 g)',
  serving_quantity: 150,
  nutriments: { 'energy-kcal_100g': 80, proteins_100g: 7.3, carbohydrates_100g: 10, fat_100g: 1.3, sugars_100g: 8.7, sodium_100g: 0.03 },
  ingredients_text: 'Cultured Nonfat Milk, Cane Sugar, Strawberries, Water, Fruit Pectin, Natural Flavors (contains milk), Lemon Juice Concentrate',
};

describe('food lookup rules (ADR-017)', () => {
  it('accepts only 8-14 digit barcodes and tidy search terms', () => {
    expect(lib.barcode('0818290011565')).toBe('0818290011565');
    expect(lib.barcode(' 0 8182-9001 1565 ')).toBe('0818290011565');
    expect(lib.barcode('1234567')).toBeNull();
    expect(lib.barcode('12345678901234567')).toBeNull();
    expect(lib.barcode('../../etc/passwd')).toBeNull();
    expect(lib.query('  Chobani   greek  ')).toBe('Chobani greek');
    expect(lib.query('a')).toBeNull();
    expect(lib.query('x'.repeat(300))).toHaveLength(100);
    expect(lib.query('<script>yogurt</script>')).toBe('script yogurt script');
  });

  it('builds URLs only on the fixed Open Food Facts host', () => {
    expect(lib.barcodeUrl('0818290011565').startsWith(`${lib.OFF}/api/v2/product/0818290011565.json?fields=`)).toBe(true);
    const u = new URL(lib.searchUrl("ben & jerry's"));
    expect(u.host).toBe('world.openfoodfacts.org');
    expect(u.searchParams.get('search_terms')).toBe("ben & jerry's");
  });

  it('normalizes a product: per 100 g, serving, first brand, ingredient lines', () => {
    expect(lib.normalize(YOGURT)).toEqual({
      barcode: '0818290011565',
      name: 'Greek Yogurt, Strawberry',
      brand: 'Chobani',
      per100: { kcal: 80, protein_g: 7.3, carbs_g: 10, fat_g: 1.3, sugar_g: 8.7, sodium_mg: 30 },
      serving: { label: '1 container (150 g)', grams: 150 },
      ingredients: ['Cultured Nonfat Milk', 'Cane Sugar', 'Strawberries', 'Water', 'Fruit Pectin', 'Natural Flavors (contains milk)', 'Lemon Juice Concentrate'],
    });
  });

  it('falls back to kJ and salt, and rejects unusable products', () => {
    const p = lib.normalize({ product_name: 'Oat drink', nutriments: { energy_100g: 192, salt_100g: 0.1 } })!;
    expect(p.per100).toMatchObject({ kcal: 46, sodium_mg: 39 });
    expect(p.serving).toBeNull();
    expect(lib.normalize({ product_name: 'No energy', nutriments: {} })).toBeNull();
    expect(lib.normalize({ nutriments: { 'energy-kcal_100g': 100 } })).toBeNull();
    expect(lib.normalize({ product_name: 'Bad', nutriments: { 'energy-kcal_100g': 99999 } })).toBeNull();
    expect(lib.normalize(null)).toBeNull();
  });

  it('strips control characters and caps sizes from untrusted product data', () => {
    const p = lib.normalize({ product_name: `Evil\u0000\u001b[31m${'x'.repeat(500)}`, nutriments: { 'energy-kcal_100g': 10 }, ingredients_text: Array.from({ length: 200 }, (_, i) => `i${i}`).join(', ') })!;
    expect([...p.name].every((c) => c.charCodeAt(0) >= 32)).toBe(true);
    expect(p.name.length).toBeLessThanOrEqual(120);
    expect(p.ingredients).toHaveLength(60);
  });

  it('dedupes search results and drops unusable ones', () => {
    const r = lib.normalizeSearch({ products: [YOGURT, { ...YOGURT }, { product_name: 'x' }, { ...YOGURT, code: '0000000000017', product_name: 'Greek Yogurt, Vanilla' }] });
    expect(r.map((p) => p.name)).toEqual(['Greek Yogurt, Strawberry', 'Greek Yogurt, Vanilla']);
    expect(lib.normalizeSearch({})).toEqual([]);
  });

  it('cache freshness', () => {
    expect(lib.fresh(1000, 500, 1400)).toBe(true);
    expect(lib.fresh(1000, 500, 1600)).toBe(false);
  });
});
