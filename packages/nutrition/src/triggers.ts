// Ported from the deprecated eatwell-app (aquilAAurum/EatWell eatwell-app/src/lib/triggers.ts) for
// SA-2026-008 R2 slice 3; behaviour and tests unchanged except for the food type.
//
// Ingredient trigger detection. Scans a food's name, its ingredient list (USDA branded
// foods, Open Food Facts and built recipes all provide one) and its USDA food group
// for things a person wants to avoid: dairy, onion, garlic, gluten, FODMAP groups,
// allergens and so on. Each trigger lists synonyms as they appear on labels, plus
// exceptions (coconut milk isn't dairy; garlic-infused oil is low-FODMAP).
//
// This is label-reading help, not a medical tool: "may contain" statements and
// unlabelled restaurant food can't be detected.

export type TriggerCategory = 'FODMAP' | 'Sensitivities' | 'Allergens' | 'Gut (flare)';

export interface TriggerDef {
  id: string;
  label: string;
  category: TriggerCategory;
  terms: string[];
  /** Phrases removed before matching, e.g. "coconut milk" for dairy. */
  except?: string[];
  /** USDA food groups that always count (optionally filtered by name). */
  usdaGroups?: { group: number; unless?: RegExp }[];
  hint?: string;
}

const PLANT_MILKS = ['coconut milk', 'coconut cream', 'almond milk', 'oat milk', 'soy milk', 'soymilk', 'rice milk', 'cashew milk', 'hemp milk', 'pea milk', 'non-dairy', 'nondairy', 'dairy-free', 'dairy free', 'plant-based'];
const NOT_DAIRY_BUTTERS = ['cocoa butter', 'peanut butter', 'almond butter', 'cashew butter', 'nut butter', 'apple butter', 'shea butter', 'sunflower butter', 'seed butter', 'butter beans', 'butter bean'];
const GF = ['gluten-free', 'gluten free', 'buckwheat', 'rice flour', 'almond flour', 'coconut flour', 'corn flour', 'cornflour', 'potato flour', 'tapioca flour', 'chickpea flour', 'cassava flour', 'oat flour', 'rice noodle', 'rice noodles', 'rice pasta', 'corn tortilla', 'corn tortillas', 'tamari', 'rice cracker', 'rice crackers'];
// Refined oils carry no carbohydrate (FODMAP) or meaningful protein (allergen).
const OILS = ['soybean oil', 'soy oil', 'peanut oil', 'canola oil', 'vegetable oil'];
const NOT_BEANS = ['green bean', 'green beans', 'string bean', 'string beans', 'coffee bean', 'coffee beans', 'vanilla bean', 'jelly bean', 'jelly beans', 'bean sprout', 'bean sprouts', 'cocoa bean', 'cocoa beans', 'butter bean'];

export const TRIGGERS: TriggerDef[] = [
  // --- FODMAP families (Monash classification) ---
  {
    id: 'fructans', label: 'Fructans', category: 'FODMAP', hint: 'Wheat, onion, garlic, inulin',
    terms: ['wheat', 'rye', 'barley', 'onion', 'shallot', 'scallion', 'leek', 'garlic', 'inulin', 'chicory root', 'chicory', 'fructooligosaccharide', 'fructooligosaccharides', 'oligofructose', 'artichoke', 'pistachio', 'cashew', 'couscous', 'bread', 'pasta', 'spaghetti', 'linguine', 'lasagna', 'macaroni', 'noodle', 'tortilla', 'pita', 'bagel', 'crouton', 'cracker', 'brussels sprout', 'beetroot'],
    except: [...GF, 'sourdough bread', 'sourdough', 'garlic-infused', 'garlic infused', 'onion-infused', 'green onion tops', 'spelt sourdough', 'wheatgrass'],
  },
  {
    id: 'gos', label: 'GOS (legumes)', category: 'FODMAP', hint: 'Beans, lentils, chickpeas, cashews',
    terms: ['bean', 'lentil', 'chickpea', 'garbanzo', 'hummus', 'falafel', 'split pea', 'soybean', 'soy flour', 'black-eyed pea', 'refried', 'cashew', 'pistachio', 'soy milk', 'soymilk'],
    except: [...NOT_BEANS, ...OILS],
  },
  {
    id: 'lactose', label: 'Lactose', category: 'FODMAP', hint: 'Milk, soft cheese, yogurt, whey',
    terms: ['milk', 'cream', 'ice cream', 'yogurt', 'yoghurt', 'ricotta', 'cottage cheese', 'cream cheese', 'mascarpone', 'custard', 'buttermilk', 'whey', 'lactose', 'milk solids', 'nonfat dry milk', 'half and half', 'evaporated milk', 'condensed milk', 'milk powder', 'queso fresco', 'paneer'],
    except: [...PLANT_MILKS, 'lactose-free', 'lactose free', 'cream of tartar', 'cocoa butter', 'whey protein isolate', 'milk chocolate flavor'],
  },
  {
    id: 'fructose', label: 'Excess fructose', category: 'FODMAP', hint: 'Honey, agave, apple, mango, HFCS',
    terms: ['honey', 'agave', 'high fructose corn syrup', 'hfcs', 'fructose', 'apple', 'applesauce', 'apple juice', 'pear', 'mango', 'watermelon', 'cherry', 'cherries', 'fig', 'figs', 'asparagus', 'sugar snap', 'fruit juice concentrate', 'boysenberry'],
    except: ['honeydew', 'prickly pear', 'honey mustard flavor'],
  },
  {
    id: 'polyols', label: 'Polyols', category: 'FODMAP', hint: 'Sorbitol, mushrooms, stone fruit',
    terms: ['sorbitol', 'mannitol', 'xylitol', 'maltitol', 'isomalt', 'lactitol', 'mushroom', 'cauliflower', 'avocado', 'apricot', 'peach', 'plum', 'prune', 'nectarine', 'blackberry', 'blackberries', 'snow pea', 'snow peas', 'lychee'],
  },

  // --- Common sensitivities ---
  {
    id: 'dairy', label: 'Dairy', category: 'Sensitivities', hint: 'Any milk protein, incl. whey & casein',
    terms: ['milk', 'cheese', 'cheddar', 'mozzarella', 'parmesan', 'ricotta', 'feta', 'brie', 'gouda', 'provolone', 'mascarpone', 'paneer', 'queso', 'butter', 'buttermilk', 'cream', 'yogurt', 'yoghurt', 'kefir', 'whey', 'casein', 'caseinate', 'caseinates', 'lactose', 'ghee', 'curd', 'curds', 'custard', 'ice cream', 'gelato', 'half and half', 'milkfat', 'milk fat', 'milk solids', 'nonfat dry milk', 'tzatziki', 'alfredo'],
    except: [...PLANT_MILKS, ...NOT_DAIRY_BUTTERS, 'cream of tartar', 'cream soda', 'milk thistle', 'coconut yogurt', 'soy yogurt', 'almond yogurt', 'oat yogurt', 'vegan cheese', 'dairy-free cheese'],
    usdaGroups: [{ group: 1, unless: /^egg|^eggs|egg substitute|egg,|^yolk/i }],
  },
  {
    id: 'onion', label: 'Onion', category: 'Sensitivities',
    terms: ['onion', 'onion powder', 'shallot', 'scallion', 'green onion', 'spring onion', 'leek', 'dehydrated onion', 'minced onion', 'onion salt', 'onion extract'],
    except: ['onion-free', 'onion free', 'green onion tops', 'onion-infused', 'onion infused'],
  },
  {
    id: 'garlic', label: 'Garlic', category: 'Sensitivities',
    terms: ['garlic', 'garlic powder', 'granulated garlic', 'garlic salt', 'garlic extract', 'aioli'],
    except: ['garlic-infused', 'garlic infused', 'garlic-free', 'garlic free'],
  },
  {
    id: 'gluten', label: 'Gluten', category: 'Sensitivities', hint: 'Wheat, barley, rye, malt',
    terms: ['wheat', 'flour', 'barley', 'rye', 'malt', 'malted', 'semolina', 'durum', 'spelt', 'farro', 'kamut', 'couscous', 'bulgur', 'seitan', 'triticale', 'bread', 'breadcrumbs', 'bread crumbs', 'crouton', 'pasta', 'spaghetti', 'linguine', 'lasagna', 'macaroni', 'noodle', 'tortilla', 'pita', 'bagel', 'cracker', 'cookie', 'cake', 'pastry', 'pretzel', 'soy sauce', 'beer', 'brewer\'s yeast', 'panko', 'graham'],
    except: GF,
  },
  {
    id: 'sugar_alcohols', label: 'Sugar alcohols', category: 'Sensitivities',
    terms: ['sorbitol', 'mannitol', 'xylitol', 'maltitol', 'isomalt', 'lactitol', 'erythritol', 'sugar alcohol', 'sugar alcohols'],
  },
  {
    id: 'spicy', label: 'Spicy', category: 'Sensitivities',
    terms: ['chili', 'chile', 'chilli', 'cayenne', 'jalapeno', 'jalapeño', 'habanero', 'sriracha', 'hot sauce', 'chipotle', 'red pepper flakes', 'crushed red pepper', 'curry', 'wasabi', 'harissa', 'gochujang', 'buffalo sauce', 'hot pepper', 'serrano', 'tabasco'],
  },
  {
    id: 'caffeine', label: 'Caffeine', category: 'Sensitivities',
    terms: ['coffee', 'espresso', 'caffeine', 'energy drink', 'cola', 'black tea', 'green tea', 'matcha', 'guarana', 'yerba mate', 'tea'],
    except: ['decaf', 'decaffeinated', 'herbal tea', 'peppermint tea', 'chamomile tea', 'rooibos', 'ginger tea'],
  },
  {
    id: 'alcohol', label: 'Alcohol', category: 'Sensitivities',
    terms: ['beer', 'wine', 'vodka', 'whiskey', 'whisky', 'bourbon', 'rum', 'gin', 'tequila', 'liquor', 'liqueur', 'lager', 'ale', 'hard cider', 'sake', 'alcohol'],
    except: ['wine vinegar', 'sugar alcohol', 'sugar alcohols', 'alcohol-free', 'non-alcoholic', 'ginger ale', 'cooking wine'],
  },

  // --- Flare (insoluble fiber, seeds, skins) ---
  {
    id: 'roughage', label: 'Seeds, skins & roughage', category: 'Gut (flare)', hint: 'Often avoided during IBD flares or with strictures',
    terms: ['seed', 'seeds', 'chia', 'flax', 'flaxseed', 'nut', 'nuts', 'almond', 'walnut', 'pecan', 'peanut', 'hazelnut', 'popcorn', 'corn', 'bran', 'whole grain', 'whole wheat', 'skin', 'skins', 'peel', 'raw', 'salad', 'kale', 'lettuce', 'romaine', 'slaw', 'raisin', 'raisins', 'dried fruit', 'berries', 'blueberry', 'blueberries', 'strawberry', 'strawberries', 'raspberry', 'raspberries', 'blackberry', 'blackberries', 'quinoa'],
    except: ['cornstarch', 'corn starch', 'corn syrup', 'corn flour', 'cornflour', 'seedless', 'skinless', 'without skin', 'peeled', 'nut-free', 'nut free', 'coconut', 'nutmeg', 'peanut oil', 'seed oil', 'canola', 'sunflower oil', 'raw sugar', 'smooth'],
    usdaGroups: [{ group: 12, unless: /oil|butter, smooth/i }],
  },

  // --- Allergens (US top 9) ---
  { id: 'egg', label: 'Egg', category: 'Allergens', terms: ['egg', 'eggs', 'egg white', 'egg yolk', 'albumin', 'mayonnaise', 'mayo', 'meringue', 'eggnog'], except: ['eggplant', 'egg-free', 'egg free', 'vegan mayo'], usdaGroups: [{ group: 1, unless: /^(?!egg)/i }] },
  { id: 'peanut', label: 'Peanut', category: 'Allergens', terms: ['peanut', 'peanuts', 'groundnut', 'arachis'] },
  { id: 'tree_nuts', label: 'Tree nuts', category: 'Allergens', terms: ['almond', 'walnut', 'pecan', 'cashew', 'pistachio', 'hazelnut', 'filbert', 'macadamia', 'brazil nut', 'pine nut', 'praline', 'marzipan', 'nutella', 'gianduja'], except: ['almond extract flavor'] },
  // Highly refined soybean oil is exempt from US allergen labeling (FALCPA) and has no protein.
  { id: 'soy', label: 'Soy', category: 'Allergens', terms: ['soy', 'soya', 'soybean', 'tofu', 'edamame', 'tempeh', 'miso', 'soy sauce', 'soy lecithin', 'tamari', 'soy protein'], except: OILS },
  { id: 'fish', label: 'Fish', category: 'Allergens', terms: ['fish', 'salmon', 'tuna', 'cod', 'tilapia', 'anchovy', 'anchovies', 'sardine', 'sardines', 'halibut', 'trout', 'haddock', 'mackerel', 'pollock', 'fish sauce', 'worcestershire'], usdaGroups: [{ group: 15, unless: /shrimp|crab|lobster|clam|mussel|oyster|scallop|crayfish|squid|octopus/i }] },
  { id: 'shellfish', label: 'Shellfish', category: 'Allergens', terms: ['shrimp', 'prawn', 'crab', 'lobster', 'clam', 'clams', 'mussel', 'mussels', 'oyster', 'oysters', 'scallop', 'scallops', 'crayfish', 'crawfish'] },
  { id: 'sesame', label: 'Sesame', category: 'Allergens', terms: ['sesame', 'tahini', 'benne'] },
];

/**
 * Ingredients a dish almost always has even when its name doesn't say so (reference foods have no
 * ingredient list: "Pizza, pepperoni" still has cheese and a wheat crust). Added to what is scanned,
 * so the avoid list and gut flags err toward warning. Ignored when a real ingredient list exists. Added for EatWell R2 slice 3.
 */
const IMPLIED: [RegExp, string[]][] = [
  [/\bpizza/, ['cheese', 'wheat flour', 'tomato sauce']],
  [/\blasagn/, ['pasta', 'cheese', 'tomato sauce']],
  [/\bmac(aroni)? (and|&|n) cheese|\bmacaroni and cheese/, ['pasta', 'cheese', 'milk']],
  [/\bquesadilla/, ['flour tortilla', 'cheese']],
  [/\bburrito/, ['flour tortilla', 'beans', 'cheese', 'onion']],
  [/\b(nachos|enchilada)/, ['tortilla', 'cheese']],
  [/\b(cheese)?burger|\bhamburger/, ['wheat bun', 'onion']],
  [/\bsandwich|\bsub\b|\bhoagie|\bpanini/, ['bread']],
  [/\b(pancake|waffle|crepe|french toast)/, ['wheat flour', 'milk', 'egg']],
  [/\b(muffin|cake|cupcake|brownie|cookie|biscuit|scone|donut|doughnut|croissant|danish|pastry|pie\b|cheesecake)/, ['wheat flour', 'butter', 'egg', 'milk']],
  [/\b(pudding|custard|milkshake|shake\b|latte|cappuccino|mocha)/, ['milk']],
  [/\bchowder|\bcream of|\bbisque/, ['cream', 'onion']],
  [/\b(casserole|pot pie|stroganoff|carbonara)/, ['cream', 'wheat flour', 'onion']],
  [/\b(pepperoni|salami|chorizo)/, ['paprika', 'garlic']],
  [/\b(curry|vindaloo|tikka|masala)/, ['curry', 'onion', 'garlic']],
  [/\b(chili con carne|chili, with beans|chili with beans)/, ['beans', 'chili', 'onion']],
  [/\bhummus/, ['chickpea', 'garlic', 'tahini']],
  [/\b(salsa|guacamole|pico de gallo)/, ['onion']],
  [/\b(meatloaf|meatball)/, ['bread crumbs', 'egg', 'onion']],
  [/\b(fried chicken|chicken nugget|chicken tender|breaded|battered|tempura)/, ['wheat flour', 'egg']],
  [/\bstuffing\b|\bdressing, bread/, ['bread', 'onion', 'butter']],
];

/** Likely ingredients implied by a dish name (see IMPLIED). */
export function impliedIngredients(name: string): string[] {
  const n = name.toLowerCase();
  const out: string[] = [];
  for (const [re, ings] of IMPLIED) if (re.test(n)) out.push(...ings);
  return [...new Set(out)];
}

export const FODMAP_IDS = TRIGGERS.filter((t) => t.category === 'FODMAP').map((t) => t.id);
export const TRIGGER_BY_ID = new Map(TRIGGERS.map((t) => [t.id, t]));

export interface TriggerHit { id: string; label: string; matches: string[] }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Compile once: each term matches as a whole word, optionally pluralised.
const compiled = TRIGGERS.map((t) => ({
  def: t,
  // "gluten-free bread", "non-dairy creamer": a -free / non- qualifier also covers the next word.
  except: [...(t.except ?? [])].sort((a, b) => b.length - a.length).map((e) => {
    const tail = /(-| )free$/.test(e) || /^non-/.test(e) ? '(?:\\s+[a-z]+)?' : '';
    return new RegExp(`(?<![a-z])${esc(e.toLowerCase())}${tail}(?![a-z])`, 'g');
  }),
  terms: [...t.terms]
    .sort((a, b) => b.length - a.length)
    .map((term) => ({ term, re: new RegExp(`(?<![a-z])${esc(term.toLowerCase())}(?:s|es)?(?![a-z])`) })),
}));

const normalize = (s: string) =>
  ` ${s.toLowerCase().normalize('NFKC').replace(/[_*()[\]{}:;/|]+/g, ' ').replace(/\s+/g, ' ')} `;

/** A food as far as trigger detection cares: its name, ingredient lines, and USDA food group if known. */
export interface Scannable {
  name: string;
  ingredients?: string[];
  usdaGroup?: number;
}

/** All triggers present in a food. */
export const detectTriggers = (food: Scannable): TriggerHit[] => {
  // A real ingredient list wins; dish knowledge only fills in when there is none.
  const listed = food.ingredients?.length ? food.ingredients : impliedIngredients(food.name);
  const text = normalize([food.name, ...listed].join(' , '));
  const hits: TriggerHit[] = [];
  for (const c of compiled) {
    let t = text;
    for (const re of c.except) t = t.replace(re, ' ');
    const matches: string[] = [];
    for (const { term, re } of c.terms) {
      if (re.test(t)) {
        matches.push(term);
        // Blank the matched span so "onion" doesn't also report inside "onion powder".
        t = t.replace(new RegExp(re.source, 'g'), ' ');
      }
    }
    if (food.usdaGroup !== undefined) {
      for (const g of c.def.usdaGroups ?? []) {
        if (g.group === food.usdaGroup && !(g.unless?.test(food.name))) matches.push('USDA food group');
      }
    }
    if (matches.length) hits.push({ id: c.def.id, label: c.def.label, matches: [...new Set(matches)] });
  }
  return hits;
};

/** Hits limited to the person's avoid list. */
export const avoidHits = (food: Scannable, avoid: string[]): TriggerHit[] =>
  avoid.length === 0 ? [] : detectTriggers(food).filter((h) => avoid.includes(h.id));
