import { describe, expect, it } from 'vitest';
import { NUTRITION_DISCLAIMER } from '@superapp/nutrition';
import {
  activeFilterNames,
  cleanAvoid,
  emptyFilter,
  emptyInput,
  filterRecipes,
  fmtClock,
  fmtQty,
  ingredientFlags,
  normalizeRecipe,
  parseClock,
  parseIngredient,
  parseServings,
  recipeFlags,
  saveBlocker,
  scaleFactor,
  scaleIngredient,
  stepLink,
  swapIdeas,
  toRecord,
  youtubeId,
  type Recipe,
} from './model.ts';
import { classifyShared, parseDuration, parsePaste } from './parser.ts';

const recipe = (over: Partial<Recipe>): Recipe => ({ ...emptyInput(), id: 'r1', title: 'Test', ...over });

describe('ingredient lines and the scaler', () => {
  it.each([
    ['1½ cups basmati rice', { qty: 1.5, unit: 'cup', name: 'basmati rice' }],
    ['2 cloves garlic, minced', { qty: 2, unit: 'clove', name: 'garlic', note: 'minced' }],
    ['¾ tsp salt', { qty: 0.75, unit: 'tsp', name: 'salt' }],
    ['1 1/2 tbsp olive oil', { qty: 1.5, unit: 'tbsp', name: 'olive oil' }],
    ['salt to taste', { name: 'salt to taste' }],
  ])('parses %s', (line, want) => expect(parseIngredient(line)).toEqual(want));

  it('formats clean fractions', () => {
    expect(fmtQty(0.5)).toEqual({ text: '½', exact: true });
    expect(fmtQty(0.25).text).toBe('¼');
    expect(fmtQty(0.75).text).toBe('¾');
    expect(fmtQty(1.5).text).toBe('1½');
    expect(fmtQty(3).text).toBe('3');
  });

  it('scales by ½×, 1.5×, 2× and a custom count', () => {
    const rice = { qty: 1.5, unit: 'cup', name: 'rice' };
    expect(scaleIngredient(rice, 0.5).text).toBe('¾ cup rice');
    expect(scaleIngredient(rice, 1.5).text).toBe('2¼ cups rice');
    expect(scaleIngredient(rice, 2).text).toBe('3 cups rice');
    expect(scaleIngredient({ qty: 0.5, unit: 'tsp', name: 'salt' }, 0.5).text).toBe('¼ tsp salt');
    expect(scaleFactor(4, 6)).toBe(1.5);
    expect(scaleFactor(null, 3)).toBe(3);
  });

  it('marks quantities that cannot be shown cleanly as approximate and never drops a line', () => {
    expect(scaleIngredient({ qty: 1, unit: 'cup', name: 'flour' }, 1 / 7).approx).toBe(true);
    expect(scaleIngredient({ name: 'salt to taste' }, 2)).toEqual({ text: 'salt to taste', approx: false });
  });

  it('validates the servings box (1–99 whole)', () => {
    expect(parseServings('8')).toBe(8);
    expect(parseServings('0')).toBeNull();
    expect(parseServings('100')).toBeNull();
    expect(parseServings('2.5')).toBeNull();
    expect(parseServings('')).toBeNull();
  });
});

describe('YouTube step links (T-100)', () => {
  it('builds only https://youtu.be/<id>?t=<int> from a validated id', () => {
    expect(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://youtu.be/dQw4w9WgXcQ?t=5')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(stepLink('https://youtu.be/dQw4w9WgXcQ', 42)).toBe('https://youtu.be/dQw4w9WgXcQ?t=42');
  });
  it('rejects other hosts, bad ids and bad timestamps', () => {
    expect(youtubeId('https://evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(youtubeId('http://youtu.be/dQw4w9WgXcQ')).toBeNull();
    expect(youtubeId('https://youtu.be/short')).toBeNull();
    expect(stepLink('https://youtu.be/dQw4w9WgXcQ', -1)).toBeNull();
    expect(stepLink('https://youtu.be/dQw4w9WgXcQ', 1.5)).toBeNull();
    expect(stepLink('https://example.com/x', 5)).toBeNull();
    expect(stepLink('https://youtu.be/dQw4w9WgXcQ', undefined)).toBeNull();
  });
  it('formats and parses m:ss', () => {
    expect(fmtClock(42)).toBe('0:42');
    expect(fmtClock(3723)).toBe('1:02:03');
    expect(parseClock('2:15')).toBe(135);
    expect(parseClock('90')).toBe(90);
    expect(parseClock('1:75')).toBeNull();
    expect(parseClock('abc')).toBeNull();
  });
});

describe('Copy & Paste parser (RB-3, offline)', () => {
  const text = `Lemon Chicken & Rice
Serves 4
Prep time: 15 min
Cook time: 1 hr 5 min
https://example.com/lemon-chicken

Ingredients
1½ cups basmati rice
2 cloves garlic, minced
For the sauce:
1 lemon, zested
½ cup chicken stock

Instructions
1. Heat the oil in a large pan.
2. Add the rice and stir for two minutes.
Step 3: Pour in the stock and simmer.`;

  it('turns headed text into a structured draft', () => {
    const { draft, warnings } = parsePaste(text);
    expect(draft.title).toBe('Lemon Chicken & Rice');
    expect(draft.yield_servings).toBe(4);
    expect(draft.prep_min).toBe(15);
    expect(draft.cook_min).toBe(65);
    expect(draft.source_url).toBe('https://example.com/lemon-chicken');
    expect(draft.source_kind).toBe('paste');
    expect(draft.ingredients).toHaveLength(4);
    expect(draft.ingredients[0]).toEqual({ qty: 1.5, unit: 'cup', name: 'basmati rice' });
    expect(draft.ingredients[2]).toEqual({ qty: 1, name: 'lemon', note: 'zested', group: 'For the sauce' });
    expect(draft.steps.map((s) => s.text)).toEqual(['Heat the oil in a large pan.', 'Add the rice and stir for two minutes.', 'Pour in the stock and simmer.']);
    expect(warnings).toEqual([]);
  });

  it('copes with no headers at all', () => {
    const { draft } = parsePaste(`Pancakes\n2 cups flour\n1 cup milk\n2 eggs\n1. Whisk everything together until smooth.\n2. Fry in a hot pan.`);
    expect(draft.title).toBe('Pancakes');
    expect(draft.ingredients.map((i) => i.name)).toEqual(['flour', 'milk', 'eggs']);
    expect(draft.steps).toHaveLength(2);
  });

  it('warns about what it could not find and never throws on junk', () => {
    expect(parsePaste('').warnings.length).toBeGreaterThan(0);
    const { draft, warnings } = parsePaste('Ingredients\n2 eggs');
    expect(draft.ingredients).toHaveLength(1);
    expect(warnings).toEqual(expect.arrayContaining(['No title found: add one.', 'No steps found: add some below.']));
  });

  it('only takes https source links', () => {
    expect(parsePaste('Soup\nhttp://example.com/soup\nIngredients\n1 onion').draft.source_url).toBe('');
  });

  it('reads durations', () => {
    expect(parseDuration('1 hr 15 min')).toBe(75);
    expect(parseDuration('45 minutes')).toBe(45);
    expect(parseDuration('1h')).toBe(60);
    expect(parseDuration('soon')).toBeNull();
  });

  it('classifies shared text', () => {
    expect(classifyShared('https://youtu.be/dQw4w9WgXcQ')).toEqual({ kind: 'url', url: 'https://youtu.be/dQw4w9WgXcQ' });
    expect(classifyShared('Great pasta\nhttps://example.com/pasta')).toEqual({ kind: 'url', url: 'https://example.com/pasta' });
    expect(classifyShared('2 eggs\n1 cup flour').kind).toBe('text');
    expect(classifyShared('http://example.com').kind).toBe('text');
  });
});

describe('dietary engine (RB-4)', () => {
  it('flags FODMAP, allergens and the avoid list with words, not colour', () => {
    const garlic = ingredientFlags({ qty: 2, unit: 'clove', name: 'garlic' }, ['garlic']);
    expect(garlic.some((f) => f.kind === 'FODMAP' && f.label === 'Fructans')).toBe(true);
    expect(garlic.find((f) => f.id === 'garlic')?.avoided).toBe(true);
    for (const f of garlic) expect(f.text).toMatch(/FODMAP|Sensitivity|Contains/);
    expect(ingredientFlags({ name: 'milk' }, []).some((f) => f.kind === 'Allergen' && f.text.startsWith('△ Contains'))).toBe(true);
  });

  it('offers gentle swap ideas', () => {
    expect(swapIdeas(ingredientFlags({ name: 'garlic' }, []))[0]).toMatch(/garlic-infused oil/);
    expect(swapIdeas(ingredientFlags({ name: 'water' }, []))).toEqual([]);
  });

  it('summarises a recipe with the shared engine and the personal list', () => {
    const r = recipeFlags({ title: 'Pasta', ingredients: [{ name: 'spaghetti' }, { name: 'garlic' }, { name: 'parmesan cheese' }] }, ['garlic']);
    expect(r.fodmap).not.toBe('low');
    expect(r.allergenIds).toEqual(expect.arrayContaining(['dairy', 'gluten']));
    expect(r.avoidedIds).toContain('garlic');
    expect(recipeFlags({ title: 'Rice', ingredients: [{ name: 'white rice' }, { name: 'olive oil' }] }, []).fodmap).toBe('low');
  });

  it('cleans an avoid list to known trigger ids', () => {
    expect(cleanAvoid(['garlic', 'nope', 'garlic', 7])).toEqual(['garlic']);
    expect(cleanAvoid(null)).toEqual([]);
  });

  it('uses the mandated disclaimer from the shared package', () => {
    expect(NUTRITION_DISCLAIMER).toMatch(/not medical advice/);
  });
});

describe('library', () => {
  const rice = recipe({ id: 'a', title: 'Plain rice', course: 'Side', ingredients: [{ name: 'white rice' }], tags: ['Weeknight'] });
  const pasta = recipe({ id: 'b', title: 'Garlic pasta', course: 'Dinner', favorite: true, ingredients: [{ name: 'spaghetti' }, { name: 'garlic' }, { name: 'milk' }] });
  const all = [rice, pasta];

  it('searches title, ingredients and tags; favourites first', () => {
    expect(filterRecipes(all, { ...emptyFilter(), query: 'garlic' }, []).map((r) => r.id)).toEqual(['b']);
    expect(filterRecipes(all, { ...emptyFilter(), query: 'weeknight' }, []).map((r) => r.id)).toEqual(['a']);
    expect(filterRecipes(all, emptyFilter(), []).map((r) => r.id)).toEqual(['b', 'a']);
  });
  it('applies course, favourites and dietary pills together', () => {
    expect(filterRecipes(all, { ...emptyFilter(), course: 'Side' }, []).map((r) => r.id)).toEqual(['a']);
    expect(filterRecipes(all, { ...emptyFilter(), favorites: true }, []).map((r) => r.id)).toEqual(['b']);
    expect(filterRecipes(all, { ...emptyFilter(), lowFodmap: true }, []).map((r) => r.id)).toEqual(['a']);
    expect(filterRecipes(all, { ...emptyFilter(), avoidClear: true }, ['garlic']).map((r) => r.id)).toEqual(['a']);
    expect(filterRecipes(all, { ...emptyFilter(), excludeAllergens: ['dairy'] }, []).map((r) => r.id)).toEqual(['a']);
  });
  it('names the active filters for the result line', () => {
    expect(activeFilterNames({ ...emptyFilter(), course: 'Dinner', lowFodmap: true })).toEqual(['Dinner', 'Low FODMAP']);
  });
});

describe('records', () => {
  it('normalises a malformed row without throwing', () => {
    const r = normalizeRecipe({ id: 'x', title: 5, ingredients: [{ name: 'a', qty: -1 }, null, { name: '' }], steps: [{ text: 'go', timestamp_s: 9 }, { text: 'x', timestamp_s: -3 }], source_url: 'javascript:alert(1)', source_kind: 'weird' });
    expect(r.title).toBe('Untitled recipe');
    expect(r.ingredients).toEqual([{ name: 'a' }]);
    expect(r.steps).toEqual([{ text: 'go', timestamp_s: 9 }, { text: 'x' }]);
    expect(r.source_url).toBe('');
    expect(r.source_kind).toBe('manual');
  });
  it('blocks Save until there is a title and something to cook', () => {
    expect(saveBlocker(emptyInput())).not.toBeNull();
    expect(saveBlocker({ ...emptyInput(), title: 'Soup' })).not.toBeNull();
    expect(saveBlocker({ ...emptyInput(), title: 'Soup', steps: [{ text: 'Boil.' }] })).toBeNull();
  });
  it('omits empty optional numbers and non-https sources from the saved record', () => {
    const rec = toRecord({ ...emptyInput(), title: ' Soup ', source_url: 'http://x.example', steps: [{ text: 'Boil.' }] });
    expect(rec.title).toBe('Soup');
    expect(rec).not.toHaveProperty('yield_servings');
    expect(rec.source_url).toBe('');
  });
});
