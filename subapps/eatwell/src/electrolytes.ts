// Hydration & electrolytes (SA-2026-019 EW-6). Pure: presets, one-tap record building, and a calm context cue.
// One tap credits 100% of the volume to fluid (eatwell_water) AND logs the nutrition (eatwell_entries) so the
// owner never double-enters. Values are label values as of the preset's definition; the owner can edit them via Custom.
import { newId, type Entry, type Meal, type TrainingDay, type Water } from './model.ts';

export interface ElectrolyteDrink {
  name: string;
  oz: number;
  ml: number;
  kcal: number;
  sugar_g: number;
  added_sugar_g: number;
  sodium_mg: number;
  potassium_mg: number;
  polyol_flag: boolean;
  warning?: string;
}

export const POLYOL_WARNING = 'Erythritol / Polyol — FODMAP';

export const ELECTROLYTE_PRESETS: readonly ElectrolyteDrink[] = [
  { name: 'BodyArmor Flash I.V.', oz: 20, ml: 591, kcal: 70, sugar_g: 15, added_sugar_g: 15, sodium_mg: 530, potassium_mg: 640, polyol_flag: false },
  { name: 'BodyArmor', oz: 16, ml: 473, kcal: 120, sugar_g: 21, added_sugar_g: 21, sodium_mg: 25, potassium_mg: 700, polyol_flag: false },
  { name: 'BodyArmor Lyte', oz: 16, ml: 473, kcal: 20, sugar_g: 2, added_sugar_g: 0, sodium_mg: 40, potassium_mg: 700, polyol_flag: true, warning: POLYOL_WARNING },
  { name: 'Liquid I.V. / Nuun', oz: 16, ml: 473, kcal: 45, sugar_g: 11, added_sugar_g: 11, sodium_mg: 500, potassium_mg: 370, polyol_flag: false },
];

/** Water + diary records for one electrolyte tap. Fluid is credited in full; nutrition is logged once on the entry. */
export function electrolyteToRecords(drink: ElectrolyteDrink, date: string, nowIso: string, meal: Meal): { water: Water; entry: Entry } {
  const water: Water = {
    id: newId(),
    date,
    ml: drink.ml,
    logged_at: nowIso,
    drink_kind: drink.name,
    sodium_mg: drink.sodium_mg,
    potassium_mg: drink.potassium_mg,
    sugar_g: drink.sugar_g,
    kcal: drink.kcal,
    polyol_flag: drink.polyol_flag,
  };
  const entry: Entry = {
    id: newId(),
    date,
    meal,
    name: drink.name,
    servings: 1,
    serving_label: `${drink.oz} fl oz`,
    logged_at: nowIso,
    kcal: drink.kcal,
    sugar_g: drink.sugar_g,
    added_sugar_g: drink.added_sugar_g,
    sodium_mg: drink.sodium_mg,
    potassium_mg: drink.potassium_mg,
    polyol_flag: drink.polyol_flag,
    fluid_ml: drink.ml,
    drink_kind: drink.name,
  };
  return { water, entry };
}

/** A calm text cue on long-run or warm days; null otherwise (water stays the default). */
export function hydrationCue(trainingDay: Pick<TrainingDay, 'run_minutes'> | null | undefined, weatherHighF: number | null | undefined): string | null {
  if ((trainingDay?.run_minutes ?? 0) >= 60) return 'Long run today — a sodium-forward electrolyte may help';
  if (typeof weatherHighF === 'number' && weatherHighF >= 75) return 'Warm day — a sodium-forward electrolyte may help';
  return null;
}
