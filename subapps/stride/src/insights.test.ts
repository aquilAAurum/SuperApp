import { describe, expect, it } from 'vitest';
import { addDays } from './acwr.ts';
import { EMPTY_TEXT, nutritionInsights, weeksToGoal, weightPoints, weightTrend, type NutritionDay } from './insights.ts';

const today = '2026-12-09';
const day = (date: string, over: Partial<NutritionDay> = {}): NutritionDay => ({
  date,
  intake_kcal: 2200,
  budget_kcal: 2300,
  protein_g: 90,
  carbs_g: 250,
  logged_meals: 3,
  weight_kg: 80,
  goal_weight_kg: 72,
  ...over,
});
const lastDays = (n: number, over: (i: number) => Partial<NutritionDay> = () => ({})): NutritionDay[] => Array.from({ length: n }, (_, i) => day(addDays(today, -(n - 1 - i)), over(i)));
/** Weight falling 0.1 kg per day over 14 days (0.7 kg/week). */
const falling = lastDays(14, (i) => ({ weight_kg: 80 - 0.1 * i, protein_g: 150 }));
const act = (offset: number, load: number) => ({ start: `${addDays(today, -offset)}T07:00:00Z`, load });

describe('weight trend', () => {
  it('smooths 7 and 14 days and estimates weeks to goal weight', () => {
    const r = nutritionInsights(falling, [], [], { today });
    expect(r.weight.trend14.ratePerWeek).toBeCloseTo(-0.7, 1);
    expect(r.weight.trend7.ratePerWeek).toBeCloseTo(-0.7, 1);
    expect(r.weight.weeksToGoal).toBeGreaterThanOrEqual(10);
    expect(r.weight.weeksToGoal).toBeLessThanOrEqual(11);
    expect(r.weight.text).toMatch(/^14-day trend [\d.]+ lb, down [\d.]+ lb\/week\. About 1[01] weeks to goal weight 158\.7 lb \(estimate\)\.$/);
    expect(r.primary?.kind).toBe('weight');
  });

  it('a single water-weight spike barely moves the smoothed trend', () => {
    const base = nutritionInsights(lastDays(14), [], [], { today }).weight.trend14.kg!;
    const spiked = nutritionInsights(lastDays(14, (i) => (i === 13 ? { weight_kg: 83 } : {})), [], [], { today });
    expect(Math.abs(spiked.weight.trend14.kg! - base)).toBeLessThan(0.3);
    expect(spiked.weight.text).not.toContain('83');
  });

  it('needs enough weigh-ins before it shows a trend', () => {
    const r = nutritionInsights(lastDays(3), [], [], { today });
    expect(r.weight.trend14.kg).toBeNull();
    expect(r.weight.text).toBe('Add a few more weigh-ins to see a trend.');
    expect(weightTrend(weightPoints(lastDays(4), []), 7, today).kg).toBe(80);
  });

  it("Stride's own body-comp weigh-in wins over EatWell's for the same day", () => {
    const pts = weightPoints([day(today, { weight_kg: 80 })], [{ date: `${today}T06:00:00Z`, weight_kg: 79.2 }]);
    expect(pts).toEqual([{ date: today, kg: 79.2 }]);
  });

  it('weeksToGoal handles at-goal, flat and wrong-way trends', () => {
    expect(weeksToGoal(72.3, 72, -0.4)).toBe(0);
    expect(weeksToGoal(80, 72, 0)).toBeNull();
    expect(weeksToGoal(80, 72, 0.4)).toBeNull();
    expect(weeksToGoal(80, 72, -0.5)).toBe(16);
    expect(weeksToGoal(null, 72, -0.5)).toBeNull();
  });
});

describe('protein against training load', () => {
  it('cues recovery when protein is light on a heavier week', () => {
    const acts = [...[0, 1, 2, 3, 4, 5, 6].map((o) => act(o, 100)), ...[7, 8, 9, 10, 11, 12, 13].map((o) => act(o, 50))];
    const r = nutritionInsights(lastDays(14, () => ({ protein_g: 90 })), acts, [], { today });
    expect(r.protein.gPerKg).toBe(1.1);
    expect(r.protein.loadChangePct).toBe(100);
    expect(r.protein.cue).toBe('Protein 1.1 g/kg over 7 days while load is up 100%. Recovery may benefit from a little more.');
    expect(r.primary).toEqual({ kind: 'protein', text: r.protein.cue });
  });

  it('stays quiet with adequate protein', () => {
    const r = nutritionInsights(lastDays(14, () => ({ protein_g: 150 })), [act(0, 100)], [], { today });
    expect(r.protein.gPerKg).toBe(1.9);
    expect(r.protein.cue).toBe('');
  });

  it('needs several logged days', () => {
    const r = nutritionInsights(lastDays(14, (i) => (i < 11 ? { logged_meals: 0, protein_g: null } : {})), [], [], { today });
    expect(r.protein.gPerKg).toBeNull();
  });
});

describe('long-run carb readiness', () => {
  const days = (carbs: number, meals = 3) => lastDays(14, (i) => (i === 12 ? { carbs_g: carbs, logged_meals: meals } : {}));

  it('suggests carbs when yesterday was light and a long run is within a day', () => {
    const r = nutritionInsights(days(150), [], [], { today, upcomingLongRun: { date: addDays(today, 1) } });
    expect(r.carb?.tip).toBe('Long run tomorrow. Logged carbs yesterday were light. Consider adding carbs at dinner.');
    expect(r.primary?.kind).toBe('carb');
  });

  it('says nothing when carbs were fine, nothing was logged, or the run is far off', () => {
    expect(nutritionInsights(days(450), [], [], { today, upcomingLongRun: { date: addDays(today, 1) } }).carb).toBeNull();
    expect(nutritionInsights(days(0, 0), [], [], { today, upcomingLongRun: { date: addDays(today, 1) } }).carb).toBeNull();
    expect(nutritionInsights(days(150), [], [], { today, upcomingLongRun: { date: addDays(today, 3) } }).carb).toBeNull();
    expect(nutritionInsights(days(150), [], [], { today }).carb).toBeNull();
  });
});

describe('empty and tone', () => {
  it('shows the EatWell empty copy with no data', () => {
    const r = nutritionInsights([], [], [], { today });
    expect(r.empty).toBe(true);
    expect(r.emptyText).toBe(EMPTY_TEXT);
    expect(r.primary).toBeNull();
  });

  it('phrases every cue as a suggestion, never a command or guilt', () => {
    const acts = [...[0, 1, 2].map((o) => act(o, 100)), act(8, 20)];
    const r = nutritionInsights(lastDays(14, (i) => ({ protein_g: 80, ...(i === 12 ? { carbs_g: 100 } : {}) })), acts, [], { today, upcomingLongRun: { date: addDays(today, 1) } });
    for (const t of [r.carb?.tip ?? '', r.protein.cue, r.weight.text]) expect(t).not.toMatch(/must|should|failed|missed|overdue|behind/i);
  });
});
