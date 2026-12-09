// Flexible Day-Flipping, Goal-Horizon Impact and Weather swaps (SA-2026-012 §3.4, ST-3, ST-11).
// Pure and deterministic: no DOM, no clock (callers pass dates), no SDK. Every impact figure is an estimate
// and is worded calmly: no overdue, missed or failed language anywhere (D03 §0.3).

import { addDays, weekStartOf } from './acwr.ts';
import type { RunType } from './endurance.ts';

export type World = 'strength' | 'endurance';

export interface PlannedSession {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  world: World;
  name: string;
  /** Planned minutes; drives the share of the week this session carries. */
  minutes: number;
  miles?: number;
  /** Quick-Log template for endurance sessions. */
  runType?: RunType;
  /** Strength template id. */
  templateId?: string;
  outdoor?: boolean;
  /** Local start hour (0-23), when known. */
  hour?: number;
  status?: 'planned' | 'logged' | 'skipped';
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const dayName = (ymd: string): string => DAY_NAMES[new Date(`${ymd}T00:00:00Z`).getUTCDay()]!;

/** A default base-building week (Mon-Sun) for the Boston 2028 plan; two rest days, long run on Saturday. */
export function defaultWeekPlan(weekStart: string): PlannedSession[] {
  const mk = (offset: number, rest: Omit<PlannedSession, 'id' | 'date'>): PlannedSession => {
    const date = addDays(weekStart, offset);
    return { id: `${date}:${rest.world}:${rest.runType ?? rest.templateId ?? 'x'}`, date, status: 'planned', ...rest };
  };
  return [
    mk(0, { world: 'strength', name: 'Lower Body & Posterior Chain', minutes: 45, templateId: 'lower-posterior' }),
    mk(1, { world: 'endurance', name: 'Easy Run', minutes: 40, miles: 4, runType: 'easy', outdoor: true, hour: 17 }),
    mk(2, { world: 'strength', name: 'Upper Push/Pull', minutes: 40, templateId: 'upper-push-pull' }),
    mk(3, { world: 'endurance', name: 'Tempo / Threshold', minutes: 50, miles: 5, runType: 'tempo', outdoor: true, hour: 17 }),
    mk(5, { world: 'endurance', name: 'Long Run', minutes: 120, miles: 12, runType: 'long', outdoor: true, hour: 8 }),
    mk(6, { world: 'strength', name: "Runner's Core & Single-Leg Stability", minutes: 35, templateId: 'core-single-leg' }),
  ];
}

export const sessionsOn = (plan: readonly PlannedSession[], date: string): PlannedSession[] => plan.filter((s) => s.date === date && s.status !== 'skipped');

/** Dates in the session's week (today onward, other than the session's own) with nothing planned. */
export function restDaysInWeek(plan: readonly PlannedSession[], session: PlannedSession, today: string): string[] {
  const start = weekStartOf(session.date);
  const out: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i);
    if (d >= today && d !== session.date && sessionsOn(plan, d).length === 0) out.push(d);
  }
  return out;
}

/** Why `Flip to Tomorrow` is unavailable, or null when it is fine. */
export function flipBlockedReason(plan: readonly PlannedSession[], session: PlannedSession): string | null {
  const next = sessionsOn(plan, addDays(session.date, 1));
  const same = next.find((s) => s.world === session.world && s.runType === session.runType && s.runType === 'long');
  return same ? 'Tomorrow is also a long run' : null;
}

/** Moves a session to `to`; any session already on `to` takes its original day (a true flip). Returns a new plan. */
export function moveSession(plan: readonly PlannedSession[], id: string, to: string): PlannedSession[] {
  const moving = plan.find((s) => s.id === id);
  if (!moving || moving.date === to) return plan.map((s) => ({ ...s }));
  const from = moving.date;
  return plan.map((s) => {
    if (s.id === id) return { ...s, date: to };
    if (s.date === to && s.status !== 'skipped') return { ...s, date: from };
    return { ...s };
  });
}

export const setStatus = (plan: readonly PlannedSession[], id: string, status: NonNullable<PlannedSession['status']>): PlannedSession[] => plan.map((s) => (s.id === id ? { ...s, status } : { ...s }));

// ---------------------------------------------------------------- goal-horizon impact

export type ImpactAction = { type: 'flip' | 'swap' | 'pick'; to: string } | { type: 'skip' };

export interface ImpactContext {
  today: string;
  /** Days of logged history behind the estimate; under 14 gives "not enough history". */
  historyDays: number;
  /** Planned minutes for the whole week (defaults to 300). */
  weeklyPlannedMinutes?: number;
  /** Smoothed weight trend in kg per week (negative = losing). Null/absent when unknown. */
  weightRateKgPerWeek?: number | null;
  currentWeightKg?: number | null;
  goalWeightKg?: number | null;
}

export interface GoalImpact {
  /** True for a same-week move: weekly volume preserved. */
  sameWeek: boolean;
  /** Aerobic build pace shift in days; null when there is not enough history. */
  paceDays: number | null;
  /** Strength block shift in days (strength skips only). */
  strengthDays: number | null;
  /** Goal weight shift in weeks; null when no weight trend or goal. */
  weightWeeks: number | null;
  text: string;
  /** Two-column mini table rows when both deltas exist. */
  rows: { label: string; value: string }[] | null;
}

export const MIN_HISTORY_DAYS = 14;
/** Skipping all of a week's volume slips about two weeks of build (the 10 percent cap makes re-ramping slow). */
export const PACE_DAYS_PER_WEEK_OF_VOLUME = 14;
const KCAL_PER_KG = 7700;
const KCAL_PER_MIN: Record<World, number> = { endurance: 10, strength: 5 };

const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;
const roundHalf = (x: number): number => Math.round(x * 2) / 2;

function skipDeltas(session: PlannedSession, ctx: ImpactContext): { paceDays: number; weightWeeks: number | null } {
  const weekly = Math.max(60, ctx.weeklyPlannedMinutes ?? 300);
  const fraction = Math.min(1, Math.max(0, session.minutes) / weekly);
  const paceDays = Math.max(1, Math.round(fraction * PACE_DAYS_PER_WEEK_OF_VOLUME));
  const rate = ctx.weightRateKgPerWeek;
  const losing = typeof rate === 'number' && rate < -0.05 && (ctx.goalWeightKg === null || ctx.goalWeightKg === undefined || ctx.currentWeightKg === null || ctx.currentWeightKg === undefined || ctx.currentWeightKg > ctx.goalWeightKg);
  if (!losing) return { paceDays, weightWeeks: null };
  const kg = (session.minutes * KCAL_PER_MIN[session.world]) / KCAL_PER_KG;
  const weeks = Math.max(0.5, roundHalf(kg / Math.abs(rate as number)));
  return { paceDays, weightWeeks: weeks };
}

/**
 * Impact of moving or skipping a session on Boston 2028 (ST-11). Moving within the same Monday-Sunday week
 * is exactly 0 days. Skipping is a transparent deterministic estimate: pace days from the session's share of
 * weekly volume, goal-weight weeks from its energy against the smoothed weight trend.
 */
export function goalImpact(action: ImpactAction, session: PlannedSession, ctx: ImpactContext): GoalImpact {
  const none = { paceDays: null, strengthDays: null, weightWeeks: null, rows: null } as const;
  if (action.type !== 'skip') {
    if (weekStartOf(action.to) === weekStartOf(session.date)) {
      return { ...none, sameWeek: true, paceDays: 0, text: '0 days impact on Boston 2028. Weekly volume preserved. (Estimate)' };
    }
    if (ctx.historyDays < MIN_HISTORY_DAYS) {
      return { ...none, sameWeek: false, text: 'Not enough history for an estimate yet. Moving it within this week keeps your week intact.' };
    }
    const d = skipDeltas(session, ctx);
    const days = Math.max(1, Math.round(d.paceDays / 2));
    return { ...none, sameWeek: false, paceDays: days, text: `Estimate: moving it to another week shifts aerobic build pace about ${plural(days, 'day')}.` };
  }
  if (ctx.historyDays < MIN_HISTORY_DAYS) {
    return { ...none, sameWeek: false, text: 'Not enough history for an estimate yet. Moving it to another day keeps your week intact.' };
  }
  if (session.world === 'strength') {
    return { ...none, sameWeek: false, strengthDays: 2, paceDays: 0, text: 'Estimate: strength block shifts about +2 days. Running pace goal unaffected.' };
  }
  const d = skipDeltas(session, ctx);
  if (d.weightWeeks === null) {
    const lo = Math.max(1, d.paceDays - 1);
    return { ...none, sameWeek: false, paceDays: d.paceDays, text: `Estimate: about +${lo}-${d.paceDays + 1} days on aerobic build pace.` };
  }
  return {
    ...none,
    sameWeek: false,
    paceDays: d.paceDays,
    weightWeeks: d.weightWeeks,
    text: `Estimate: about +${d.paceDays} days on aerobic build pace and +${d.weightWeeks} ${d.weightWeeks === 1 ? 'week' : 'weeks'} on goal weight pace if intake stays unchanged.`,
    rows: [
      { label: 'Pace', value: `about +${plural(d.paceDays, 'day')}` },
      { label: 'Goal weight', value: `about +${d.weightWeeks} ${d.weightWeeks === 1 ? 'week' : 'weeks'}` },
    ],
  };
}

/** Plain-language form read before activation (aria-describedby on the button). */
export const spokenImpact = (label: string, impact: GoalImpact): string => `${label}. ${impact.text}`;

// ---------------------------------------------------------------- weather outdoor -> indoor swap

export interface ForecastSlot {
  /** Local `YYYY-MM-DDTHH:MM`. */
  at: string;
  precip_pct: number;
  temp_f: number;
  /** Free text such as `rain`, `thunderstorm`, `freezing rain`, `clear`. */
  condition?: string;
}

export interface Forecast {
  /** ISO instant the forecast was fetched; older than 3 h hides the card. */
  fetched_at?: string;
  slots: ForecastSlot[];
}

export interface WeatherSwap {
  kind: 'weather-swap';
  title: 'Weather';
  body: string;
  /** The exact forecast slot used. */
  basedOn: string;
  reason: 'rain' | 'storm' | 'ice' | 'cold' | 'heat';
  replacement: { label: string; sport: 'bike' | 'run'; template: RunType; minutes: number; indoor: true };
  impactText: string;
}

/**
 * `core_forecast` records (`{ date, issued_at, slots: [{ t, temp, pop, type }] }`) -> one Forecast.
 * Malformed slots are dropped; the newest `issued_at` is the fetch time. Null when nothing usable remains.
 */
export function forecastFromRecords(records: readonly unknown[]): Forecast | null {
  const slots: ForecastSlot[] = [];
  let fetched = '';
  for (const r of records) {
    if (!r || typeof r !== 'object') continue;
    const rec = r as { issued_at?: unknown; slots?: unknown };
    if (typeof rec.issued_at === 'string' && Date.parse(rec.issued_at) > Date.parse(fetched || '1970-01-01')) fetched = rec.issued_at;
    if (!Array.isArray(rec.slots)) continue;
    for (const s of rec.slots as { t?: unknown; temp?: unknown; pop?: unknown; type?: unknown }[]) {
      if (typeof s?.t !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s.t) || typeof s.temp !== 'number' || typeof s.pop !== 'number') continue;
      slots.push({ at: s.t.slice(0, 16), precip_pct: s.pop, temp_f: s.temp, condition: typeof s.type === 'string' ? s.type.slice(0, 40) : undefined });
    }
  }
  return slots.length ? { ...(fetched ? { fetched_at: fetched } : {}), slots } : null;
}

export const WEATHER_MAX_AGE_H = 3;
export const RAIN_PCT = 50;
const STORM = /storm|thunder|lightning|hail/i;
const ICE = /\bice\b|icy|freezing|sleet|snow|blizzard/i;

const hour12 = (at: string): string => {
  const h = Number(at.slice(11, 13));
  return `${h % 12 === 0 ? 12 : h % 12} ${h >= 12 ? 'PM' : 'AM'}`;
};

function slotReason(s: ForecastSlot): WeatherSwap['reason'] | null {
  const c = s.condition ?? '';
  if (STORM.test(c)) return 'storm';
  if (ICE.test(c) || (s.temp_f <= 32 && s.precip_pct >= 30)) return 'ice';
  if (s.precip_pct >= RAIN_PCT) return 'rain';
  if (s.temp_f <= 15) return 'cold';
  if (s.temp_f >= 95) return 'heat';
  return null;
}
const SEVERITY: Record<WeatherSwap['reason'], number> = { storm: 5, ice: 4, rain: 3, cold: 2, heat: 2 };
const REASON_WORD: Record<WeatherSwap['reason'], string> = { storm: 'Storms', ice: 'Ice', rain: 'Rain', cold: 'Extreme cold', heat: 'Extreme heat' };

/**
 * A calm 1-tap outdoor -> indoor swap proposal when an outdoor run or ride meets rain >= 50 percent, storms,
 * ice or extreme temperatures. Null for indoor sessions, a missing or stale forecast (> 3 h), or a clear day.
 * The replacement preserves the intended load, so the impact is 0 days.
 */
export function weatherSwapProposal(session: PlannedSession, forecast: Forecast | null | undefined, opts: { now?: string; enabled?: boolean } = {}): WeatherSwap | null {
  if (opts.enabled === false || !forecast || !Array.isArray(forecast.slots) || !session.outdoor || session.world !== 'endurance') return null;
  if (opts.now && forecast.fetched_at) {
    const age = (Date.parse(opts.now) - Date.parse(forecast.fetched_at)) / 3_600_000;
    if (!isFinite(age) || age > WEATHER_MAX_AGE_H) return null;
  }
  const day = forecast.slots.filter((s) => typeof s.at === 'string' && s.at.slice(0, 10) === session.date);
  const near = typeof session.hour === 'number' ? day.filter((s) => Math.abs(Number(s.at.slice(11, 13)) - session.hour!) <= 2) : day.filter((s) => Number(s.at.slice(11, 13)) >= 5 && Number(s.at.slice(11, 13)) <= 21);
  let worst: { slot: ForecastSlot; reason: WeatherSwap['reason'] } | null = null;
  for (const s of near) {
    const reason = slotReason(s);
    if (reason && (!worst || SEVERITY[reason] > SEVERITY[worst.reason] || (SEVERITY[reason] === SEVERITY[worst.reason] && s.precip_pct > worst.slot.precip_pct))) worst = { slot: s, reason };
  }
  if (!worst) return null;
  const { slot, reason } = worst;
  const minutes = Math.min(90, Math.max(20, Math.round(session.minutes)));
  const longRun = session.runType === 'long' && session.minutes > 90;
  const replacement: WeatherSwap['replacement'] = longRun
    ? { label: `${session.minutes} min treadmill run, same effort`, sport: 'run', template: session.runType ?? 'long', minutes: session.minutes, indoor: true }
    : { label: `${minutes} min Peloton Zone 2 ride`, sport: 'bike', template: 'peloton-pz', minutes, indoor: true };
  const forecastText = `${REASON_WORD[reason]}${reason === 'rain' ? ` ${slot.precip_pct}%` : ''} and ${Math.round(slot.temp_f)} F at ${hour12(slot.at)}`;
  return {
    kind: 'weather-swap',
    title: 'Weather',
    body: `${forecastText}. Swap ${session.name} for a ${replacement.label}?`,
    basedOn: `Forecast ${hour12(slot.at)}: ${slot.condition ?? 'conditions'}, ${slot.precip_pct}% precipitation, ${Math.round(slot.temp_f)} F`,
    reason,
    replacement,
    impactText: '0 days impact on Boston 2028. Weekly volume preserved. (Estimate)',
  };
}

/** Neutral chip text for a moved session. */
export const movedLabel = (to: string): string => `Moved to ${dayName(to)}`;
