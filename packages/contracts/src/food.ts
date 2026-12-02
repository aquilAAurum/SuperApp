/**
 * Packaged-food lookup (API 1.5, ADR-017). The shell asks the owner's server, which queries Open Food
 * Facts on a fixed host and caches the answer; the phone never contacts a third party itself.
 * Nutrients are per 100 g (sodium in mg); `serving` is the label's serving when it states a weight.
 */
export interface FoodProduct {
  barcode: string | null;
  name: string;
  brand: string;
  per100: { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g?: number; sugar_g?: number; sodium_mg?: number };
  serving: { label: string; grams: number } | null;
  /** Ingredient lines from the label (for allergen and trigger checks). */
  ingredients: string[];
}

export interface FoodLookupResult {
  product: FoodProduct;
  /** Answered from the server's cache rather than a fresh fetch. */
  cached: boolean;
}

export interface FoodSearchResult {
  products: FoodProduct[];
  cached: boolean;
}
