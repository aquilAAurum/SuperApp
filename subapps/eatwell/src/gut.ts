// Gut health (SA-2026-008 R2 slice 3), ported from the deprecated eatwell-app (lib/gut.ts,
// lib/symptoms.ts) onto EatWell's records. Pure; unit-tested in gut.test.ts.
//
// - estimateGutFlags: gas / FODMAP / flare-safe summary from the trigger engine.
// - findSuspects: compares how often check-ins were "bad" when a trigger group or food was eaten
//   4–30 h before vs when it wasn't. Correlation, not proof: a shortlist to test with an
//   elimination-and-reintroduction trial, ideally with a clinician.
import type { AirQualityDay, Entry, Meal, TrainingDay } from './model.ts';
import { addDays, parseYmd } from './model.ts';
import type { Recipe } from './plan.ts';
import { detectTriggers, estimateGutFlags, TRIGGER_BY_ID, type GutFlags, type Level, type Scannable } from '@superapp/nutrition';

// estimateGutFlags moved to @superapp/nutrition (ADR-024 #15); re-exported so EatWell's imports are unchanged.
export { estimateGutFlags };
export type { GutFlags, Level };

// ------------------------------------------------------------------ check-ins

export const SYMPTOM_KINDS = ['pain', 'bloating', 'gas', 'urgency', 'reflux', 'nausea', 'fatigue'] as const;
export type SymptomKind = (typeof SYMPTOM_KINDS)[number];
export const SYMPTOM_LABEL: Record<SymptomKind, string> = { pain: 'Pain / cramps', bloating: 'Bloating', gas: 'Gas', urgency: 'Urgency', reflux: 'Reflux / heartburn', nausea: 'Nausea', fatigue: 'Fatigue' };
export const BRISTOL = ['Hard lumps', 'Lumpy', 'Cracked', 'Smooth', 'Soft blobs', 'Mushy', 'Watery'] as const;

export const GUT_CONTEXT_TAGS = ['stress', 'after_run', 'caffeine', 'alcohol'] as const;
export type GutContextTag = (typeof GUT_CONTEXT_TAGS)[number];
export const GUT_CONTEXT_LABEL: Record<GutContextTag, string> = { stress: 'High Stress', after_run: 'After Run', caffeine: 'Caffeine', alcohol: 'Alcohol' };
export const GUT_MED_TAGS = ['nsaid', 'antacid', 'probiotic', 'enzyme'] as const;
export type GutMedTag = (typeof GUT_MED_TAGS)[number];
export const GUT_MED_LABEL: Record<GutMedTag, string> = { nsaid: 'NSAID/Ibuprofen', antacid: 'Antacid', probiotic: 'Probiotic', enzyme: 'Enzyme' };

export const GI_DISCLAIMER = 'Not medical advice — consult a healthcare professional for persistent changes, severe pain, fever, or blood in stool.';
export const OPEN_METEO_ATTRIBUTION = 'Air quality & pollen: Open-Meteo';

/** Numeric environment stamped on a gut event when it is logged (only values that exist). */
export interface EnvSnapshot {
  aqi?: number;
  pollen_tree?: number;
  pollen_grass?: number;
  pollen_weed?: number;
  pressure_hpa?: number;
  pressure_delta_24h?: number;
  temp_f?: number;
  humidity?: number;
  sleep_q?: number;
  after_run_min?: number;
  meeting_hours?: number;
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Silent auto-stamp for a gut event: non-empty numbers only, nothing from missing sources. */
export function buildEnvSnapshot(src: {
  aq?: Partial<AirQualityDay> | null;
  forecastDay?: { temp_f?: number | null; hi?: number | null; humidity?: number | null } | null;
  trainingDay?: Partial<TrainingDay> | null;
  meetingHours?: number | null;
  /** Minutes since the last run ended, when known. */
  afterRunMin?: number | null;
}): EnvSnapshot {
  const out: EnvSnapshot = {};
  const put = (k: keyof EnvSnapshot, v: unknown, dp = 0) => {
    if (fin(v)) out[k] = Math.round(v * 10 ** dp) / 10 ** dp;
  };
  put('aqi', src.aq?.us_aqi);
  put('pollen_tree', src.aq?.pollen_tree);
  put('pollen_grass', src.aq?.pollen_grass);
  put('pollen_weed', src.aq?.pollen_weed);
  put('pressure_hpa', src.aq?.pressure_hpa, 1);
  put('pressure_delta_24h', src.aq?.pressure_delta_24h, 1);
  put('temp_f', src.forecastDay?.temp_f ?? src.forecastDay?.hi);
  put('humidity', src.forecastDay?.humidity);
  put('sleep_q', src.trainingDay?.sleep_q);
  put('after_run_min', src.afterRunMin);
  put('meeting_hours', src.meetingHours, 1);
  return out;
}

/** eatwell_symptoms record. */
export interface Symptom {
  id: string;
  version?: number;
  deleted?: boolean;
  date: string;
  /** When the check-in was made, ISO instant. */
  at: string;
  /** 0 (great) – 10 (worst). */
  overall: number;
  scores?: Partial<Record<SymptomKind, number>>;
  /** Bristol stool scale 1–7. */
  bristol?: number;
  notes?: string;
  /** Owner-tapped chips: context tags (GUT_CONTEXT_TAGS) and meds/supplements (GUT_MED_TAGS). */
  context?: { tags?: string[]; meds?: string[] };
  /** Auto-stamped numeric environment (see buildEnvSnapshot). */
  env?: EnvSnapshot;
}

export const isBad = (s: Pick<Symptom, 'overall' | 'scores'>) => s.overall >= 5 || Object.values(s.scores ?? {}).some((v) => (v ?? 0) >= 6);

// ------------------------------------------------------------------ suspects

const MEAL_HOUR: Record<Meal, number> = { breakfast: 8, lunch: 12.5, dinner: 18.5, snack: 15.5 };
const H = 3_600_000;
export const WINDOW = { from: 4 * H, to: 30 * H };

/** When a logged food was eaten: its logged time, else its day at the meal's usual hour. */
export function eatenAt(e: Pick<Entry, 'date' | 'meal' | 'logged_at'>): number {
  if (e.logged_at) {
    const t = Date.parse(e.logged_at);
    if (Number.isFinite(t)) return t;
  }
  return parseYmd(e.date).getTime() + MEAL_HOUR[e.meal] * H;
}

/** Name + ingredient lines for an entry; recipes contribute their ingredient names. */
export function scannableEntry(e: Pick<Entry, 'name' | 'food_ref'>, recipes: Map<string, Recipe>): Scannable {
  const r = e.food_ref?.startsWith('r:') ? recipes.get(e.food_ref.slice(2)) : undefined;
  return { name: e.name, ingredients: r?.ingredients?.map((i) => i.name) };
}

export interface Suspect {
  key: string;
  label: string;
  kind: 'trigger' | 'food';
  /** Check-ins with this in the window before them. */
  exposed: number;
  exposedBad: number;
  /** Share of bad check-ins without it. */
  baseline: number;
  lift: number;
}

export function findSuspects(entries: Entry[], symptoms: Symptom[], recipes: Recipe[], minExposed = 3): { suspects: Suspect[]; checkins: number; badRate: number } {
  const checkins = symptoms.filter((s) => !s.deleted);
  if (checkins.length < 5) return { suspects: [], checkins: checkins.length, badRate: 0 };
  const byId = new Map(recipes.filter((r) => !r.deleted).map((r) => [r.id, r]));
  const meals = entries.filter((e) => !e.deleted).map((e) => ({ t: eatenAt(e), food: e.name, triggers: detectTriggers(scannableEntry(e, byId)).map((h) => h.id) }));

  const exposures = checkins.map((s) => {
    const at = Date.parse(s.at);
    const inWin = meals.filter((m) => at - m.t >= WINDOW.from && at - m.t <= WINDOW.to);
    return { bad: isBad(s), keys: new Set([...inWin.flatMap((m) => m.triggers.map((t) => `t:${t}`)), ...inWin.map((m) => `f:${m.food}`)]) };
  });
  const totalBad = exposures.filter((e) => e.bad).length;
  const suspects = rankExposures(exposures, minExposed, (key) => {
    const isTrigger = key.startsWith('t:');
    const id = key.slice(2);
    return { kind: isTrigger ? 'trigger' : 'food', label: isTrigger ? (TRIGGER_BY_ID.get(id)?.label ?? id) : id };
  });
  return { suspects: suspects.slice(0, 8) as Suspect[], checkins: checkins.length, badRate: totalBad / checkins.length };
}

interface Exposure {
  bad: boolean;
  keys: Set<string>;
}
interface Ranked {
  key: string;
  kind: string;
  label: string;
  exposed: number;
  exposedBad: number;
  baseline: number;
  lift: number;
}

/** Shared lift ranking: a key is a suspect when it is seen often enough and "bad" check-ins are clearly more common with it. */
function rankExposures(exposures: Exposure[], minExposed: number, describe: (key: string) => { kind: string; label: string }): Ranked[] {
  const out: Ranked[] = [];
  for (const key of new Set(exposures.flatMap((e) => [...e.keys]))) {
    const withK = exposures.filter((e) => e.keys.has(key));
    const without = exposures.filter((e) => !e.keys.has(key));
    if (withK.length < minExposed || without.length < 2) continue;
    const exposedBad = withK.filter((e) => e.bad).length;
    const rate = exposedBad / withK.length;
    const baseline = without.filter((e) => e.bad).length / without.length;
    const lift = baseline === 0 ? (rate > 0 ? 9 : 1) : rate / baseline;
    if (exposedBad >= 2 && lift >= 1.5 && rate - baseline >= 0.2) {
      out.push({ key, ...describe(key), exposed: withK.length, exposedBad, baseline: Math.round(baseline * 100) / 100, lift: Math.round(lift * 10) / 10 });
    }
  }
  return out.sort((a, b) => b.lift - a.lift || b.exposed - a.exposed);
}

// ------------------------------------------------------------------ 3-window correlation (EW-2)

export const LAG_WINDOWS = [
  { id: 'fast', label: 'Fast', fromH: 0.5, toH: 4 },
  { id: 'mid', label: 'Mid', fromH: 4, toH: 16 },
  { id: 'delayed', label: 'Delayed', fromH: 16, toH: 36 },
] as const;
export type LagWindowId = (typeof LAG_WINDOWS)[number]['id'];

export interface WindowSuspect extends Omit<Suspect, 'kind'> {
  kind: 'trigger' | 'food' | 'factor';
}
export interface WindowResult {
  id: LagWindowId;
  label: string;
  fromH: number;
  toH: number;
  /** Check-ins evaluated (sample count). */
  checkins: number;
  badCheckins: number;
  /** Food and FODMAP suspects in this window. */
  suspects: WindowSuspect[];
  /** Non-food confounders (pollen, AQI, pressure, run, sleep, meetings, stress, NSAID). */
  factors: WindowSuspect[];
}

/** Confounder definitions over a check-in's own context/env; thresholds are deliberately plain. */
export const FACTOR_DEFS: { key: string; label: string; test: (s: Symptom) => boolean }[] = [
  { key: 'x:pollen', label: 'Pollen', test: (s) => Math.max(s.env?.pollen_tree ?? 0, s.env?.pollen_grass ?? 0, s.env?.pollen_weed ?? 0) >= 30 },
  { key: 'x:aqi', label: 'AQI', test: (s) => (s.env?.aqi ?? 0) >= 100 },
  { key: 'x:pressure', label: 'Pressure drop', test: (s) => (s.env?.pressure_delta_24h ?? 0) <= -6 },
  { key: 'x:run', label: 'Run within 6 h', test: (s) => (fin(s.env?.after_run_min) && s.env!.after_run_min! <= 360) || Boolean(s.context?.tags?.includes('after_run')) },
  { key: 'x:sleep', label: 'Short sleep', test: (s) => fin(s.env?.sleep_q) && s.env!.sleep_q! <= 2 },
  { key: 'x:meetings', label: 'Heavy meeting day', test: (s) => (s.env?.meeting_hours ?? 0) >= 5 },
  { key: 'x:stress', label: 'High Stress', test: (s) => Boolean(s.context?.tags?.includes('stress')) },
  { key: 'x:nsaid', label: 'NSAID/Ibuprofen', test: (s) => Boolean(s.context?.meds?.includes('nsaid')) },
];
const FACTOR_LABEL = new Map(FACTOR_DEFS.map((f) => [f.key, f.label]));

export interface WindowedSuspects {
  windows: Record<LagWindowId, WindowResult>;
  checkins: number;
  badRate: number;
}

export function findWindowedSuspects(entries: Entry[], symptoms: Symptom[], recipes: Recipe[], opts: { minExposed?: number; minCheckins?: number } = {}): WindowedSuspects {
  const minExposed = opts.minExposed ?? 3;
  const checkins = symptoms.filter((s) => !s.deleted);
  const enough = checkins.length >= (opts.minCheckins ?? 5);
  const byId = new Map(recipes.filter((r) => !r.deleted).map((r) => [r.id, r]));
  const meals = entries
    .filter((e) => !e.deleted)
    .map((e) => {
      const triggers = new Set(detectTriggers(scannableEntry(e, byId)).map((h) => h.id));
      if (e.polyol_flag) triggers.add('sugar_alcohols');
      return { t: eatenAt(e), food: e.name, triggers: [...triggers] };
    });
  const bad = checkins.map(isBad);
  const factorKeys = checkins.map((s) => new Set(FACTOR_DEFS.filter((f) => f.test(s)).map((f) => f.key)));
  const factors = enough ? rankExposures(checkins.map((_, i) => ({ bad: bad[i]!, keys: factorKeys[i]! })), minExposed, (key) => ({ kind: 'factor', label: FACTOR_LABEL.get(key) ?? key })) : [];

  const windows = {} as Record<LagWindowId, WindowResult>;
  LAG_WINDOWS.forEach((w, wi) => {
    const last = wi === LAG_WINDOWS.length - 1;
    const exposures: Exposure[] = checkins.map((s, i) => {
      const at = Date.parse(s.at);
      const inWin = meals.filter((m) => {
        const dt = at - m.t;
        return dt >= w.fromH * H && (last ? dt <= w.toH * H : dt < w.toH * H);
      });
      return { bad: bad[i]!, keys: new Set([...inWin.flatMap((m) => m.triggers.map((t) => `t:${t}`)), ...inWin.map((m) => `f:${m.food}`)]) };
    });
    const suspects = enough
      ? rankExposures(exposures, minExposed, (key) => {
          const isTrigger = key.startsWith('t:');
          const id = key.slice(2);
          return { kind: isTrigger ? 'trigger' : 'food', label: isTrigger ? (TRIGGER_BY_ID.get(id)?.label ?? id) : id };
        })
      : [];
    windows[w.id] = {
      id: w.id,
      label: w.label,
      fromH: w.fromH,
      toH: w.toH,
      checkins: checkins.length,
      badCheckins: bad.filter(Boolean).length,
      suspects: suspects.slice(0, 8) as WindowSuspect[],
      factors: factors.slice(0, 8) as WindowSuspect[],
    };
  });
  const totalBad = bad.filter(Boolean).length;
  return { windows, checkins: checkins.length, badRate: checkins.length ? totalBad / checkins.length : 0 };
}

// ------------------------------------------------------------------ clinician export (EW-9, T-115)

export interface ClinicianExport {
  preview: { from: string; to: string; gutCount: number; mealCount: number; bristolCount: number; sections: string[] };
  content: string;
  filename: string;
  mime: string;
}

/** CSV cell: strings starting with a formula character are neutralised with a leading apostrophe, then quoted if needed. */
export function csvCell(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const p2 = (n: number) => String(n).padStart(2, '0');
const clock = (iso: string | undefined): string => {
  const d = new Date(iso ?? '');
  return Number.isNaN(d.getTime()) ? '' : `${p2(d.getHours())}:${p2(d.getMinutes())}`;
};
const scoresOf = (s: Symptom) => SYMPTOM_KINDS.filter((k) => (s.scores?.[k] ?? 0) > 0).map((k) => `${SYMPTOM_LABEL[k]} ${s.scores![k]}`);
const mdText = (t: string) => t.replace(/[\r\n]+/g, ' ').replace(/([\\|*_`[\]<>])/g, '\\$1');

export function buildClinicianExport(a: {
  days: 14 | 30 | number;
  today: string;
  entries: Entry[];
  symptoms: Symptom[];
  recipes: Recipe[];
  airQuality: AirQualityDay[];
  trainingDays: TrainingDay[];
  format: 'markdown' | 'csv';
}): ClinicianExport {
  const to = a.today;
  const from = addDays(a.today, -(Math.max(1, a.days) - 1));
  const inRange = (d: string) => d >= from && d <= to;
  const gut = a.symptoms.filter((s) => !s.deleted && inRange(s.date)).sort((x, y) => x.at.localeCompare(y.at));
  const meals = a.entries.filter((e) => !e.deleted && inRange(e.date)).sort((x, y) => x.date.localeCompare(y.date) || eatenAt(x) - eatenAt(y));
  const bristolCount = gut.filter((s) => typeof s.bristol === 'number').length;
  const aq = a.airQuality.filter((x) => inRange(x.date)).sort((x, y) => x.date.localeCompare(y.date));
  const td = a.trainingDays.filter((x) => inRange(x.date));
  const corr = findWindowedSuspects(a.entries, gut, a.recipes);
  const topFoods = LAG_WINDOWS.flatMap((w) => corr.windows[w.id].suspects.slice(0, 3).map((s) => ({ w: w.label, s })));
  const topFactors = corr.windows.fast.factors.slice(0, 5);

  const sections = ['Gut events', 'Meals'];
  if (topFoods.length || topFactors.length) sections.push('Possible patterns');
  if (aq.length || td.length) sections.push('Environment & training context');
  const preview = { from, to, gutCount: gut.length, mealCount: meals.length, bristolCount, sections };

  if (a.format === 'csv') {
    const head = ['kind', 'date', 'time', 'meal', 'name', 'kcal', 'overall', ...SYMPTOM_KINDS, 'bristol', 'context', 'meds', 'aqi', 'pressure_delta_24h', 'sleep_q', 'notes'];
    const rows: (string | number | null | undefined)[][] = [];
    for (const s of gut) {
      rows.push(['gut', s.date, clock(s.at), '', '', '', s.overall, ...SYMPTOM_KINDS.map((k) => s.scores?.[k]), s.bristol, (s.context?.tags ?? []).join(' '), (s.context?.meds ?? []).join(' '), s.env?.aqi, s.env?.pressure_delta_24h, s.env?.sleep_q, s.notes]);
    }
    for (const e of meals) rows.push(['meal', e.date, clock(e.logged_at), e.meal, e.name, e.kcal, '', ...SYMPTOM_KINDS.map(() => ''), '', e.polyol_flag ? 'polyol' : '', '', '', '', '', '']);
    const content = [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
    return { preview, content, filename: `eatwell-gi-summary-${from}_to_${to}.csv`, mime: 'text/csv' };
  }

  const L: string[] = [`# GI summary: ${from} to ${to}`, '', `${gut.length} gut events · ${meals.length} meals · Bristol logged ${bristolCount}×`, '', `> ${GI_DISCLAIMER}`, '', '## Gut events', ''];
  if (!gut.length) L.push('No gut events logged in this range.');
  for (const s of gut) {
    const bits = [...scoresOf(s)];
    if (typeof s.bristol === 'number') bits.push(`Bristol ${s.bristol}`);
    const tags = [...(s.context?.tags ?? []), ...(s.context?.meds ?? [])];
    if (tags.length) bits.push(`[${tags.join(', ')}]`);
    L.push(`- ${s.date} ${clock(s.at)}: overall ${s.overall}/10${bits.length ? ` · ${mdText(bits.join(' · '))}` : ''}${s.notes ? ` · ${mdText(s.notes)}` : ''}`);
  }
  L.push('', '## Meals', '');
  if (!meals.length) L.push('No meals logged in this range.');
  for (const e of meals) L.push(`- ${e.date} ${clock(e.logged_at) || e.meal}: ${mdText(e.name)}${e.polyol_flag ? ' (sugar alcohol)' : ''} · ${Math.round(e.kcal ?? 0)} kcal`);
  if (sections.includes('Possible patterns')) {
    L.push('', '## Possible patterns (observational, not a diagnosis)', '');
    for (const { w, s } of topFoods) L.push(`- ${w} window: ${mdText(s.label)}, ${s.exposedBad} of ${s.exposed} check-ins were bad (lift ${s.lift})`);
    for (const f of topFactors) L.push(`- Other factor: ${f.label}, ${f.exposedBad} of ${f.exposed} check-ins were bad (lift ${f.lift})`);
  }
  if (sections.includes('Environment & training context')) {
    L.push('', '## Environment & training context', '');
    for (const x of aq) L.push(`- ${x.date}: AQI ${x.us_aqi ?? 'n/a'} · pressure Δ24h ${x.pressure_delta_24h ?? 'n/a'} hPa`);
    for (const x of td) L.push(`- ${x.date}: run ${x.run_minutes ?? 0} min · sleep quality ${x.sleep_q ?? 'n/a'}/5`);
    L.push('', OPEN_METEO_ATTRIBUTION);
  }
  L.push('', 'Generated on-device from the owner’s own logs.', '');
  return { preview, content: L.join('\n'), filename: `eatwell-gi-summary-${from}_to_${to}.md`, mime: 'text/markdown' };
}
