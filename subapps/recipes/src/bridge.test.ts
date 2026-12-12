import { describe, expect, it } from 'vitest';
import { FROM_EATWELL_TAG, importPlan, importSummary, legacyRecipeId, legacyRecipes } from './bridge.ts';
import { normalizeRecipe, toRecord } from './model.ts';

/** An eatwell_recipes row as EatWell stores it (server migration 1764633600_eatwell_plan.js). */
const chili = {
  id: 'ewchili00000001',
  name: 'Turkey chili',
  yield_servings: 6,
  ingredients: [
    { qty: 1, unit: 'lb', name: 'ground turkey' },
    { qty: 2, unit: 'can', name: 'kidney beans' },
    { name: 'salt' },
  ],
  notes: 'Freezes well.',
  favorite: true,
  kcal: 410,
  protein_g: 32,
  carbs_g: 38,
  fat_g: 12,
  fiber_g: 11,
  sugar_g: 6,
  sodium_mg: 720,
  version: 3,
  deleted: false,
};

describe('EatWell → Recipe Book field mapping (RB-9)', () => {
  it('maps every eatwell_recipes field to its Recipe Book counterpart', () => {
    const [r] = legacyRecipes({ items: [chili] });
    expect(r!.id).toBe(legacyRecipeId('ewchili00000001'));
    expect(r!.legacyId).toBe('ewchili00000001');
    expect(r!.record).toEqual({
      title: 'Turkey chili',
      course: '',
      tags: [FROM_EATWELL_TAG],
      ingredients: [{ qty: 1, unit: 'lb', name: 'ground turkey' }, { qty: 2, unit: 'can', name: 'kidney beans' }, { name: 'salt' }],
      steps: [],
      source_kind: 'manual',
      source_url: '',
      source_author: '',
      notes: 'Freezes well.',
      dietary_notes: '',
      favorite: true,
      yield_servings: 6,
      // Per serving, in the projection's keys: EatWell's carbs_g becomes carb_g; fiber, sugar and sodium are kept.
      nutrition: { kcal: 410, protein_g: 32, carb_g: 38, fat_g: 12, fiber_g: 11, sugar_g: 6, sodium_mg: 720 },
    });
  });

  it('round-trips through Recipe Book: nutrition survives normalize → edit → save', () => {
    const [r] = legacyRecipes({ items: [chili] });
    const saved = normalizeRecipe({ ...r!.record, id: r!.id });
    expect(saved.nutrition).toEqual({ kcal: 410, protein_g: 32, carb_g: 38, fat_g: 12, fiber_g: 11, sugar_g: 6, sodium_mg: 720 });
    const { id: _id, ...input } = saved;
    expect(toRecord(input).nutrition).toEqual(saved.nutrition);
    expect(toRecord(input).ingredients).toEqual(r!.record.ingredients);
  });

  it('keeps what has no counterpart: extra fields in the notes, long names and extra ingredient keys in the line note', () => {
    const longName = `${'very '.repeat(30)}long ingredient`;
    const longTitle = 'T'.repeat(150);
    const [r] = legacyRecipes({ items: [{ id: 'x1', name: longTitle, notes: 'Mine.', cuisine: 'Tex-Mex', rating: 5, photo: { big: true }, ingredients: [{ qty: 1, name: longName, brand: 'Acme', size: 12 }] }] });
    const rec = r!.record;
    expect((rec.title as string).length).toBe(120);
    expect(rec.notes).toBe(`Mine.\n\nKept from EatWell:\nname: ${longTitle}\ncuisine: Tex-Mex\nrating: 5`);
    const ing = (rec.ingredients as { name: string; note?: string }[])[0]!;
    expect(ing.name).toBe(longName.slice(0, 120));
    expect(ing.note).toContain(longName.slice(0, 50));
    expect(ing.note).toContain('brand: Acme; size: 12');
  });

  it('skips deleted, nameless, id-less and malformed rows; reads at most 100 ingredient lines', () => {
    const many = Array.from({ length: 130 }, (_, i) => ({ name: `item ${i}` }));
    const out = legacyRecipes({ items: [{ id: 'gone', name: 'Old', deleted: true }, { id: '', name: 'No id' }, { id: 'n' }, 7, null, { id: 'big', name: 'Big', ingredients: many }] });
    expect(out.map((r) => r.legacyId)).toEqual(['big']);
    expect(out[0]!.record.ingredients).toHaveLength(100);
    expect(legacyRecipes(undefined)).toEqual([]);
    expect(legacyRecipes({ items: {} })).toEqual([]);
  });

  it('drops out-of-range nutrients and quantities rather than saving bad numbers', () => {
    const [r] = legacyRecipes({ items: [{ id: 'q', name: 'Q', kcal: -1, protein_g: 'x', fat_g: 5, yield_servings: 0, ingredients: [{ qty: -2, name: 'egg' }, { qty: Infinity, name: 'milk' }] }] });
    expect(r!.record.nutrition).toEqual({ fat_g: 5 });
    expect(r!.record.yield_servings).toBeUndefined();
    expect(r!.record.ingredients).toEqual([{ name: 'egg' }, { name: 'milk' }]);
  });
});

describe('EatWell import is idempotent (RB-9)', () => {
  const payload = { items: [chili, { id: 'ewsoup000000001', name: 'Soup' }] };

  it('running the same import twice creates nothing the second time', () => {
    const known = new Set<string>();
    const first = importPlan(payload, known);
    expect(first.create).toHaveLength(2);
    expect(first.already).toBe(0);
    for (const r of first.create) known.add(r.id);
    const second = importPlan(payload, known);
    expect(second.create).toEqual([]);
    expect(second.already).toBe(2);
  });

  it('a recipe repeated inside one payload, or in a later overlapping event, is created once', () => {
    const known = new Set<string>();
    const a = importPlan({ items: [chili, chili] }, known);
    expect(a.create).toHaveLength(1);
    a.create.forEach((r) => known.add(r.id));
    const b = importPlan({ items: [{ id: 'ewsoup000000001', name: 'Soup' }, chili] }, known);
    expect(b.create.map((r) => r.legacyId)).toEqual(['ewsoup000000001']);
    expect(b.already).toBe(1);
  });

  it('a migrated recipe the owner deleted (its id is still known) is not brought back', () => {
    expect(importPlan({ items: [chili] }, new Set([legacyRecipeId(chili.id)])).create).toEqual([]);
  });

  it('the same legacy id always maps to the same 15-character record id', () => {
    expect(legacyRecipeId('abc')).toBe(legacyRecipeId('abc'));
    expect(legacyRecipeId('abc')).toMatch(/^[a-z0-9]{15}$/);
    expect(legacyRecipeId('abc')).not.toBe(legacyRecipeId('abd'));
  });

  it('says what happened', () => {
    expect(importSummary(2, 0)).toBe('Added 2 recipes from EatWell.');
    expect(importSummary(1, 3)).toBe('Added 1 recipe from EatWell. 3 already here; nothing was duplicated.');
    expect(importSummary(0, 3)).toBe('Already moved. Nothing was duplicated.');
    expect(importSummary(0, 0)).toBe('Nothing new from EatWell.');
  });
});
