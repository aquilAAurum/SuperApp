import { describe, expect, it } from 'vitest';
import { avoidHits, detectTriggers } from './triggers.ts';

const ids = (name: string, ingredients?: string[], usdaGroup?: number) => detectTriggers({ name, ingredients, usdaGroup }).map((h) => h.id).sort();
const has = (id: string, name: string, ingredients?: string[], g?: number) => ids(name, ingredients, g).includes(id);

describe('trigger detection', () => {
  it('finds dairy under label names but not in plant milks or nut butters', () => {
    expect(has('dairy', 'Protein bar', ['peanuts', 'whey protein concentrate', 'sugar'])).toBe(true);
    expect(has('dairy', 'Bread', ['flour', 'sodium caseinate'])).toBe(true);
    expect(has('dairy', 'Curry', ['chicken', 'coconut milk', 'spices'])).toBe(false);
    expect(has('dairy', 'Toast', ['sourdough', 'peanut butter'])).toBe(false);
    expect(has('dairy', 'Dark chocolate', ['cocoa mass', 'cocoa butter', 'sugar'])).toBe(false);
    expect(has('dairy', 'Roasted butternut squash')).toBe(false);
    expect(has('dairy', 'Cheese, cheddar', [], 1)).toBe(true);
    expect(has('dairy', 'Egg, whole, raw, fresh', [], 1)).toBe(false);
    expect(has('egg', 'Egg, whole, raw, fresh', [], 1)).toBe(true);
  });

  it('separates lactose from dairy protein', () => {
    expect(ids('Lactose-free milk', ['lactose-free milk'])).toContain('dairy');
    expect(ids('Lactose-free milk', ['lactose-free milk'])).not.toContain('lactose');
    expect(has('lactose', 'Aged cheddar')).toBe(false);
    expect(has('lactose', 'Vanilla ice cream')).toBe(true);
  });

  it('catches onion and garlic in powders but allows infused oil', () => {
    const chips = detectTriggers({ name: 'BBQ chips', ingredients: ['potatoes', 'onion powder', 'garlic powder', 'paprika'] });
    expect(chips.find((h) => h.id === 'onion')!.matches).toEqual(['onion powder']);
    expect(chips.map((h) => h.id)).toEqual(expect.arrayContaining(['garlic', 'fructans']));
    expect(ids('Olive oil', ['olive oil', 'garlic-infused oil'])).not.toContain('garlic');
    expect(has('onion', 'Chives')).toBe(false);
  });

  it('handles gluten and its exceptions', () => {
    expect(has('gluten', 'Stir fry sauce', ['water', 'soy sauce'])).toBe(true);
    expect(has('gluten', 'Buckwheat pancakes', ['buckwheat', 'rice flour'])).toBe(false);
    expect(has('gluten', 'Gluten-free bread')).toBe(false);
    expect(has('gluten', 'Malted milk')).toBe(true);
    expect(has('gluten', 'Maltodextrin drink', ['maltodextrin'])).toBe(false);
  });

  it('flags FODMAP groups without false positives on similar words', () => {
    expect(has('gos', 'Black bean burger')).toBe(true);
    expect(has('gos', 'Green beans, steamed')).toBe(false);
    expect(has('fructose', 'Pineapple chunks')).toBe(false);
    expect(has('fructose', 'Granola', ['oats', 'honey'])).toBe(true);
    expect(has('fructose', 'Honeydew melon')).toBe(false);
    expect(has('polyols', 'Sugar-free gum', ['sorbitol', 'xylitol'])).toBe(true);
    expect(has('fructans', 'Sourdough toast', ['sourdough bread'])).toBe(false);
  });

  it('does not confuse gin/ginger, ale/kale, nut/coconut/nutmeg', () => {
    expect(has('alcohol', 'Ginger chicken')).toBe(false);
    expect(has('alcohol', 'Kale salad')).toBe(false);
    expect(has('alcohol', 'Gin and tonic')).toBe(true);
    expect(has('roughage', 'Coconut rice', ['coconut', 'rice', 'nutmeg'])).toBe(false);
    expect(has('roughage', 'Trail mix', ['peanuts', 'raisins'])).toBe(true);
  });

  it('ignores refined oils for legume and soy checks', () => {
    expect(ids('Ranch', ['soybean oil', 'water', 'salt'])).toEqual([]);
    expect(has('soy', 'Tofu stir fry')).toBe(true);
  });

  it('limits hits to the avoid list', () => {
    const food = { name: 'Creamy garlic pasta', ingredients: ['pasta', 'cream', 'garlic', 'parmesan'] };
    expect(avoidHits(food, ['dairy', 'onion']).map((h) => h.id)).toEqual(['dairy']);
    expect(avoidHits(food, [])).toEqual([]);
  });

  it('implies the usual ingredients of dishes whose names do not list them (EatWell)', () => {
    expect(has('dairy', 'PIZZA HUT 14" Pepperoni Pizza, Pan Crust')).toBe(true);
    expect(has('gluten', 'Pizza, sausage')).toBe(true);
    expect(has('dairy', 'Lasagna, with meat, frozen')).toBe(true);
    expect(has('egg', 'Pancakes, plain')).toBe(true);
    expect(has('onion', 'Burrito, beef and bean')).toBe(true);
    expect(has('dairy', 'Chicken breast, roasted')).toBe(false);
    expect(has('gluten', 'Rice, white, cooked')).toBe(false);
  });
});
