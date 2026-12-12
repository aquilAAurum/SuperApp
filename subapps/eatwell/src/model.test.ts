import { describe, expect, it } from 'vitest';
import { BUILTIN_FOODS } from './foods.ts';
import {
  addRouteMode,
  waterStep,
  ML_PER_FLOZ,
  parseAddRoute,
  prefillSource,
  addDays,
  bmr,
  budgetFor,
  catalog,
  dayBounds,
  dayTotals,
  emptyRaw,
  fmtWater,
  fmtWeight,
  goalEta,
  heightParts,
  kcalByDay,
  loggingStreak,
  mealForHour,
  newId,
  parseServings,
  recentFoods,
  scale,
  searchFoods,
  stem,
  isByWeight,
  settingsOf,
  validateFood,
  weightOn,
  weightSeries,
  weightToKg,
  caffeineSleepInsight,
  computeNutrientTargets,
  estimateCaffeineMg,
  summarizeSpotlightNutrients,
  type Entry,
  type Raw,
  type TrainingDay,
} from './model.ts';

const raw = (patch: Partial<Raw> = {}): Raw => ({ ...emptyRaw(), ...patch });

describe('dates', () => {
  it('adds calendar days across month ends and DST', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    const b = dayBounds('2026-03-08');
    expect(b.end.getDate()).toBe(9);
    expect(b.end.getHours()).toBe(0);
  });
  it('picks a meal from the hour', () => {
    expect([7, 12, 16, 19, 23].map(mealForHour)).toEqual(['breakfast', 'lunch', 'snack', 'dinner', 'snack']);
  });
});

describe('budget', () => {
  const base = { id: 's', sex: 'male' as const, birth_year: 1990, height_cm: 178, activity: 'moderate' as const, rate_kg_week: -0.5, exercise_adds: false };

  it('uses Mifflin-St Jeor with activity and the weekly goal', () => {
    expect(bmr(85, 178, 36, 'male')).toBe(1787.5);
    const b = budgetFor(settingsOf(raw({ settings: [base] })), 85, 2026, null);
    // 1787.5 * 1.55 - 550 = 2220.6
    expect(b).toMatchObject({ basis: 'computed', base: 2221, exercise: 0, total: 2221, adjustment: -550, floored: false });
    expect(b.macros).toEqual({ protein_g: 167, carbs_g: 222, fat_g: 74 });
  });

  it('adds Health Connect active calories on a sedentary base, never both', () => {
    const b = budgetFor(settingsOf(raw({ settings: [{ ...base, exercise_adds: true }] })), 85, 2026, 412.6);
    expect(b.base).toBe(1595); // 1787.5 * 1.2 - 550
    expect(b.exercise).toBe(413);
    expect(b.total).toBe(b.base + 413);
    // Not connected: falls back to the activity factor.
    expect(budgetFor(settingsOf(raw({ settings: [{ ...base, exercise_adds: true }] })), 85, 2026, null).base).toBe(2221);
  });

  it('never goes below the safety floor and says so', () => {
    const b = budgetFor(settingsOf(raw({ settings: [{ ...base, sex: 'female', height_cm: 150, birth_year: 1950, activity: 'sedentary', rate_kg_week: -1 }] })), 50, 2026, null);
    expect(b).toMatchObject({ base: 1200, floored: true });
  });

  it('honours an override and defaults without a profile', () => {
    expect(budgetFor(settingsOf(raw({ settings: [{ ...base, budget_override: 1800 }] })), 85, 2026, null)).toMatchObject({ base: 1800, basis: 'override' });
    expect(budgetFor(settingsOf(raw()), null, 2026, null)).toMatchObject({ base: 2000, basis: 'default' });
  });
});

describe('diary', () => {
  const r = raw({
    entries: [
      { id: 'a', date: '2026-11-28', meal: 'breakfast', name: 'Oats', kcal: 166, protein_g: 5.9, logged_at: '2026-11-28T08:00' },
      { id: 'b', date: '2026-11-28', meal: 'dinner', name: 'Salmon', kcal: 233, protein_g: 25, logged_at: '2026-11-28T19:00' },
      { id: 'c', date: '2026-11-28', meal: 'dinner', name: 'Gone', kcal: 999, deleted: true },
      { id: 'd', date: '2026-11-27', meal: 'lunch', name: 'Pizza', kcal: 285 },
      { id: 'e', date: '2026-11-25', meal: 'lunch', name: 'Pizza', kcal: 285 },
    ],
    water: [
      { id: 'w', date: '2026-11-28', ml: 250 },
      { id: 'x', date: '2026-11-28', ml: 500 },
    ],
  });

  it('totals a day by meal, ignoring deleted entries', () => {
    const t = dayTotals(r, '2026-11-28');
    expect(t.kcal).toBe(399);
    expect(t.protein_g).toBeCloseTo(30.9);
    expect(t.byMeal.dinner.entries.map((e) => e.id)).toEqual(['b']);
    expect(t.byMeal.lunch.kcal).toBe(0);
    expect(t.water_ml).toBe(750);
  });

  it('scales per-serving nutrients', () => {
    expect(scale({ kcal: 105, protein_g: 1.3, sodium_mg: 1.4 }, 1.5)).toEqual({ kcal: 158, protein_g: 2, sodium_mg: 2 });
    expect(parseServings('1,5')).toBe(1.5);
    expect(parseServings('0')).toBeNull();
    expect(parseServings('abc')).toBeNull();
  });

  it('counts calories per day and the logging streak', () => {
    expect([...kcalByDay(r, '2026-11-26', '2026-11-28').values()]).toEqual([0, 285, 399]);
    expect(loggingStreak(r, '2026-11-28')).toBe(2);
    expect(loggingStreak(r, '2026-11-29')).toBe(2); // today not logged yet still counts yesterday's streak
  });

  it('replays recent foods once each, newest first', () => {
    const rec = recentFoods(r);
    expect(rec.map((f) => f.name)).toEqual(['Salmon', 'Oats', 'Pizza']);
  });
});

describe('foods', () => {
  it('builtin keys are unique and values sane', () => {
    const keys = BUILTIN_FOODS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const f of BUILTIN_FOODS) {
      expect(f.n.kcal).toBeGreaterThanOrEqual(0);
      // Atwater check: calories roughly match macros (alcohol and rounding aside).
      const est = 4 * (f.n.protein_g ?? 0) + 4 * (f.n.carbs_g ?? 0) + 9 * (f.n.fat_g ?? 0);
      if (!['beer', 'wine'].includes(f.key) && f.n.kcal > 40) expect(Math.abs(est - f.n.kcal) / f.n.kcal).toBeLessThan(0.25);
    }
  });

  it('searches by word prefixes, own foods and favorites first', () => {
    const r = raw({ foods: [{ id: 'own1', name: 'Grandma oatmeal', kcal: 200 }, { id: 'fav', name: '', builtin_ref: 'b:banana', favorite: true }] });
    const items = catalog(r);
    expect(searchFoods(items, 'oat').map((f) => f.name).slice(0, 2)).toEqual(['Grandma oatmeal', 'Oatmeal, cooked with water']);
    expect(searchFoods(items, 'chick bre')[0]!.name).toBe('Chicken breast, roasted, skinless');
    expect(searchFoods(items, 'ban')[0]).toMatchObject({ name: 'Banana', favorite: true });
    expect(searchFoods(items, '')).toEqual([]);
  });

  it('finds plurals, brands and reference-database foods', () => {
    expect(['eggs', 'potatoes', 'berries', 'oats', 'glass', 'fries'].map(stem)).toEqual(['egg', 'potato', 'berry', 'oat', 'glass', 'fry']);
    const items = catalog(raw());
    expect(items.length).toBeGreaterThan(6000);
    for (const q of ['eggs', 'bananas', 'potatoes', 'tomatoes', 'apples', 'chobani', 'cheerios', 'big mac', 'greek yogurt', 'brown rice']) {
      expect(searchFoods(items, q).length, q).toBeGreaterThan(0);
    }
    // Curated foods with real servings rank above per-100 g reference rows.
    expect(searchFoods(items, 'eggs')[0]).toMatchObject({ source: 'builtin' });
    const chobani = searchFoods(items, 'chobani')[0]!;
    expect(chobani).toMatchObject({ source: 'db', serving_label: '100 g' });
    expect(isByWeight(chobani)).toBe(true);
    expect(chobani.ref).toMatch(/^u:[a-z0-9]+$/);
  });

  it('search over the whole catalog stays fast', () => {
    const items = catalog(raw());
    searchFoods(items, 'warm');
    const t = performance.now();
    for (const q of ['c', 'ch', 'chi', 'chic', 'chick', 'chicken', 'chicken b', 'chicken br']) searchFoods(catalog(raw()), q);
    expect(performance.now() - t).toBeLessThan(400);
  });

  it('validates an own food', () => {
    const ok = validateFood({ name: ' Protein pancakes ', brand: '', serving_label: '', kcal: '310', protein_g: '24', carbs_g: '', fat_g: '8', fiber_g: '', sugar_g: '', sodium_mg: '' });
    expect(ok).toEqual({ ok: true, food: { name: 'Protein pancakes', serving_label: '1 serving', kcal: 310, protein_g: 24, fat_g: 8 } });
    const bad = validateFood({ name: '', brand: '', serving_label: '', kcal: '-3', protein_g: 'x', carbs_g: '', fat_g: '', fiber_g: '', sugar_g: '', sodium_mg: '' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(['kcal', 'name', 'protein_g']);
  });
});

describe('weight and units', () => {
  const r = raw({
    weights: [
      { id: '1', date: '2026-11-01', kg: 90 },
      { id: '2', date: '2026-11-15', kg: 88.5 },
      { id: '3', date: '2026-11-15', kg: 88.2, version: 2 },
      { id: '4', date: '2026-11-27', kg: 87.4 },
    ],
  });
  it('finds the latest weight and a one-per-day series', () => {
    expect(weightOn(r.weights, '2026-11-20')?.kg).toBe(88.5);
    expect(weightSeries(r, '2026-11-01', '2026-11-30').map((p) => p.value)).toEqual([90, 88.2, 87.4]);
  });
  it('formats and converts', () => {
    expect(fmtWeight(80, 'imperial')).toBe('176.4 lb');
    expect(fmtWeight(80, 'metric')).toBe('80 kg');
    expect(weightToKg(176.4, 'imperial')).toBeCloseTo(80.01, 1);
    expect(fmtWater(750, 'metric')).toBe('750 ml');
    expect(fmtWater(2000, 'metric')).toBe('2 L');
    expect(fmtWater(473, 'imperial')).toBe('16 fl oz');
    expect(heightParts(178)).toEqual({ ft: 5, inch: 10 });
  });
  it('estimates the goal date only when moving toward it', () => {
    expect(goalEta(85, 80, -0.5, '2026-11-28')).toBe('2027-02-06'); // 10 weeks
    expect(goalEta(85, 90, -0.5, '2026-11-28')).toBeNull();
  });
  it('generates PocketBase-format ids', () => {
    expect(newId()).toMatch(/^[a-z0-9]{15}$/);
  });
});

// SA-2026-005 M5-13/M5-14: the EatWell route parser for links from Supra.
describe('route parser /add', () => {
  it('fills calories, description and meal', () => {
    expect(parseAddRoute('/add?name=chicken+%26+rice&kcal=550&meal=lunch', 8)).toEqual({ meal: 'lunch', kcal: '550', name: 'chicken & rice' });
  });
  it('picks the meal by the hour when the link has none or an unknown one', () => {
    expect(parseAddRoute('/add?kcal=550', 8)!.meal).toBe('breakfast');
    expect(parseAddRoute('/add?kcal=550&meal=brunch', 19)!.meal).toBe('dinner');
  });
  it.each(['0', '10001', 'abc', '-5', '5.5', ''])('kcal=%s opens with Calories empty', (k) => {
    expect(parseAddRoute(`/add?kcal=${k}`, 12)).toMatchObject({ kcal: '' });
  });
  it('cuts a description over 120 characters to 120', () => {
    expect(parseAddRoute(`/add?name=${'x'.repeat(121)}`, 12)!.name).toHaveLength(120);
  });
  it('ignores other routes', () => {
    expect(parseAddRoute('/', 12)).toBeNull();
    expect(parseAddRoute('/addx?kcal=1', 12)).toBeNull();
  });
  it('says who filled the sheet', () => {
    expect(prefillSource('shell')).toBe('From Supra quick add. Check, then tap Add to diary.');
    expect(prefillSource('android')).toBe('Opened from a link. Check the values before adding.');
    expect(prefillSource('hello')).toBe('Opened from a link. Check the values before adding.');
  });
});

describe('v2 spotlight nutrients', () => {
  const td = (patch: Partial<TrainingDay> = {}): TrainingDay => ({ date: '2026-12-10', ...patch });
  const e = (patch: Partial<Entry>): Entry => ({ id: 'x', date: '2026-12-10', meal: 'snack', name: 'Thing', kcal: 0, ...patch });

  it('estimates caffeine and treats decaf as zero', () => {
    expect(estimateCaffeineMg('Coffee, black')).toBe(95);
    expect(estimateCaffeineMg('Espresso')).toBe(64);
    expect(estimateCaffeineMg('Latte, whole milk')).toBe(80);
    expect(estimateCaffeineMg('Green tea')).toBe(40);
    expect(estimateCaffeineMg('Cola')).toBe(34);
    expect(estimateCaffeineMg('Energy drink')).toBe(160);
    expect(estimateCaffeineMg('Decaf coffee')).toBe(0);
    expect(estimateCaffeineMg('Steak')).toBe(0);
  });

  it('uses defaults and adds sweat headroom for long or warm days', () => {
    const t = computeNutrientTargets({ id: '' }, 70, null, 60);
    expect(t.added_sugar).toMatchObject({ kind: 'cap', target: 25 });
    expect(t.sodium).toMatchObject({ kind: 'cap', target: 2300, headroom: 0 });
    expect(t.fiber).toMatchObject({ kind: 'floor', target: 28 });
    expect(t.potassium).toMatchObject({ kind: 'floor', target: 3400 });
    expect(t.sat_fat).toMatchObject({ kind: 'cap', target: 20 });
    expect(t.caffeine).toMatchObject({ kind: 'cap', target: 300, cutoff: '14:00' });
    expect(computeNutrientTargets({ id: '' }, 70, td({ run_minutes: 90 }), 60).sodium.target).toBe(2900);
    expect(computeNutrientTargets({ id: '' }, 70, td({ run_minutes: 90 }), 80).sodium.target).toBe(3100);
    expect(computeNutrientTargets({ id: '' }, 70, td({ run_minutes: 90, }), 80).sodium.headroom).toBe(800);
    expect(computeNutrientTargets({ id: '', sweat_profile: 'salty' }, 70, td({ run_minutes: 90 }), 80).sodium.headroom).toBe(1000);
    expect(computeNutrientTargets({ id: '', sweat_profile: 'low' }, 70, null, 80).sodium.headroom).toBe(500);
    expect(computeNutrientTargets({ id: '' }, 70, td({ run_minutes: 59 }), 74).sodium.headroom).toBe(0);
  });

  it('scales protein by Stride g/kg (clamped to 1.6..2.0)', () => {
    expect(computeNutrientTargets({ id: '' }, 70, td({ protein_g_per_kg: 1.9 }), null).protein.target).toBe(133);
    expect(computeNutrientTargets({ id: '' }, 70, td({ protein_g_per_kg: 3 }), null).protein.target).toBe(140);
    expect(computeNutrientTargets({ id: '' }, 70, td({ protein_g_per_kg: 1 }), null).protein.target).toBe(112);
  });

  it('switches fiber to a gentle ceiling in gentle mode or before a long run', () => {
    expect(computeNutrientTargets({ id: '', gentle_mode: true }, null, null, null).fiber).toMatchObject({ target: 18, gentle: true, kind: 'cap' });
    expect(computeNutrientTargets({ id: '' }, null, td({ tomorrow_long_run_min: 60 }), null).fiber).toMatchObject({ target: 18, gentle: true });
    expect(computeNutrientTargets({ id: '' }, null, td({ tomorrow_long_run_min: 59 }), null).fiber.gentle).toBeUndefined();
  });

  it('excludes intra-run sugar from the cap but reports it', () => {
    const targets = computeNutrientTargets({ id: '' }, 70, null, null);
    const s = summarizeSpotlightNutrients([e({ added_sugar_g: 12 }), e({ added_sugar_g: 30, intra_run: true }), e({ added_sugar_g: 20, deleted: true })], targets, '14:00');
    expect(s.rows.added_sugar.value).toBe(12);
    expect(s.rows.added_sugar.over).toBe(false);
    expect(s.intraRunSugarG).toBe(30);
    const over = summarizeSpotlightNutrients([e({ added_sugar_g: 26 })], targets, '14:00');
    expect(over.rows.added_sugar.over).toBe(true);
  });

  it('totals other nutrients and flags caffeine after the cutoff', () => {
    const targets = computeNutrientTargets({ id: '' }, 70, null, null);
    const s = summarizeSpotlightNutrients(
      [e({ name: 'Coffee', caffeine_mg: 95, logged_at: '2026-12-10T08:00:00', sodium_mg: 100, potassium_mg: 400, sat_fat_g: 3, fiber_g: 5, protein_g: 20 }), e({ name: 'Espresso', logged_at: '2026-12-10T15:30:00' })],
      targets,
      '14:00',
    );
    expect(s.rows.caffeine.value).toBe(159);
    expect(s.afterCutoff).toBe(true);
    expect(s.rows.potassium.value).toBe(400);
    expect(s.rows.sat_fat.value).toBe(3);
    expect(s.rows.protein.ratio).toBeCloseTo(20 / targets.protein.target);
    const early = summarizeSpotlightNutrients([e({ name: 'Coffee', logged_at: '2026-12-10T08:00:00' }), e({ name: 'Toast', logged_at: '2026-12-10T16:00:00' })], targets, '14:00');
    expect(early.afterCutoff).toBe(false);
  });

  it('correlates late caffeine with next-day sleep only with 3+ days per side', () => {
    const entries: Entry[] = [];
    const days: TrainingDay[] = [];
    for (let i = 0; i < 3; i++) {
      const late = addDays('2026-11-01', i);
      const early = addDays('2026-11-10', i);
      entries.push(e({ id: `l${i}`, date: late, name: 'Coffee', logged_at: `${late}T16:00:00` }), e({ id: `r${i}`, date: early, name: 'Coffee', logged_at: `${early}T08:00:00` }));
      days.push({ date: addDays(late, 1), sleep_q: 2 }, { date: addDays(early, 1), sleep_q: 4 });
    }
    const r = caffeineSleepInsight(entries, days)!;
    expect(r).toMatchObject({ lateDays: 3, earlyDays: 3, lateAvgSleepQ: 2, earlyAvgSleepQ: 4 });
    expect(r.summary).toMatch(/lower/);
    expect(caffeineSleepInsight(entries.slice(0, 5), days)).toBeNull();
    expect(caffeineSleepInsight([], [])).toBeNull();
  });
});

describe('EW-11 hydration step', () => {
  it('one tap is 12 fl oz of water (355 ml in metric)', () => {
    expect(Math.round(waterStep('imperial') / ML_PER_FLOZ)).toBe(12);
    expect(waterStep('imperial')).toBe(355);
    expect(waterStep('metric')).toBe(355);
    expect(fmtWater(waterStep('imperial'), 'imperial')).toBe('12 fl oz');
  });
});

describe('EW-12 /add route mode', () => {
  it('a meal-only link (Supra Today meal slot) opens search; name or kcal opens Quick add', () => {
    expect(addRouteMode('/add?meal=lunch')).toBe('search');
    expect(addRouteMode('/add')).toBe('search');
    expect(addRouteMode('/add?kcal=550')).toBe('quick');
    expect(addRouteMode('/add?kcal=abc')).toBe('quick');
    expect(addRouteMode('/add?name=Toast&meal=snack')).toBe('quick');
    expect(addRouteMode('/')).toBeNull();
    expect(addRouteMode('/addx?meal=lunch')).toBeNull();
  });
  it('the meal still comes from parseAddRoute', () => {
    expect(parseAddRoute('/add?meal=dinner', 8)!.meal).toBe('dinner');
  });
});
