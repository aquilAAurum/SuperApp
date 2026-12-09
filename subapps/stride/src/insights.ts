// EatWell and weight insights (SA-2026-012 §3.5, ST-12). Reads only the server-projected, read-only
// `core_nutrition_day` totals plus Stride's own body composition and activities. Pure and deterministic.
// Phrased as suggestions, never instructions; never echoes a single raw daily weight as a headline (D18 §1).

import { activityLoad, addDays, daysBetween, type LoadedActivity } from './acwr.ts';
import { KG_PER_LB } from './strength.ts';

export interface NutritionDay {
  date: string;
  intake_kcal: number | null;
  budget_kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  logged_meals: number | null;
  weight_kg: number | null;
  goal_weight_kg: number | null;
}

export interface BodyCompEntry {
  date: string;
  weight_kg: number | null;
}

export interface WeightTrend {
  window: 7 | 14;
  /** Mean weight over the window (kg); null with too few weigh-ins. */
  kg: number | null;
  /** Least-squares slope in kg per week; null with too few weigh-ins or too short a span. */
  ratePerWeek: number | null;
  points: number;
}

export interface WeightInsight {
  trend7: WeightTrend;
  trend14: WeightTrend;
  goalKg: number | null;
  /** Estimated weeks to goal weight from the best available trend; null when unknown or moving away. */
  weeksToGoal: number | null;
  text: string;
}

export interface ProteinInsight {
  gPerKg: number | null;
  loadChangePct: number | null;
  /** A recovery cue, present only when protein looks light for the load. */
  cue: string;
  text: string;
}

export interface CarbInsight {
  tip: string;
}

export interface NutritionInsights {
  weight: WeightInsight;
  protein: ProteinInsight;
  carb: CarbInsight | null;
  /** The single insight shown on Today, by priority: carb readiness, protein vs load, weight trend. */
  primary: { kind: 'carb' | 'protein' | 'weight'; text: string } | null;
  empty: boolean;
  emptyText: string;
}

export const EMPTY_TEXT = 'No food logs yet. Log meals in EatWell to see fueling insights.';
export const LOW_PROTEIN_G_PER_KG = 1.4;
export const LOW_CARB_G_PER_KG = 5;

const kgToLb1 = (kg: number): number => Math.round((kg / KG_PER_LB) * 10) / 10;
const round1 = (x: number): number => Math.round(x * 10) / 10;
const num = (v: unknown): v is number => typeof v === 'number' && isFinite(v);

/** Daily weigh-ins merged by date; Stride's own body-comp entry wins over EatWell's weight for the same day. */
export function weightPoints(days: readonly NutritionDay[], bodyComp: readonly BodyCompEntry[]): { date: string; kg: number }[] {
  const m = new Map<string, number>();
  for (const d of days) if (num(d.weight_kg) && d.weight_kg > 20 && d.weight_kg < 400) m.set(d.date, d.weight_kg);
  for (const b of bodyComp) if (num(b.weight_kg) && b.weight_kg > 20 && b.weight_kg < 400) m.set(b.date.slice(0, 10), b.weight_kg);
  return [...m.entries()].map(([date, kg]) => ({ date, kg })).sort((a, b) => (a.date < b.date ? -1 : 1));
}

/**
 * Smoothed trend over the last `window` days (mean) and its slope (least squares), so one water-weight day
 * never moves the headline. Needs 4 weigh-ins for 7 days and 7 for 14 days, spanning at least 3 days.
 */
export function weightTrend(points: readonly { date: string; kg: number }[], window: 7 | 14, today: string): WeightTrend {
  const inWin = points.filter((p) => p.date <= today && daysBetween(p.date, today) < window);
  const need = window === 7 ? 4 : 7;
  const empty: WeightTrend = { window, kg: null, ratePerWeek: null, points: inWin.length };
  if (inWin.length < need) return empty;
  const xs = inWin.map((p) => daysBetween(inWin[0]!.date, p.date));
  const ys = inWin.map((p) => p.kg);
  const mean = (a: number[]) => a.reduce((t, v) => t + v, 0) / a.length;
  const mx = mean(xs);
  const my = mean(ys);
  const span = xs[xs.length - 1]! - xs[0]!;
  const den = xs.reduce((t, x) => t + (x - mx) ** 2, 0);
  const slopePerDay = den > 0 ? xs.reduce((t, x, i) => t + (x - mx) * (ys[i]! - my), 0) / den : 0;
  return { window, kg: round1(my), ratePerWeek: span >= 3 ? Math.round(slopePerDay * 7 * 100) / 100 : null, points: inWin.length };
}

export function weeksToGoal(currentKg: number | null, goalKg: number | null, ratePerWeek: number | null): number | null {
  if (currentKg === null || goalKg === null || ratePerWeek === null) return null;
  const gap = goalKg - currentKg;
  if (Math.abs(gap) <= 0.5) return 0;
  if (Math.abs(ratePerWeek) < 0.05 || Math.sign(gap) !== Math.sign(ratePerWeek)) return null;
  return Math.min(260, Math.max(1, Math.round(Math.abs(gap / ratePerWeek))));
}

function weightInsight(days: readonly NutritionDay[], bodyComp: readonly BodyCompEntry[], today: string): WeightInsight {
  const pts = weightPoints(days, bodyComp);
  const trend7 = weightTrend(pts, 7, today);
  const trend14 = weightTrend(pts, 14, today);
  const best = trend14.kg !== null ? trend14 : trend7;
  const goalKg = [...days].filter((d) => num(d.goal_weight_kg)).sort((a, b) => (a.date < b.date ? 1 : -1))[0]?.goal_weight_kg ?? null;
  const weeks = best.kg !== null ? weeksToGoal(best.kg, goalKg, best.ratePerWeek) : null;
  let text = 'Add a few more weigh-ins to see a trend.';
  if (best.kg !== null) {
    const rate = best.ratePerWeek;
    const dir = rate === null || Math.abs(rate) < 0.05 ? 'steady' : rate < 0 ? `down ${round1(Math.abs(kgToLb1(rate)))} lb/week` : `up ${round1(kgToLb1(rate))} lb/week`;
    text = `${best.window}-day trend ${kgToLb1(best.kg)} lb, ${dir}.`;
    if (goalKg !== null && weeks !== null) text += weeks === 0 ? ` At your goal weight of ${kgToLb1(goalKg)} lb.` : ` About ${weeks} week${weeks === 1 ? '' : 's'} to goal weight ${kgToLb1(goalKg)} lb (estimate).`;
  }
  return { trend7, trend14, goalKg, weeksToGoal: weeks, text };
}

function proteinInsight(days: readonly NutritionDay[], acts: readonly LoadedActivity[], weightKg: number | null, today: string): ProteinInsight {
  const logged = days.filter((d) => d.date <= today && daysBetween(d.date, today) < 7 && (d.logged_meals ?? 0) > 0 && num(d.protein_g) && d.protein_g > 0);
  const load = (from: number, to: number): number => acts.filter((a) => a.start.slice(0, 10) <= addDays(today, -from) && a.start.slice(0, 10) > addDays(today, -to)).reduce((t, a) => t + activityLoad(a), 0);
  const cur = load(0, 7);
  const prev = load(7, 14);
  const loadChangePct = prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;
  if (logged.length < 4 || weightKg === null) return { gPerKg: null, loadChangePct, cue: '', text: 'Log a few more days of meals to compare protein with your training load.' };
  const gPerKg = round1(logged.reduce((t, d) => t + d.protein_g!, 0) / logged.length / weightKg);
  const heavy = loadChangePct !== null && loadChangePct >= 10;
  let cue = '';
  if (gPerKg < LOW_PROTEIN_G_PER_KG && heavy) cue = `Protein ${gPerKg} g/kg over 7 days while load is up ${loadChangePct}%. Recovery may benefit from a little more.`;
  else if (gPerKg < LOW_PROTEIN_G_PER_KG - 0.2) cue = `Protein ${gPerKg} g/kg over 7 days. A little more can aid recovery.`;
  return { gPerKg, loadChangePct, cue, text: cue || `Protein ${gPerKg} g/kg over 7 days${loadChangePct === null ? '' : `, load ${loadChangePct >= 0 ? '+' : ''}${loadChangePct}% vs last week`}.` };
}

function carbInsight(days: readonly NutritionDay[], weightKg: number | null, today: string, longRun?: { date: string }): CarbInsight | null {
  if (!longRun || weightKg === null) return null;
  const ahead = daysBetween(today, longRun.date);
  if (ahead < 0 || ahead > 1) return null;
  const yesterday = days.find((d) => d.date === addDays(today, -1));
  if (!yesterday || (yesterday.logged_meals ?? 0) <= 0 || !num(yesterday.carbs_g)) return null;
  if (yesterday.carbs_g / weightKg >= LOW_CARB_G_PER_KG) return null;
  return { tip: `Long run ${ahead === 0 ? 'today' : 'tomorrow'}. Logged carbs yesterday were light. Consider adding carbs at dinner.` };
}

/**
 * Seven- and 14-day smoothed weight trend with estimated weeks to goal, protein g/kg against training load,
 * and a pre-long-run carb readiness tip. At most one insight is `primary` for the Today card.
 */
export function nutritionInsights(
  nutritionDays: readonly NutritionDay[],
  activities: readonly LoadedActivity[],
  bodyComp: readonly BodyCompEntry[],
  opts: { today: string; upcomingLongRun?: { date: string } },
): NutritionInsights {
  const weight = weightInsight(nutritionDays, bodyComp, opts.today);
  const kg = weight.trend14.kg ?? weight.trend7.kg;
  const protein = proteinInsight(nutritionDays, activities, kg, opts.today);
  const carb = carbInsight(nutritionDays, kg, opts.today, opts.upcomingLongRun);
  const empty = nutritionDays.length === 0 && bodyComp.length === 0;
  let primary: NutritionInsights['primary'] = null;
  if (carb) primary = { kind: 'carb', text: carb.tip };
  else if (protein.cue) primary = { kind: 'protein', text: protein.cue };
  else if (kg !== null) primary = { kind: 'weight', text: weight.text };
  return { weight, protein, carb, primary, empty, emptyText: EMPTY_TEXT };
}
