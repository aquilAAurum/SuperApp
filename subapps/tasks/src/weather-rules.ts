// Pure weather maintenance rules (SA-2026-018, HD-9, T-112). No DOM, no network, no clock, no SDK:
// callers pass `today` and the synced `core_forecast` / `tasks_weather_state` / `tasks_items` rows, and
// get back calm 1-tap proposals. Nothing is ever inserted automatically, and no raw NWS text is rendered:
// storm titles come from fixed strings and a fixed event allowlist.
import {
  addDays,
  diffDays,
  parseYmd,
  sanitizeText,
  thisWeekend,
  DAY_RE,
  type ForecastDay,
  type HomeAsset,
  type HomeTask,
  type WeatherAlertSummary,
  type WeatherProposal,
  type WeatherRuleId,
  type WeatherStateRow,
  type Ymd,
} from './model.ts';
import { targetDay } from './engine.ts';

const KEY_MAX = 120;
const HOUR_MS = 3600_000;

export const WINTERIZE_TITLE = 'Winterize exterior spigots & hoses';
export const DEEP_FREEZE_TITLE = 'Check exposed pipes & open under-sink cabinets';
export const PRE_STORM_TITLE = 'Pre-storm check: secure patio items & charge backups';
export const POST_STORM_TITLE = 'Post-storm check: sump pump, roof & yard';

/** Storm events that earn a prep tip. Only these fixed labels are ever shown, never the alert's own text. */
const PRE_STORM_EVENTS = ['High Wind', 'Winter Storm', 'Blizzard', "Nor'easter", 'Hurricane', 'Tropical Storm', 'Ice Storm', 'Severe Thunderstorm', 'Flood Warning', 'Coastal Flood'] as const;
const POST_STORM_EVENTS = ['High Wind', 'Hail', 'Severe', 'Hurricane', 'Winter Storm'] as const;

const clampKey = (k: string): string => k.slice(0, KEY_MAX);
const isLive = (t: HomeTask): boolean => t.status === 'open' || t.status === 'scheduled';

// ---- inputs ----------------------------------------------------------------------------------------

export interface WeatherRulesInput {
  today: Ymd;
  /** Epoch ms of "now", used only to age ended alerts. Defaults to noon UTC on `today`. */
  nowMs?: number;
  forecast: readonly ForecastDay[];
  alerts?: readonly WeatherAlertSummary[];
  tasks?: readonly HomeTask[];
  assets?: readonly HomeAsset[];
  state?: readonly WeatherStateRow[];
  /** Free calendar minutes per day; when given, flips avoid days that cannot fit the task. */
  freeMinByDay?: Readonly<Record<Ymd, number>>;
  /** The owner's quiet hours are in force right now: only warnings may interrupt. */
  quiet?: boolean;
}

// ---- helpers ---------------------------------------------------------------------------------------

/** Whether `minutes` (since local midnight) falls in [start, end), wrapping past midnight. */
export function isQuietHours(minutes: number, start = '22:00', end = '07:00'): boolean {
  const toMin = (s: string, d: number): number => {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);
    return m ? Number(m[1]) * 60 + Number(m[2]) : d;
  };
  const a = toMin(start, 22 * 60);
  const b = toMin(end, 7 * 60);
  if (a === b) return false;
  return a < b ? minutes >= a && minutes < b : minutes >= a || minutes < b;
}

/** Per-rule Eye-Icon toggle: a `rule:<id>` row with status `suppressed` hides that rule. Default is on. */
export function isRuleEnabled(ruleId: WeatherRuleId, stateRows: readonly WeatherStateRow[] | undefined): boolean {
  const key = `rule:${ruleId}`;
  let on = true;
  for (const r of stateRows ?? []) if (r.key === key) on = r.status !== 'suppressed';
  return on;
}

function isDismissed(key: string, state: readonly WeatherStateRow[] | undefined): boolean {
  return (state ?? []).some((r) => r.key === key && r.status === 'dismissed');
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

// ---- extractForecast -------------------------------------------------------------------------------

interface CoreForecastRow {
  date?: string;
  daily?: unknown;
  alerts?: unknown;
  slots?: unknown;
}

function dayFromSlots(date: Ymd, slots: unknown): ForecastDay | null {
  if (!Array.isArray(slots) || slots.length === 0) return null;
  let hi: number | null = null;
  let lo: number | null = null;
  let pop = 0;
  let qpf = 0;
  for (const s of slots as Record<string, unknown>[]) {
    if (!s || typeof s !== 'object') continue;
    const t = num(s.temp);
    if (t !== undefined) {
      hi = hi === null ? t : Math.max(hi, t);
      lo = lo === null ? t : Math.min(lo, t);
    }
    pop = Math.max(pop, num(s.pop) ?? 0);
    qpf += num(s.qpf) ?? 0;
  }
  return { date, hi, lo, pop, qpf: Math.round(qpf * 100) / 100 };
}

function cleanAlert(a: unknown): WeatherAlertSummary | null {
  if (!a || typeof a !== 'object') return null;
  const r = a as Record<string, unknown>;
  const cap_id = sanitizeText(r.cap_id, { max: 200 });
  if (!cap_id) return null;
  const out: WeatherAlertSummary = {
    cap_id,
    event: sanitizeText(r.event, { max: 120 }),
    kind: sanitizeText(r.kind, { max: 20 }),
    active: r.active !== false,
  };
  const severity = sanitizeText(r.severity, { max: 20 });
  const onset = sanitizeText(r.onset, { max: 40 });
  const ends = sanitizeText(r.ends, { max: 40 });
  if (severity) out.severity = severity;
  if (onset) out.onset = onset;
  if (ends) out.ends = ends;
  return out;
}

/**
 * Reads `daily` + `alerts` from synced `core_forecast` rows. A day missing from every `daily` array is
 * derived from that row's 15-min `slots` (hi / lo / max pop / total qpf). The server's daily rows call
 * rainfall `rain`; it is read as `qpf` here.
 */
export function extractForecast(rows: readonly CoreForecastRow[] | null | undefined): { days: ForecastDay[]; alerts: WeatherAlertSummary[] } {
  const byDate = new Map<Ymd, ForecastDay>();
  const alertsById = new Map<string, WeatherAlertSummary>();
  for (const row of rows ?? []) {
    if (!row || typeof row !== 'object') continue;
    if (Array.isArray(row.daily)) {
      for (const d of row.daily as Record<string, unknown>[]) {
        const date = typeof d?.date === 'string' ? d.date : '';
        if (!DAY_RE.test(date) || !parseYmd(date)) continue;
        byDate.set(date, { date, hi: num(d.hi) ?? null, lo: num(d.lo) ?? null, pop: num(d.pop) ?? 0, qpf: num(d.qpf) ?? num(d.rain) ?? 0 });
      }
    }
    if (Array.isArray(row.alerts)) {
      for (const a of row.alerts) {
        const c = cleanAlert(a);
        if (!c) continue;
        const prev = alertsById.get(c.cap_id);
        // An active copy of an alert never gets masked by a stale ended copy from another row.
        if (!prev || c.active || !prev.active) alertsById.set(c.cap_id, c);
      }
    }
  }
  for (const row of rows ?? []) {
    const date = row?.date;
    if (typeof date !== 'string' || !DAY_RE.test(date) || byDate.has(date)) continue;
    const d = dayFromSlots(date, row.slots);
    if (d) byDate.set(date, d);
  }
  return { days: [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1)), alerts: [...alertsById.values()] };
}

// ---- rule 1: Dry-Window Flip -----------------------------------------------------------------------

const isWet = (d: ForecastDay): boolean => (d.pop ?? 0) >= 50 || (d.qpf ?? 0) >= 0.25;
const isDry = (d: ForecastDay): boolean => (d.pop ?? 0) < 30 && (d.qpf ?? 0) < 0.1;

function plannedDay(t: HomeTask, today: Ymd): Ymd | null {
  const d = targetDay(t, today);
  if (d) return d;
  if (t.soft_window === 'this_weekend') return thisWeekend(today);
  return null;
}

function dryFlips(input: WeatherRulesInput, byDate: Map<Ymd, ForecastDay>): WeatherProposal[] {
  const { today } = input;
  const out: WeatherProposal[] = [];
  const horizon = addDays(today, 6);
  for (const t of input.tasks ?? []) {
    if (t.status !== 'open' || t.needs_dry !== true) continue;
    const from = plannedDay(t, today);
    if (!from || from < today || from > horizon) continue;
    const fromDay = byDate.get(from);
    if (!fromDay || !isWet(fromDay)) continue;
    const dismissKey = clampKey(`dry_flip:${t.id}:${from}`);
    if (isDismissed(dismissKey, input.state)) continue;
    const need = t.estimated_min ?? 0;
    // Ranking: closest day first, then more free calendar time, then the earlier day (Friday before a wet Saturday).
    let best: { day: Ymd; dist: number; free: number } | null = null;
    for (const off of [-2, -1, 1, 2]) {
      const cand = addDays(from, off);
      const f = byDate.get(cand);
      if (!f || cand < today || cand > horizon || !isDry(f)) continue;
      if (t.hard_due_on && DAY_RE.test(t.hard_due_on) && cand > t.hard_due_on) continue;
      const free = input.freeMinByDay?.[cand];
      if (free !== undefined && free < need) continue;
      const c = { day: cand, dist: Math.abs(off), free: free ?? 0 };
      if (!best || c.dist < best.dist || (c.dist === best.dist && (c.free > best.free || (c.free === best.free && c.day < best.day)))) best = c;
    }
    if (!best) continue;
    out.push({
      rule: 'dry_flip',
      id: dismissKey,
      dismissKey,
      action: 'flip',
      title: `Rain is likely ${diffDays(today, from) === 0 ? 'today' : 'that day'}: move "${sanitizeText(t.title, { max: 80 })}" to a drier day`,
      taskId: t.id,
      fromDay: from,
      toDay: best.day,
    });
  }
  return out;
}

// ---- rule 2: First-Freeze and Deep-Freeze guard ----------------------------------------------------

function freezeProposals(input: WeatherRulesInput, upcoming: readonly ForecastDay[]): WeatherProposal[] {
  const { today } = input;
  const out: WeatherProposal[] = [];
  const month = Number(today.slice(5, 7));
  const year = Number(today.slice(0, 4));
  const liveTitles = (input.tasks ?? []).filter(isLive).map((t) => t.title.toLowerCase());

  const firstFreeze = upcoming.find((d) => typeof d.lo === 'number' && d.lo <= 32);
  if (firstFreeze && month >= 10 && month <= 12) {
    const winterized = (input.state ?? []).some((r) => r.key === 'winterized' && r.season_year === year && r.status === 'suppressed');
    const already = liveTitles.some((t) => t.includes('winteriz'));
    const dismissKey = clampKey(`first_freeze:${year}`);
    if (!winterized && !already && !isDismissed(dismissKey, input.state)) {
      out.push({
        rule: 'freeze',
        id: dismissKey,
        dismissKey,
        action: 'add',
        title: WINTERIZE_TITLE,
        detail: `First freeze expected ${firstFreeze.date}`,
        kind: 'pm',
        criticality: 'protect',
        hard_due_on: firstFreeze.date,
        suppressKey: 'winterized',
        seasonYear: year,
      });
    }
  }

  const winterMonth = month >= 11 || month <= 3;
  const deep = upcoming.find((d) => typeof d.lo === 'number' && d.lo <= 15);
  if (deep && winterMonth) {
    const dismissKey = clampKey(`deep_freeze:${deep.date}`);
    if (!isDismissed(dismissKey, input.state) && !liveTitles.includes(DEEP_FREEZE_TITLE.toLowerCase())) {
      out.push({
        rule: 'freeze',
        id: dismissKey,
        dismissKey,
        action: 'add',
        title: DEEP_FREEZE_TITLE,
        detail: `Deep freeze expected ${deep.date}`,
        kind: 'task',
        criticality: 'protect',
        hard_due_on: deep.date,
      });
    }
  }
  return out;
}

// ---- rules 3 and 4: storms -------------------------------------------------------------------------

/** The allowlist label an event belongs to, or null. Matching is case-insensitive on the event name only. */
function matchEvent(event: string, list: readonly string[]): string | null {
  const e = event.toLowerCase();
  for (const label of list) {
    if (e.includes(label.toLowerCase())) return label;
  }
  return null;
}

function preStorm(input: WeatherRulesInput): WeatherProposal[] {
  const out: WeatherProposal[] = [];
  const seen = new Set<string>();
  for (const a of input.alerts ?? []) {
    if (a.active !== true || !a.cap_id || seen.has(a.cap_id)) continue;
    const label = matchEvent(a.event ?? '', PRE_STORM_EVENTS);
    if (!label) continue;
    seen.add(a.cap_id);
    if (input.quiet && a.kind !== 'warning') continue;
    const dismissKey = clampKey(`storm:${a.cap_id}`);
    if (isDismissed(dismissKey, input.state)) continue;
    out.push({ rule: 'pre_storm', id: dismissKey, dismissKey, action: 'add', title: PRE_STORM_TITLE, detail: label, kind: 'task', criticality: 'protect', capId: a.cap_id });
  }
  return out;
}

function stormAsset(assets: readonly HomeAsset[] | undefined): string | undefined {
  const list = assets ?? [];
  return (list.find((a) => /sump/i.test(a.name)) ?? list.find((a) => a.category === 'exterior'))?.id;
}

function postStorm(input: WeatherRulesInput, nowMs: number): WeatherProposal[] {
  const out: WeatherProposal[] = [];
  const assetId = stormAsset(input.assets);
  const seen = new Set<string>();
  for (const a of input.alerts ?? []) {
    if (a.active !== false || !a.cap_id || seen.has(a.cap_id)) continue;
    const label = matchEvent(a.event ?? '', POST_STORM_EVENTS);
    const ended = Date.parse(a.ends ?? '');
    if (!label || !Number.isFinite(ended) || ended > nowMs || nowMs - ended > 24 * HOUR_MS) continue;
    seen.add(a.cap_id);
    const dismissKey = clampKey(`post_storm:${a.cap_id}`);
    if (isDismissed(dismissKey, input.state)) continue;
    out.push({ rule: 'post_storm', id: dismissKey, dismissKey, action: 'add', title: POST_STORM_TITLE, detail: label, kind: 'task', criticality: 'protect', capId: a.cap_id, ...(assetId ? { assetId } : {}) });
  }
  const yesterday = addDays(input.today, -1);
  for (const d of input.forecast) {
    if ((d.date !== yesterday && d.date !== input.today) || (d.qpf ?? 0) < 2.0) continue;
    const dismissKey = clampKey(`heavy_rain:${d.date}`);
    if (isDismissed(dismissKey, input.state)) continue;
    out.push({ rule: 'post_storm', id: dismissKey, dismissKey, action: 'add', title: POST_STORM_TITLE, detail: 'Heavy rain', kind: 'task', criticality: 'protect', ...(assetId ? { assetId } : {}) });
  }
  return out;
}

// ---- entry point -----------------------------------------------------------------------------------

/** All weather proposals for `input`, in rule order. Pure and deterministic. */
export function evaluateWeatherProposals(input: WeatherRulesInput): WeatherProposal[] {
  if (!parseYmd(input.today)) return [];
  const nowMs = input.nowMs ?? Date.parse(`${input.today}T12:00:00Z`);
  const byDate = new Map<Ymd, ForecastDay>();
  for (const d of input.forecast) if (DAY_RE.test(d.date)) byDate.set(d.date, d);
  const horizon = addDays(input.today, 6);
  const upcoming = [...byDate.values()].filter((d) => d.date >= input.today && d.date <= horizon).sort((a, b) => (a.date < b.date ? -1 : 1));
  const on = (id: WeatherRuleId): boolean => isRuleEnabled(id, input.state);
  return [
    ...(on('dry_flip') ? dryFlips(input, byDate) : []),
    ...(on('freeze') ? freezeProposals(input, upcoming) : []),
    ...(on('pre_storm') ? preStorm(input) : []),
    ...(on('post_storm') ? postStorm(input, nowMs) : []),
  ];
}
