// Readiness, load and proposal engine (SA-2026-012 §5, ST-3, ST-4, T-106): fixed 28-day coupled ACWR,
// Boston Marathon 2028 horizon and base-building guardrails, and the on-device onset proposal engine.
// Pure and deterministic: no DOM, no clock (callers pass `today`), no SDK. Every output is an estimate
// or a suggestion, never a diagnosis (D18 §2). Proposals are never applied silently.

import type { Onset } from './strength.ts';

// ---------------------------------------------------------------- dates (UTC calendar days, YYYY-MM-DD)

const parseYmd = (ymd: string): number => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!);
};
export const addDays = (ymd: string, n: number): string => new Date(parseYmd(ymd) + n * 86_400_000).toISOString().slice(0, 10);
/** Whole days from `a` to `b` (positive when b is later). */
export const daysBetween = (a: string, b: string): number => Math.round((parseYmd(b) - parseYmd(a)) / 86_400_000);
/** Monday of the week containing `ymd`. */
export const weekStartOf = (ymd: string): string => {
  const dow = new Date(parseYmd(ymd)).getUTCDay(); // 0 = Sunday
  return addDays(ymd, -((dow + 6) % 7));
};
export const isYmd = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(parseYmd(v)).toISOString().slice(0, 10) === v;

// ---------------------------------------------------------------- goal and copy constants

export const BOSTON_2028 = { event_name: 'Boston Marathon 2028', event_type: 'marathon', event_date: '2028-04-17' } as const;
/** Priya's mandatory clinician wording (D18 §2). Exact text; never shortened or paraphrased. */
export const CLINICIAN_DISCLAIMER = 'If pain is sharp or lasts more than a few days, check with a clinician.';
export const NOT_DIAGNOSE = 'Stride does not diagnose. Consider modifying or resting the movement that aggravates it.';
export const BASELINE_DAYS = 21;
export const ACWR_HIGH = 1.5;

// ---------------------------------------------------------------- fixed 28-day coupled ACWR

export interface LoadedActivity {
  start: string;
  load?: number | null;
  duration_s?: number | null;
}

/** Session load: the stored `load`, else duration in minutes x a default RPE of 5. */
export function activityLoad(a: LoadedActivity): number {
  if (typeof a.load === 'number' && isFinite(a.load) && a.load > 0) return a.load;
  return typeof a.duration_s === 'number' && isFinite(a.duration_s) && a.duration_s > 0 ? Math.round((a.duration_s / 60) * 5) : 0;
}

export function dailyLoads(acts: readonly LoadedActivity[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of acts) {
    const day = a.start.slice(0, 10);
    if (!isYmd(day)) continue;
    m.set(day, (m.get(day) ?? 0) + activityLoad(a));
  }
  return m;
}

export type AcwrBand = 'steady' | 'building' | 'high';

export interface AcwrResult {
  status: 'building' | 'ready';
  /** `Building baseline` below 21 days of history; otherwise the band word. */
  label: string;
  historyDays: number;
  neededDays: number;
  /** Null while the baseline is building: a ratio is never shown early. */
  ratio: number | null;
  band: AcwrBand | null;
  note: string;
  /** The last 28 daily loads, oldest first (the chart and its text table). */
  series: number[];
}

/**
 * Fixed 28-day coupled ACWR: (7-day load / 7) / (28-day load / 28), the acute week included in the chronic
 * window. Hidden (`Building baseline`) until 21 days of history exist.
 */
export function acwr(acts: readonly LoadedActivity[], today: string): AcwrResult {
  const loads = dailyLoads(acts);
  const days = [...loads.keys()].filter((d) => d <= today).sort();
  const historyDays = days.length ? daysBetween(days[0]!, today) + 1 : 0;
  const series: number[] = [];
  for (let i = 27; i >= 0; i--) series.push(loads.get(addDays(today, -i)) ?? 0);
  const acute = series.slice(21).reduce((t, x) => t + x, 0) / 7;
  const chronic = series.reduce((t, x) => t + x, 0) / 28;
  const base = { historyDays, neededDays: BASELINE_DAYS, series };
  if (historyDays < BASELINE_DAYS || chronic <= 0) {
    return { ...base, status: 'building', label: 'Building baseline', ratio: null, band: null, note: `Needs ${BASELINE_DAYS} days of logging. ${historyDays} day${historyDays === 1 ? '' : 's'} so far.` };
  }
  const ratio = Math.round((acute / chronic) * 100) / 100;
  const band: AcwrBand = ratio > ACWR_HIGH ? 'high' : ratio > 1.3 ? 'building' : 'steady';
  const pct = Math.round(Math.abs(ratio - 1) * 100);
  const note = pct < 3 ? 'Your 7-day load is about level with your 28-day average.' : `Your 7-day load is about ${pct}% ${ratio > 1 ? 'above' : 'below'} your 28-day average.`;
  return { ...base, status: 'ready', label: band === 'steady' ? 'Steady' : band === 'building' ? 'Building' : 'High', ratio, band, note };
}

// ---------------------------------------------------------------- Boston 2028 horizon and periodization

export type PhaseName = 'Aerobic Base & Durability' | 'Stepping-Stone Milestones' | 'Marathon Build' | 'Peak' | 'Taper';
export const PLAN_START = '2026-12-07';

export interface Horizon {
  eventName: string;
  eventDate: string;
  daysToEvent: number;
  weekN: number;
  totalWeeks: number;
  pct: number;
  phase: PhaseName;
  /** Screen-reader value text for the progressbar. */
  valueText: string;
}

/** Phase from whole weeks remaining: taper 3, peak 8, marathon build 24, stepping stones 48, else base. */
export function phaseFor(weeksToEvent: number): PhaseName {
  if (weeksToEvent <= 3) return 'Taper';
  if (weeksToEvent <= 8) return 'Peak';
  if (weeksToEvent <= 24) return 'Marathon Build';
  if (weeksToEvent <= 48) return 'Stepping-Stone Milestones';
  return 'Aerobic Base & Durability';
}

export function horizon(today: string, goal: { event_name?: string; event_date?: string } = {}, planStart: string = PLAN_START): Horizon {
  const eventDate = isYmd(goal.event_date) ? goal.event_date : BOSTON_2028.event_date;
  const eventName = goal.event_name?.trim() ? goal.event_name.trim() : BOSTON_2028.event_name;
  const total = Math.max(1, Math.ceil(daysBetween(planStart, eventDate) / 7));
  const weekN = Math.min(total, Math.max(1, Math.floor(daysBetween(planStart, today) / 7) + 1));
  const daysToEvent = daysBetween(today, eventDate);
  const pct = Math.min(100, Math.max(0, Math.round((weekN / total) * 100)));
  return { eventName, eventDate, daysToEvent, weekN, totalWeeks: total, pct, phase: phaseFor(Math.ceil(daysToEvent / 7)), valueText: `Week ${weekN} of ${total}, ${pct} percent` };
}

export const BUILD_CAP = 0.1;
export const BUILD_MIN = 0.05;

/** Caps a proposed weekly volume at +10 percent over the previous build week. */
export const capWeeklyBuild = (previous: number, proposed: number): number => Math.round(Math.min(proposed, previous * (1 + BUILD_CAP)) * 10) / 10;

export interface BuildWeek {
  week: number;
  miles: number;
  deload: boolean;
  /** Change against the last build week, percent (a deload reads -25). */
  changePct: number;
}

/**
 * Base-building guardrails: 5-10 percent weekly build, a deload (-25 percent) every 3rd or 4th week.
 * Returns `weeks` weeks starting from `startMiles` (week 1 = the first build week).
 */
export function buildPlan(startMiles: number, weeks: number, opts: { growth?: number; deloadEvery?: number } = {}): BuildWeek[] {
  const growth = Math.min(BUILD_CAP, Math.max(BUILD_MIN, opts.growth ?? 0.07));
  const every = opts.deloadEvery === 3 ? 3 : 4;
  const out: BuildWeek[] = [];
  let lastBuild = Math.max(0, startMiles);
  for (let w = 1; w <= Math.min(Math.max(0, Math.floor(weeks)), 104); w++) {
    const deload = w % every === 0;
    const miles = deload ? Math.round(lastBuild * 0.75 * 10) / 10 : capWeeklyBuild(lastBuild, lastBuild * (1 + growth));
    out.push({ week: w, miles, deload, changePct: lastBuild > 0 ? Math.round(((miles - lastBuild) / lastBuild) * 100) : 0 });
    if (!deload) lastBuild = miles;
  }
  return out;
}

export type EventEdit = { ok: true; event_name: string; event_date: string } | { ok: false; error: string };

/** The 1-tap target event editor: a short name and a future calendar date. */
export function validateTargetEvent(name: string, date: string, today: string): EventEdit {
  const clean = [...name].filter((c) => c.charCodeAt(0) > 0x1f && c !== '<' && c !== '>').join('').trim().slice(0, 60);
  if (!clean) return { ok: false, error: 'Give the event a name.' };
  if (!isYmd(date)) return { ok: false, error: 'Use a date like 2028-04-17.' };
  if (daysBetween(today, date) <= 0) return { ok: false, error: 'Pick a date in the future.' };
  return { ok: true, event_name: clean, event_date: date };
}

// ---------------------------------------------------------------- onset proposal engine (T-106)

export interface DatedOnset extends Onset {
  /** YYYY-MM-DD the onset was logged. */
  date: string;
}

export type ProposalKind = 'warmup' | 'swap-indoor' | 'flip' | 'deload-prehab' | 'modify';

export interface Proposal {
  id: string;
  kind: ProposalKind;
  title: string;
  body: string;
  /** The exact inputs, shown so nothing is a black box. */
  basedOn: string;
  region?: string;
  /** Present on every proposal that rests on a pain signal. */
  disclaimer?: string;
  note?: string;
  /** Lower first. */
  priority: number;
}

export type ReadinessStatus = 'Good to go' | 'Take it easy' | 'Consider modifying';

/** Pain >= 7, or Sharp, or Joint, or kind Pain at severity >= 7: the mandatory-disclaimer condition. */
export const needsDisclaimer = (o: Pick<Onset, 'kind' | 'severity' | 'sharp' | 'joint'>): boolean => o.severity >= 7 || o.sharp === true || o.joint === true;

const KIND_WORD: Record<Onset['kind'], string> = { tiredness: 'tiredness', soreness: 'soreness', discomfort: 'discomfort', pain: 'pain' };
const PREHAB: Record<string, string> = {
  achilles: 'calf and Achilles',
  calf: 'calf',
  shin: 'shin and ankle mobility',
  knee: 'quad and hip stability',
  hamstring: 'hamstring and glute',
  quad: 'quad and hip flexor',
  hip: 'hip and glute',
  glute: 'glute',
  'it band': 'hip abductor',
  'foot arch': 'foot and calf',
  heel: 'calf and foot',
  'lower back': 'core and hip',
  ankle: 'ankle',
};
const regionKey = (r: string): string => r.trim().toLowerCase();
const titleCase = (s: string): string => s.replace(/\b\w/g, (c) => c.toUpperCase());
const sideWord = (o: Onset): string => (o.side === 'left' ? 'Left ' : o.side === 'right' ? 'Right ' : '');
const place = (o: Onset): string => `${sideWord(o)}${titleCase(o.region)}`;
const unitOf = (o: Onset): string => (o.exercise ? 'Set' : 'Mile');

export interface ProposalContext {
  today: string;
  /** The current fixed 28-day ratio, when the baseline is ready. */
  acwr?: number | null;
  /** The world of today's session, to pick the right swap or flip. */
  world?: 'strength' | 'endurance';
}

/**
 * Turns recent onsets and load into calm proposals (SA-2026-012 §5):
 * mild 1-3 keeps the session with a warm-up cue; moderate 4-6 or ACWR > 1.5 proposes an indoor swap (endurance)
 * or a 24-48 h flip (strength); the same region 2+ times in 14 days (or soreness >= 4 for 3+ days) proposes a
 * -25% deload plus a prehab tip; pain >= 7 / Sharp / Joint proposes modifying the movement and carries the
 * mandatory clinician disclaimer. Nothing is applied until the owner taps Accept.
 */
export function proposeFromOnsets(onsets: readonly DatedOnset[], ctx: ProposalContext): Proposal[] {
  const out = new Map<string, Proposal>();
  const put = (p: Proposal): void => {
    if (!out.has(p.id)) out.set(p.id, p);
  };
  const world = ctx.world ?? 'endurance';
  const recent14 = onsets.filter((o) => o.date <= ctx.today && daysBetween(o.date, ctx.today) <= 13);
  const current = recent14.filter((o) => daysBetween(o.date, ctx.today) <= 1);

  const byRegion = new Map<string, DatedOnset[]>();
  for (const o of current) byRegion.set(regionKey(o.region), [...(byRegion.get(regionKey(o.region)) ?? []), o]);

  for (const [key, list] of byRegion) {
    const worst = list.reduce((a, b) => (b.severity > a.severity ? b : a));
    const based = `${place(worst)}: ${titleCase(KIND_WORD[worst.kind])} ${worst.severity}/10${worst.timing ? `, began ${worst.timing}` : ''}`;
    if (list.some(needsDisclaimer)) {
      const risky = list.find(needsDisclaimer)!;
      put({
        id: `modify:${key}`,
        kind: 'modify',
        title: 'Modify or rest the aggravating movement',
        body: `${place(risky)} ${KIND_WORD[risky.kind]} is flagged. Modify the movement that aggravates it, lock it out of today's session, or rest it. ${NOT_DIAGNOSE}`,
        basedOn: `${place(risky)}: ${titleCase(KIND_WORD[risky.kind])} ${risky.severity}/10${risky.sharp ? ', sharp' : ''}${risky.joint ? ', joint' : ''}`,
        region: key,
        disclaimer: CLINICIAN_DISCLAIMER,
        priority: 1,
      });
    } else if (worst.severity >= 4) {
      put(
        world === 'strength'
          ? { id: `flip:${key}`, kind: 'flip', title: 'Flip the heavy lift 24-48 hours', body: `Move today's lift out by a day or two to let the ${key} settle.`, basedOn: based, region: key, priority: 3 }
          : { id: `swap-indoor:${key}`, kind: 'swap-indoor', title: 'Swap for an easy Zone 2 ride', body: `Trade the impact run for an easy Zone 2 Peloton ride while the ${key} settles.`, basedOn: based, region: key, priority: 3 },
      );
    } else if (worst.severity >= 1) {
      put({ id: `warmup:${key}`, kind: 'warmup', title: 'Keep the plan, add a warm-up', body: `Keep today's session and add 5 minutes of ${PREHAB[key] ?? key} mobility first.`, basedOn: based, region: key, priority: 5 });
    }
  }

  // Recurrence: the same region at least twice in 14 days -> -25% deload plus a prehab tip.
  const counts = new Map<string, DatedOnset[]>();
  for (const o of recent14) counts.set(regionKey(o.region), [...(counts.get(regionKey(o.region)) ?? []), o]);
  for (const [key, list] of counts) {
    if (list.length < 2) continue;
    const latest = list.reduce((a, b) => (b.date > a.date ? b : a));
    const marker = list.find((o) => typeof o.marker === 'number');
    const where = marker ? `, around ${unitOf(marker)} ${marker.marker}` : '';
    put({
      id: `deload-prehab:${key}`,
      kind: 'deload-prehab',
      title: 'Lighten the next few days and add prehab',
      body: `${place(latest)} ${KIND_WORD[latest.kind]} showed up ${list.length} times in the last 14 days${where}. Cut volume by about 25% and add 5 minutes of ${PREHAB[key] ?? key} prehab before sessions?`,
      basedOn: `${list.length} entries for ${key} since ${addDays(ctx.today, -13)}`,
      region: key,
      priority: 2,
    });
  }

  // Soreness at 4 or more on 3+ distinct recent days.
  const sore = new Map<string, Set<string>>();
  for (const o of onsets) {
    if (o.kind === 'soreness' && o.severity >= 4 && o.date <= ctx.today && daysBetween(o.date, ctx.today) <= 4) sore.set(regionKey(o.region), (sore.get(regionKey(o.region)) ?? new Set()).add(o.date));
  }
  for (const [key, set] of sore) {
    if (set.size >= 3) put({ id: `deload-prehab:${key}`, kind: 'deload-prehab', title: 'Take an unscheduled lighter stretch', body: `${titleCase(key)} soreness has been 4 or higher for ${set.size} days. Cut volume by about 25% and add 5 minutes of ${PREHAB[key] ?? key} prehab?`, basedOn: `${set.size} days of soreness 4+ in the last 5 days`, region: key, priority: 2 });
  }

  if (typeof ctx.acwr === 'number' && ctx.acwr > ACWR_HIGH) {
    put(
      world === 'strength'
        ? { id: 'flip:load', kind: 'flip', title: 'Flip the heavy lift 24-48 hours', body: 'Your recent load is high. Moving the lift a day or two keeps the week intact.', basedOn: `Training load ratio ${ctx.acwr.toFixed(2)} (28-day)`, priority: 3 }
        : { id: 'swap-indoor:load', kind: 'swap-indoor', title: 'Swap for an easy Zone 2 ride', body: 'Your recent load is high. An easy Zone 2 ride keeps the week intact.', basedOn: `Training load ratio ${ctx.acwr.toFixed(2)} (28-day)`, priority: 3 },
    );
  }

  return [...out.values()].sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : 1));
}

/** Readiness line for the Today card, derived from the open proposals. Amber with an icon, never red. */
export function readinessStatus(proposals: readonly Proposal[]): ReadinessStatus {
  if (proposals.some((p) => p.kind === 'modify')) return 'Consider modifying';
  if (proposals.some((p) => p.kind !== 'warmup')) return 'Take it easy';
  return 'Good to go';
}
