// Stride state and data access. Local-first: every read and write goes through `sa.data` (the shell mirrors
// to the server); screens render from this in-memory copy and update it from each write's returned record.
// Logs carry counts and ids only, never HR, weight, calories, pain text or region names (D18 §1, T-105).

import { connect, type SuperApp } from '@superapp/sdk';
import { acwr, addDays, BOSTON_2028, horizon, proposeFromOnsets, weekStartOf, type DatedOnset, type Proposal } from './acwr.ts';
import type { ExistingActivity, ImportReview } from './importer.ts';
import type { RunType, Shoe } from './endurance.ts';
import { defaultWeekPlan, forecastFromRecords, goalImpact, setStatus, type GoalImpact, type ImpactAction, type PlannedSession, type WeatherSwap, weatherSwapProposal } from './impact.ts';
import { nutritionInsights, type NutritionDay, type NutritionInsights } from './insights.ts';
import { KG_PER_LB, kgToLb, lbToKg, type ExerciseLog, type ExerciseTemplate, type Onset, type OnsetKind, type SetLog, type StepSuggestion, type WorkoutLog, type WorkoutTemplate } from './strength.ts';

export const sa: SuperApp = connect({ appId: 'stride' });

export type Rec = { id: string } & Record<string, unknown>;
export type Tab = 'today' | 'checkin' | 'log' | 'plan' | 'trends';
export type LogTab = 'strength' | 'endurance' | 'weighin';
export const TABS: readonly { id: Tab; label: string; path: string }[] = [
  { id: 'today', label: 'Today', path: '/today' },
  { id: 'checkin', label: 'Check-in', path: '/checkin' },
  { id: 'log', label: 'Log', path: '/log' },
  { id: 'plan', label: 'Plan', path: '/plan' },
  { id: 'trends', label: 'Trends', path: '/trends' },
];

export const num = (v: unknown): number | null => (typeof v === 'number' && isFinite(v) ? v : null);
export const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export const localYmd = (d: Date = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---------------------------------------------------------------- UI hooks (set by main.ts)

export interface ToastOpts {
  undo?: () => void;
  ms?: number;
}
export const ui = {
  render: (_focusKey?: string): void => undefined,
  toast: (_message: string, _opts?: ToastOpts): void => undefined,
  syncBack: (): void => undefined,
  go: (_tab: Tab, _log?: LogTab): void => undefined,
};

// ---------------------------------------------------------------- state

export interface SetRow {
  reps: string;
  load: string;
  rpe: string;
  done: boolean;
  error: string;
}

export interface ExerciseState {
  ex: ExerciseTemplate;
  from: string | null;
  placeholder: string;
  sets: SetRow[];
  last: ExerciseLog | null;
  suggestion: StepSuggestion | null;
  suggestionText: string;
  cueOpen: boolean;
  whyOpen: boolean;
  onsets: Onset[];
}

export interface ActiveWorkout {
  template: WorkoutTemplate;
  rows: ExerciseState[];
  sessionId: string | null;
  summary: boolean;
  discardArmed: boolean;
}

export interface CardioForm {
  template: RunType | null;
  duration: string;
  distance: string;
  hrAvg: string;
  hrMax: string;
  cadence: string;
  shoe: string;
  rpe: string;
  notes: string;
  race: boolean;
  hr1: string;
  hr2: string;
  pace1: string;
  pace2: string;
  details: boolean;
  error: string;
  sessionId: string | null;
}

export interface ImportState {
  review: ImportReview;
  checked: Set<string>;
}

export interface CheckinDraft {
  open: boolean;
  sleep: number | null;
  fatigue: number | null;
  onsets: Onset[];
  error: string;
}

export const S = {
  today: localYmd(),
  tab: 'today' as Tab,
  ready: false,
  activities: [] as Rec[],
  workouts: [] as Rec[],
  readiness: [] as Rec[],
  bodyComp: [] as Rec[],
  goals: [] as Rec[],
  settings: [] as Rec[],
  nutrition: [] as Rec[],
  forecast: [] as Rec[],
  plan: [] as PlannedSession[],
  logTab: 'strength' as LogTab,
  swapOpenFor: null as string | null,
  moveMode: 'swap' as 'swap' | 'pick',
  planSel: null as string | null,
  settingsOpen: false,
  showAllToday: false,
  keptOutdoor: new Set<string>(),
  decisions: new Map<string, 'accepted' | 'kept'>(),
  checkin: { open: false, sleep: null, fatigue: null, onsets: [], error: '' } as CheckinDraft,
  workout: null as ActiveWorkout | null,
  cardio: null as CardioForm | null,
  importing: null as ImportState | null,
  weightWindow: 14 as 7 | 14,
  editEvent: false,
  noFilesRead: false,
  noFilesWrite: false,
  noNav: false,
  bodyImage: '',
  bodyImageName: '',
};

// ---------------------------------------------------------------- settings, units, goal

export const settings = (): Record<string, unknown> => obj(S.settings[0]);
export const useKg = (): boolean => settings().units === 'metric';
export const unitLabel = (): 'kg' | 'lb' => (useKg() ? 'kg' : 'lb');
export const displayLoad = (kg: number | null): string => (kg === null ? '' : useKg() ? String(Math.round(kg * 10) / 10) : String(kgToLb(kg)));
export function parseLoad(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t);
  if (!isFinite(n) || n < 0) return NaN;
  return useKg() ? Math.round(n * 1000) / 1000 : lbToKg(n);
}
export const maxLoadText = (): string => (useKg() ? '907 kg' : '2000 lb');
export const maxLoadKg = (): number => 2000 * KG_PER_LB;
export const kgToDisplayWeight = (kg: number): string => (useKg() ? `${Math.round(kg * 10) / 10} kg` : `${Math.round((kg / KG_PER_LB) * 10) / 10} lb`);

export const bodyWeightDisplay = kgToDisplayWeight;
export const goal = ():Record<string, unknown> => obj(S.goals[0]);
export const goalTarget = (): Record<string, unknown> => obj(goal().target);
export const horizonNow = () => horizon(S.today, { event_name: str(goal().event_name), event_date: str(goal().event_date) });

export const shoes = (): Shoe[] =>
  arr(settings().shoes)
    .map((s) => obj(s))
    .filter((s) => typeof s.id === 'string' && typeof s.name === 'string')
    .map((s) => ({ id: str(s.id), name: str(s.name), miles: num(s.miles) ?? 0, ...(num(s.maxMiles) !== null ? { maxMiles: num(s.maxMiles)! } : {}), retired: s.retired === true }));

// ---------------------------------------------------------------- loading

async function list(collection: string): Promise<Rec[]> {
  try {
    const r = await sa.data.list<Rec>(collection, { perPage: 500 });
    return r.items;
  } catch {
    return [];
  }
}

export async function loadAll(): Promise<void> {
  S.today = localYmd();
  const [activities, workouts, readiness, bodyComp, goals, settingsRecs, nutrition, forecast] = await Promise.all(['stride_activities', 'stride_workouts', 'stride_readiness', 'stride_body_comp', 'stride_goals', 'stride_settings', 'core_nutrition_day', 'core_forecast'].map(list));
  Object.assign(S, { activities, workouts, readiness, bodyComp, goals, settings: settingsRecs, nutrition, forecast });
  const today = S.readiness.find((r) => r.date === S.today);
  S.decisions = new Map(Object.entries(obj(obj(today?.adjustment).decisions)).filter(([, v]) => v === 'accepted' || v === 'kept') as [string, 'accepted' | 'kept'][]);
  loadPlan();
  S.ready = true;
}

const KEY_OF: Record<string, 'activities' | 'workouts' | 'readiness' | 'bodyComp' | 'goals' | 'settings' | 'nutrition' | 'forecast'> = {
  stride_activities: 'activities',
  stride_workouts: 'workouts',
  stride_readiness: 'readiness',
  stride_body_comp: 'bodyComp',
  stride_goals: 'goals',
  stride_settings: 'settings',
  core_nutrition_day: 'nutrition',
  core_forecast: 'forecast',
};

/** Reloads only the named collections (one bridge call each), keeping derived state in step. */
export async function loadCollections(which: readonly string[]): Promise<void> {
  const names = which.filter((c) => c in KEY_OF);
  if (names.length === 0) return;
  S.today = localYmd();
  const lists = await Promise.all(names.map(list));
  names.forEach((c, i) => {
    S[KEY_OF[c]!] = lists[i]!;
  });
  if (names.includes('stride_readiness')) {
    const today = S.readiness.find((r) => r.date === S.today);
    S.decisions = new Map(Object.entries(obj(obj(today?.adjustment).decisions)).filter(([, v]) => v === 'accepted' || v === 'kept') as [string, 'accepted' | 'kept'][]);
  }
  if (names.includes('stride_goals')) loadPlan();
}

// Self-write echo suppression: S.<collection> is already updated from our own write, so the one subscribe
// event each local write raises must not trigger a reload + re-render. Remote pulls are never counted.
const pendingOwn = new Map<string, number>();

/** Count one expected local echo for the collection. */
export function markOwnWrite(collection: string): void {
  pendingOwn.set(collection, (pendingOwn.get(collection) ?? 0) + 1);
}

/** True (and consumed) when a subscribe event is the echo of our own write. */
export function consumeOwnEcho(collection: string): boolean {
  const n = pendingOwn.get(collection) ?? 0;
  if (n <= 0) return false;
  pendingOwn.set(collection, n - 1);
  return true;
}

async function ownWrite<T>(collection: string, run: () => Promise<T>): Promise<T> {
  markOwnWrite(collection);
  try {
    return await run();
  } catch (e) {
    consumeOwnEcho(collection);
    throw e;
  }
}

/** Create or update the single record of a collection and keep the local copy in step. */
export async function upsertFirst(collection: string, list_: Rec[], data: Record<string, unknown>): Promise<Rec> {
  const existing = list_[0];
  if (existing) {
    const r = await ownWrite(collection, () => sa.data.update<Rec>(collection, existing.id, data));
    Object.assign(existing, r.record);
    return existing;
  }
  const r = await ownWrite(collection, () => sa.data.create<Rec>(collection, data));
  list_.unshift(r.record);
  return r.record;
}

export async function createRec(collection: string, list_: Rec[], data: Record<string, unknown>): Promise<Rec> {
  const r = await ownWrite(collection, () => sa.data.create<Rec>(collection, data));
  list_.unshift(r.record);
  return r.record;
}

export async function updateRec(collection: string, list_: Rec[], id: string, data: Record<string, unknown>): Promise<Rec> {
  const r = await ownWrite(collection, () => sa.data.update<Rec>(collection, id, data));
  const at = list_.findIndex((x) => x.id === id);
  if (at >= 0) list_[at] = { ...list_[at]!, ...r.record };
  return r.record;
}

export async function saveSettings(patch: Record<string, unknown>): Promise<void> {
  await upsertFirst('stride_settings', S.settings, { units: 'imperial', weather_swap: true, shoes: [], ...settings(), ...patch });
}

/** All stride_goals writes go through one queue so a later write never races an earlier one. */
let goalChain: Promise<void> = Promise.resolve();
function queueGoal(run: () => Promise<void>): Promise<void> {
  const next = goalChain.then(run);
  goalChain = next.catch(() => undefined);
  return next;
}

async function writeGoal(patch: Record<string, unknown>): Promise<void> {
  await upsertFirst('stride_goals', S.goals, { event_name: BOSTON_2028.event_name, event_type: BOSTON_2028.event_type, event_date: BOSTON_2028.event_date, target: {}, phases: {}, ...goal(), ...patch });
}

export function saveGoal(patch: Record<string, unknown>): Promise<void> {
  return queueGoal(() => writeGoal(patch));
}

// ---------------------------------------------------------------- plan (stored in stride_goals.phases)

const isSession = (v: unknown): v is PlannedSession => {
  const o = obj(v);
  return typeof o.id === 'string' && typeof o.date === 'string' && (o.world === 'strength' || o.world === 'endurance') && typeof o.name === 'string' && typeof o.minutes === 'number';
};

function loadPlan(): void {
  const phases = obj(goal().phases);
  const seeded = new Set(arr(phases.seeded_weeks).filter((w): w is string => typeof w === 'string'));
  const keepFrom = addDays(weekStartOf(S.today), -28);
  let plan = arr(phases.plan).filter(isSession).filter((s) => s.date >= keepFrom);
  for (const w of [weekStartOf(S.today), addDays(weekStartOf(S.today), 7)]) {
    if (seeded.has(w)) continue;
    plan = [...plan, ...defaultWeekPlan(w)];
    seeded.add(w);
  }
  S.plan = plan;
  // Seeded weeks stay in memory; they are persisted with the first user-driven savePlan (T-66: loading never writes).
  memSeeded = [...seeded];
}

let memSeeded: string[] = [];

export async function savePlan(seeded?: string[]): Promise<void> {
  try {
    await queueGoal(async () => {
      const phases = obj(goal().phases);
      const seededWeeks = seeded ?? [...new Set([...arr(phases.seeded_weeks), ...memSeeded])];
      await writeGoal({ phases: { ...phases, plan: S.plan, seeded_weeks: seededWeeks } });
    });
  } catch {
    ui.toast('The plan change was kept on this screen but could not be saved. Try again.');
  }
}

// ---------------------------------------------------------------- onsets and proposals

const KINDS: readonly OnsetKind[] = ['tiredness', 'soreness', 'discomfort', 'pain'];

export function parseOnset(v: unknown): Onset | null {
  const o = obj(v);
  const sev = num(o.severity);
  if (!KINDS.includes(o.kind as OnsetKind) || typeof o.region !== 'string' || sev === null) return null;
  const side = o.side === 'left' || o.side === 'right' || o.side === 'both' ? o.side : undefined;
  return {
    kind: o.kind as OnsetKind,
    region: o.region.toLowerCase().slice(0, 40),
    severity: Math.min(10, Math.max(0, sev)),
    ...(typeof o.timing === 'string' ? { timing: o.timing } : {}),
    ...(num(o.marker) !== null ? { marker: num(o.marker)! } : {}),
    ...(side ? { side } : {}),
    ...(o.sharp === true ? { sharp: true } : {}),
    ...(o.joint === true ? { joint: true } : {}),
    ...(typeof o.exercise === 'string' ? { exercise: o.exercise.slice(0, 80) } : {}),
  };
}

export function allOnsets(): DatedOnset[] {
  const out: DatedOnset[] = [];
  const take = (v: unknown, date: string): void => {
    for (const x of arr(v)) {
      const o = parseOnset(x);
      if (o && /^\d{4}-\d{2}-\d{2}$/.test(date)) out.push({ ...o, date });
    }
  };
  for (const r of S.readiness) take(r.regions, str(r.date));
  for (const a of S.activities) take(a.onsets, str(a.start).slice(0, 10));
  for (const w of S.workouts) take(w.onsets, str(w.date));
  return out;
}

export const todaySessions = (): PlannedSession[] => S.plan.filter((s) => s.date === S.today);

export function currentAcwr() {
  return acwr(S.activities.map((a) => ({ start: str(a.start), load: num(a.load), duration_s: num(a.duration_s) })), S.today);
}

export function openProposals(): Proposal[] {
  const a = currentAcwr();
  const world = todaySessions().find((s) => s.status !== 'skipped')?.world;
  return proposeFromOnsets(allOnsets(), { today: S.today, acwr: a.ratio, ...(world ? { world } : {}) }).filter((p) => !S.decisions.has(p.id));
}

export async function decide(id: string, how: 'accepted' | 'kept'): Promise<void> {
  S.decisions.set(id, how);
  const rec = S.readiness.find((r) => r.date === S.today);
  if (!rec) return;
  const adj = obj(rec.adjustment);
  try {
    await updateRec('stride_readiness', S.readiness, rec.id, { adjustment: { ...adj, decisions: Object.fromEntries(S.decisions) } });
  } catch {
    ui.toast('That choice was kept on this screen but could not be saved.');
  }
}

// ---------------------------------------------------------------- nutrition, weight, impact

export function nutritionDays(): NutritionDay[] {
  return S.nutrition.map((r) => ({
    date: str(r.date),
    intake_kcal: num(r.intake_kcal),
    budget_kcal: num(r.budget_kcal),
    protein_g: num(r.protein_g),
    carbs_g: num(r.carbs_g),
    logged_meals: num(r.logged_meals),
    weight_kg: num(r.weight_kg),
    goal_weight_kg: num(r.goal_weight_kg),
  }));
}

export function insights(): NutritionInsights {
  const tomorrow = addDays(S.today, 1);
  const longRun = S.plan.find((s) => s.runType === 'long' && s.status !== 'skipped' && (s.date === S.today || s.date === tomorrow));
  const goalKg = num(goalTarget().goal_weight_kg);
  const days = nutritionDays();
  if (goalKg !== null && !days.some((d) => d.goal_weight_kg !== null)) days.push({ date: S.today, intake_kcal: null, budget_kcal: null, protein_g: null, carbs_g: null, logged_meals: 0, weight_kg: null, goal_weight_kg: goalKg });
  return nutritionInsights(
    days,
    S.activities.map((a) => ({ start: str(a.start), load: num(a.load), duration_s: num(a.duration_s) })),
    S.bodyComp.map((b) => ({ date: str(b.date), weight_kg: num(b.weight_kg) })),
    { today: S.today, ...(longRun ? { upcomingLongRun: { date: longRun.date } } : {}) },
  );
}

export function impactFor(action: ImpactAction, session: PlannedSession): GoalImpact {
  const ins = insights();
  const trend = ins.weight.trend14.kg !== null ? ins.weight.trend14 : ins.weight.trend7;
  const week = weekStartOf(session.date);
  const weekly = S.plan.filter((s) => weekStartOf(s.date) === week && s.status !== 'skipped').reduce((t, s) => t + s.minutes, 0);
  return goalImpact(action, session, {
    today: S.today,
    historyDays: currentAcwr().historyDays,
    weeklyPlannedMinutes: weekly || 300,
    weightRateKgPerWeek: trend.ratePerWeek,
    currentWeightKg: trend.kg,
    goalWeightKg: ins.weight.goalKg,
  });
}

export function weatherFor(session: PlannedSession): WeatherSwap | null {
  if (S.keptOutdoor.has(session.id)) return null;
  return weatherSwapProposal(session, forecastFromRecords(S.forecast), { now: new Date().toISOString(), enabled: settings().weather_swap !== false });
}

// ---------------------------------------------------------------- activities

export const activityMiles = (a: Rec): number => (num(a.distance_m) ?? 0) / 1609.344;

export function existingForImport(): ExistingActivity[] {
  return S.activities.map((a) => ({
    id: a.id,
    sport: str(a.sport),
    start: str(a.start),
    duration_s: num(a.duration_s),
    external_id: typeof a.external_id === 'string' ? a.external_id : null,
    merged_from: arr(a.merged_from).filter((x): x is string => typeof x === 'string'),
    distance_m: num(a.distance_m),
    hr_avg: num(a.hr_avg),
    hr_max: num(a.hr_max),
    cadence_avg: num(a.cadence_avg),
    power_avg_w: num(a.power_avg_w),
    output_kj: num(a.output_kj),
    kcal: num(a.kcal),
    class_meta: obj(a.class_meta) as { title?: string; instructor?: string },
  }));
}

export const emptySet = (): SetRow => ({ reps: '', load: '', rpe: '', done: false, error: '' });
export const toSetLogs = (rows: SetRow[]): SetLog[] =>
  rows
    .filter((r) => r.done)
    .map((r) => ({ reps: Math.round(Number(r.reps) || 0), load_kg: parseLoad(r.load) ?? null, rpe: r.rpe.trim() === '' ? null : Number(r.rpe) }));

/** Completed strength logs (`stride_workouts` kind `log`; the movements live in `sets`). */
export function workoutLogs(): WorkoutLog[] {
  const out: WorkoutLog[] = [];
  for (const w of S.workouts) {
    if (w.kind !== 'log') continue;
    const body = obj(w.sets);
    out.push({
      templateId: str(body.templateId),
      date: str(w.date),
      completed: true,
      exercises: arr(body.exercises).map((e) => {
        const o = obj(e);
        return {
          exercise: str(o.exercise),
          sets: arr(o.sets).map((s) => ({ reps: num(obj(s).reps) ?? 0, load_kg: num(obj(s).load_kg), rpe: num(obj(s).rpe) })),
          onsets: arr(o.onsets).map(parseOnset).filter((x): x is Onset => x !== null),
          regions: arr(o.regions).filter((r): r is string => typeof r === 'string'),
        };
      }),
    });
  }
  return out;
}

/** Marks today's matching planned session logged (best effort; the log itself is already saved). */
export async function markLogged(world: 'strength' | 'endurance', key: string | null): Promise<void> {
  const open = todaySessions().filter((s) => s.world === world && s.status !== 'logged' && s.status !== 'skipped');
  const hit = open.find((s) => key !== null && (s.templateId === key || s.runType === key)) ?? open[0];
  if (!hit) return;
  S.plan = setStatus(S.plan, hit.id, 'logged');
  await savePlan();
}

export function haptic(): void {
  void sa.device.haptics('light').catch(() => undefined);
}

export function logCount(msg: string, fields: Record<string, number | string> = {}): void {
  void sa.sys.log('info', msg, fields).catch(() => undefined);
}
