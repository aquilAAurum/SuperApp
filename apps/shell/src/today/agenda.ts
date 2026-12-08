/**
 * Today home logic (SA-2026-009). Pure functions over core_agenda items: no DOM, no clock of its
 * own (callers pass `now`), so every rule here is unit-tested.
 */
import { totalMinutes } from './leave.ts';

export type AgendaKind = 'event' | 'task' | 'reminder' | 'focus' | 'date';
/** ADR-013 #1: whose commitment an item is (self-tagged). Empty means `you`. */
export type AgendaCategory = 'you' | 'partner' | 'kid1' | 'kid2' | 'family' | 'fyi';
export type Commitment = 'hard' | 'fyi';

export interface AgendaItem {
  id: string;
  kind: AgendaKind;
  title: string;
  /** `YYYY-MM-DD` (all-day) or `YYYY-MM-DDTHH:MM[...]` local time. */
  start: string;
  end?: string | null;
  all_day?: boolean;
  status?: 'open' | 'done' | 'skipped' | '';
  priority?: number;
  source_app: string;
  deep_link?: string | null;
  person?: string | null;
  notes?: string | null;
  /** Where it is (Navigate button only). Phone-calendar items hold it in memory; it is never in the snapshot or a notification (ADR-020 #10). */
  location?: string | null;
  category?: AgendaCategory | '' | null;
  /** Phone-calendar items only (CA-9/CA-10): extra categories / contact ids the owner added, kept in the local calendar settings. */
  categories?: AgendaCategory[];
  people?: string[];
  commitment?: Commitment | '' | null;
  deleted?: boolean;
  version?: number;
}

export const CATEGORIES: readonly { value: AgendaCategory; label: string }[] = [
  { value: 'you', label: 'You' },
  { value: 'partner', label: 'Partner' },
  { value: 'kid1', label: 'Kid 1' },
  { value: 'kid2', label: 'Kid 2' },
  { value: 'family', label: 'Family' },
  { value: 'fyi', label: 'FYI' },
];

export const categoryOf = (i: AgendaItem): AgendaCategory => (i.category ? i.category : 'you');

/**
 * CA-9/CA-10: extra categories and attendee ids ride in a hidden `notes` tag, `⟦x cat:partner,kid1 ppl:<id>,<id>⟧`,
 * so the synced core_agenda schema is unchanged. `category` stays the primary; `person` the first attendee.
 */
const EXTRAS_RE = /⟦x(?: cat:([a-z0-9,]*))?(?: ppl:([a-z0-9,]*))?⟧/;
const CAT_IDS = new Set<string>(['you', 'partner', 'kid1', 'kid2', 'family', 'fyi']);
export const MAX_EXTRA_PEOPLE = 12;

export function extrasOf(i: Pick<AgendaItem, 'notes'>): { categories: AgendaCategory[]; people: string[] } {
  const m = EXTRAS_RE.exec(i.notes ?? '');
  const split = (s: string | undefined) => (s ? s.split(',').filter(Boolean) : []);
  return {
    categories: split(m?.[1]).filter((c): c is AgendaCategory => CAT_IDS.has(c)),
    people: split(m?.[2]).filter((p) => /^[a-z0-9]{15}$/.test(p)).slice(0, MAX_EXTRA_PEOPLE),
  };
}

/** `notes` text with the hidden tag replaced (or removed when there is nothing to store). */
export function withExtras(notes: string | null | undefined, categories: readonly AgendaCategory[], people: readonly string[]): string {
  const base = (notes ?? '').replace(EXTRAS_RE, '').trim();
  const cat = categories.filter((c) => CAT_IDS.has(c));
  const ppl = people.filter((p) => /^[a-z0-9]{15}$/.test(p)).slice(0, MAX_EXTRA_PEOPLE);
  if (!cat.length && !ppl.length) return base;
  const tag = `⟦x${cat.length ? ` cat:${cat.join(',')}` : ''}${ppl.length ? ` ppl:${ppl.join(',')}` : ''}⟧`;
  return base ? `${base}\n${tag}` : tag;
}

/** Primary category first, then any extras, no repeats (CA-9: "Nick + Kaylin"). */
export const categoriesOf = (i: AgendaItem): AgendaCategory[] => [...new Set([categoryOf(i), ...(i.categories ?? []), ...extrasOf(i).categories])];

/** Every contact an item links to: its `person` field, the person in its deep link, and any added people (CA-10). */
export function peopleOf(i: Pick<AgendaItem, 'person' | 'deep_link' | 'notes' | 'people'>): string[] {
  const ids: string[] = [];
  if (i.person && /^[a-z0-9]{15}$/.test(i.person)) ids.push(i.person);
  const m = /^superapp:\/\/contacts\/person\/([a-z0-9]{15})$/.exec(i.deep_link ?? '');
  if (m) ids.push(m[1]!);
  ids.push(...(i.people ?? []).filter((p) => /^[a-z0-9]{15}$/.test(p)), ...extrasOf(i).people);
  return [...new Set(ids)];
}
/** Passive items: marked FYI, or in the FYI category. Hard commitments are everything else. */
export const isFyi = (i: AgendaItem) => i.commitment === 'fyi' || i.category === 'fyi';

export type AgendaFilter = 'all' | 'family' | 'kids' | 'fyi';
export const FILTERS: readonly { value: AgendaFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'family', label: 'Family' },
  { value: 'kids', label: 'Kids' },
  { value: 'fyi', label: 'FYI' },
];

/** Week filter chips (spec §4.4): Family = partner + family, Kids = kid 1 + kid 2, FYI = passive items. */
export function matchesFilter(i: AgendaItem, f: AgendaFilter): boolean {
  if (f === 'all') return true;
  if (f === 'fyi') return isFyi(i);
  const c = categoryOf(i);
  return f === 'kids' ? c === 'kid1' || c === 'kid2' : c === 'partner' || c === 'family';
}

export interface Glance {
  id: string;
  app_id: string;
  key: string;
  date: string;
  title: string;
  value?: number | null;
  unit?: string | null;
  target?: number | null;
  detail?: string | null;
  deep_link?: string | null;
  /** https link (news headlines, ADR-014); opened through the launcher allowlist. */
  link?: string | null;
  deleted?: boolean;
}

export type MealId = 'breakfast' | 'lunch' | 'dinner';
export type MealState = 'planned' | 'logged' | 'suggested';
export interface MealSlot {
  state: MealState;
  /** Item name only (never calories or macros). Empty for `suggested`. */
  name: string;
}
export type MealSlots = Record<MealId, MealSlot>;

/** Fixed nominal times (CA-3): 7:00 AM, 12:00 PM, 6:00 PM. */
export const MEAL_TIMES: readonly { id: MealId; label: string; min: number }[] = [
  { id: 'breakfast', label: 'Breakfast', min: 7 * 60 },
  { id: 'lunch', label: 'Lunch', min: 12 * 60 },
  { id: 'dinner', label: 'Dinner', min: 18 * 60 },
];

/** EatWell meal glances (key `meal:<id>`, server projection) for `day` → one slot per meal; logged beats planned beats suggested. */
export function mealSlots(glances: readonly Glance[], day: string): MealSlots {
  const slot = (id: MealId): MealSlot => {
    const g = glances.find((x) => !x.deleted && x.app_id === 'eatwell' && x.key === `meal:${id}` && x.date === day);
    if (!g || !g.title) return { state: 'suggested', name: '' };
    return { state: g.detail === 'logged' ? 'logged' : 'planned', name: g.title };
  };
  return { breakfast: slot('breakfast'), lunch: slot('lunch'), dinner: slot('dinner') };
}

export type TimelineEntry =
  | { type: 'item'; item: AgendaItem; startMin: number; endMin: number }
  | { type: 'free'; startMin: number; endMin: number }
  | { type: 'now'; min: number }
  /** Blocked travel/prep ahead of a timed event (CA-1): `startMin = event start - drive - prep`. */
  | { type: 'drive'; item: AgendaItem; startMin: number; endMin: number; driveMin: number; prepMin: number; overlaps: string | null }
  /** Non-blocking meal anchor (CA-3). */
  | { type: 'meal'; meal: MealId; label: string; startMin: number; endMin: number; slot: MealSlot };

export interface DayPlan {
  day: string;
  isToday: boolean;
  /** All-day items for the day (dates, all-day events, tasks due that day). */
  allDay: AgendaItem[];
  /** Open tasks and reminders from earlier days (only on today). */
  overdue: AgendaItem[];
  timeline: TimelineEntry[];
  /** Minutes of free time between dayStart and dayEnd (from now on, for today). */
  freeMinutes: number;
}

export interface PlanOptions {
  dayStartMin?: number;
  dayEndMin?: number;
  /** Shortest gap worth showing as free time. */
  minGapMin?: number;
  /** Fixed drive/prep minutes for an item (CA-1); null/absent means none. */
  driveFor?: (item: AgendaItem) => { driveMin: number; prepMin: number } | null;
  /** Meal slots to anchor in the timeline (CA-3); omit when EatWell is not available. */
  meals?: MealSlots | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return ymd(new Date(y, m - 1, d + n));
}

/** Splits `start`/`end` into a local day and minutes after midnight (null for all-day). */
export function parseWhen(s: string | null | undefined): { day: string; min: number | null } | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(s ?? ''));
  if (!m) return null;
  return { day: m[1]!, min: m[2] === undefined ? null : Number(m[2]) * 60 + Number(m[3]) };
}

const DEFAULT_LEN: Record<AgendaKind, number> = { event: 60, focus: 50, task: 15, reminder: 0, date: 0 };

export const isOpen = (i: AgendaItem) => !i.status || i.status === 'open';

function span(i: AgendaItem): { day: string; startMin: number; endMin: number } | null {
  const s = parseWhen(i.start);
  if (!s || s.min === null || i.all_day) return null;
  const e = parseWhen(i.end);
  const endMin = e && e.min !== null && e.day === s.day && e.min > s.min ? e.min : s.min + DEFAULT_LEN[i.kind];
  return { day: s.day, startMin: s.min, endMin: Math.min(endMin, 24 * 60) };
}

export function planDay(items: readonly AgendaItem[], day: string, now: Date, opts: PlanOptions = {}): DayPlan {
  const dayStart = opts.dayStartMin ?? 8 * 60;
  const dayEnd = opts.dayEndMin ?? 21 * 60;
  const minGap = opts.minGapMin ?? 30;
  const live = items.filter((i) => !i.deleted);
  const isToday = day === ymd(now);
  const nowMin = minutesOf(now);

  const allDay = live
    .filter((i) => {
      const s = parseWhen(i.start);
      return s && s.day === day && (s.min === null || i.all_day);
    })
    .sort((a, b) => kindRank(a) - kindRank(b) || (b.priority ?? 0) - (a.priority ?? 0) || a.title.localeCompare(b.title));

  const overdue = isToday
    ? live
        .filter((i) => (i.kind === 'task' || i.kind === 'reminder') && isOpen(i))
        .filter((i) => {
          const s = parseWhen(i.start);
          return s !== null && s.day < day;
        })
        .sort((a, b) => a.start.localeCompare(b.start))
    : [];

  const timed = live
    .map((item) => ({ item, s: span(item) }))
    .filter((x): x is { item: AgendaItem; s: { day: string; startMin: number; endMin: number } } => x.s !== null && x.s.day === day)
    .sort((a, b) => a.s.startMin - b.s.startMin || a.s.endMin - b.s.endMin);

  const timeline: TimelineEntry[] = [];
  let cursor = isToday ? Math.max(dayStart, nowMin) : dayStart;
  let freeMinutes = 0;
  let nowPlaced = !isToday;
  const placeNow = (beforeMin: number) => {
    if (!nowPlaced && nowMin <= beforeMin) {
      timeline.push({ type: 'now', min: nowMin });
      nowPlaced = true;
    }
  };
  const addFree = (from: number, to: number) => {
    const a = Math.max(from, dayStart);
    const b = Math.min(to, dayEnd);
    if (b - a >= minGap) {
      timeline.push({ type: 'free', startMin: a, endMin: b });
      freeMinutes += b - a;
    }
  };

  let prev: { title: string; endMin: number } | null = null;
  for (const { item, s } of timed) {
    placeNow(s.startMin);
    const blocks = isOpen(item) && item.kind !== 'reminder';
    // CA-1: the drive/prep window directly ahead of the event is blocked time, so free time ends where it starts.
    const times = blocks && item.kind === 'event' ? (opts.driveFor?.(item) ?? null) : null;
    const total = times ? (totalMinutes(times) ?? 0) : 0;
    const driveStart = Math.max(0, s.startMin - total);
    if (blocks && s.startMin > cursor) addFree(cursor, total > 0 ? driveStart : s.startMin);
    if (times && total > 0) {
      // Removed once the event has started (same rule as the leave line).
      const started = day < ymd(now) || (isToday && nowMin >= s.startMin);
      if (!started) {
        const overlaps = prev && driveStart < prev.endMin ? prev.title : null;
        timeline.push({ type: 'drive', item, startMin: driveStart, endMin: s.startMin, driveMin: times.driveMin, prepMin: times.prepMin, overlaps });
      }
    }
    timeline.push({ type: 'item', item, startMin: s.startMin, endMin: s.endMin });
    if (blocks) {
      cursor = Math.max(cursor, s.endMin);
      prev = { title: item.title, endMin: s.endMin };
    }
  }
  placeNow(24 * 60);
  if (cursor < dayEnd) addFree(cursor, dayEnd);
  if (opts.meals) {
    for (const m of MEAL_TIMES) timeline.push({ type: 'meal', meal: m.id, label: m.label, startMin: m.min, endMin: m.min, slot: opts.meals[m.id] });
  }

  // Keep the now-line in chronological order relative to free blocks that start before it.
  timeline.sort((a, b) => entryStart(a) - entryStart(b) || order(a) - order(b));
  return { day, isToday, allDay, overdue, timeline, freeMinutes };
}

const entryStart = (e: TimelineEntry) => (e.type === 'now' ? e.min : e.startMin);
// At the same minute: now-line, free time, drive, then events; meals sit after events (CA-3).
const order = (e: TimelineEntry) => ({ now: 0, free: 1, drive: 2, item: 3, meal: 4 })[e.type];
const kindRank = (i: AgendaItem) => ({ date: 0, event: 1, task: 2, reminder: 3, focus: 4 })[i.kind];

export interface NowNext {
  current: { item: AgendaItem; startMin: number; endMin: number } | null;
  next: { item: AgendaItem; startMin: number; endMin: number } | null;
  /** A free window worth protecting, starting now (or at its start) and at least minGap long. */
  focusWindow: { startMin: number; endMin: number } | null;
}

export function nowNext(plan: DayPlan, now: Date, minGapMin = 30): NowNext {
  const nowMin = minutesOf(now);
  const items = plan.timeline.filter((e): e is Extract<TimelineEntry, { type: 'item' }> => e.type === 'item' && isOpen(e.item) && e.item.kind !== 'reminder');
  const current = items.find((e) => e.startMin <= nowMin && nowMin < e.endMin) ?? null;
  const next = items.find((e) => e.startMin > nowMin) ?? null;
  let focusWindow: NowNext['focusWindow'] = null;
  if (plan.isToday && !current) {
    const free = plan.timeline.find((e): e is Extract<TimelineEntry, { type: 'free' }> => e.type === 'free' && e.endMin > nowMin);
    if (free) {
      const start = Math.max(free.startMin, Math.ceil(nowMin / 5) * 5);
      if (free.endMin - start >= minGapMin) focusWindow = { startMin: start, endMin: free.endMin };
    }
  }
  return { current: current && { item: current.item, startMin: current.startMin, endMin: current.endMin }, next: next && { item: next.item, startMin: next.startMin, endMin: next.endMin }, focusWindow };
}

export interface WeekDay {
  day: string;
  weekday: number;
  count: number;
  focusMinutes: number;
  isToday: boolean;
}

/** Monday-first week containing `day`, with item counts and planned focus per day. */
export function weekOf(items: readonly AgendaItem[], day: string, now: Date): WeekDay[] {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  const monday = addDays(day, -((date.getDay() + 6) % 7));
  const today = ymd(now);
  return Array.from({ length: 7 }, (_, i) => {
    const di = addDays(monday, i);
    const onDay = items.filter((it) => !it.deleted && parseWhen(it.start)?.day === di);
    const focusMinutes = onDay.filter((it) => it.kind === 'focus').reduce((sum, it) => {
      const s = span(it);
      return sum + (s ? s.endMin - s.startMin : 0);
    }, 0);
    return { day: di, weekday: i, count: onDay.length, focusMinutes, isToday: di === today };
  });
}

/** 24-hour `HH:MM` for ISO timestamps only (never shown to the owner). */
export const fmtClock24 = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;

/** Owner-facing 12-hour clock: `7:00 AM`, `12:00 PM`, `2:00 PM`, `12:00 AM` (CA-2). */
export const fmtClock = (min: number) => {
  const h = Math.floor(min / 60) % 24;
  return `${h % 12 || 12}:${pad(min % 60)} ${h < 12 ? 'AM' : 'PM'}`;
};

export function fmtDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
}

/** `superapp://<appId>/<path>` → app id, or null. */
export function appOfLink(link: string | null | undefined): string | null {
  const m = /^superapp:\/\/([a-z][a-z0-9]{1,31})(?:\/|$)/.exec(String(link ?? ''));
  return m ? m[1]! : null;
}

/** `superapp://contacts/person/abc` → `/person/abc`; `/` when the link has no path. */
export function routeOfLink(link: string | null | undefined): string {
  const m = /^superapp:\/\/[a-z][a-z0-9]{1,31}(\/[^?#\s]*)?/.exec(String(link ?? ''));
  const path = m?.[1] ?? '';
  return path && path !== '/' ? path.slice(0, 200) : '/';
}

export function glanceProgress(g: Glance): number | null {
  if (g.value === null || g.value === undefined || !g.target) return null;
  return Math.max(0, Math.min(1, g.value / g.target));
}

/**
 * "First L." for people strips (spec §4.3): "Stacy Boudreau" → "Stacy B.", "Dr. Craig Mendez" →
 * "Dr. Craig", "Joey" → "Joey". Never truncates mid-word.
 */
export function shortName(full: string): string {
  const words = full.replace(/^Reach out to /, '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const honorific = /^(dr|mr|mrs|ms|mx|prof|rev|sir)\.?$/i.test(words[0]!);
  if (honorific) return words.slice(0, 2).join(' ');
  if (words.length === 1) return words[0]!;
  return `${words[0]} ${words[words.length - 1]![0]!.toUpperCase()}.`;
}

export const initialsOf = (full: string) => {
  const words = full.replace(/^Reach out to /, '').replace(/^(dr|mr|mrs|ms|mx|prof|rev|sir)\.?\s+/i, '').trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? (words[words.length - 1]![0] ?? '') : '')).toUpperCase();
};

export interface ReachEntry {
  item: AgendaItem;
  /** Whole days past due (0 = due today). */
  daysOverdue: number;
  neverTouched: boolean;
}

export interface ReachPiles {
  /** Due today or overdue by up to `staleAfterDays`, most overdue first. */
  aging: ReachEntry[];
  /** Overdue by more than `staleAfterDays`, most overdue first. */
  stale: ReachEntry[];
}

/** Contacts projections mark never-touched contacts with this note (server lib/agenda-core.js). */
export const NEVER_TOUCHED_NOTE = 'No touch logged yet';

const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);

/**
 * People to reach (ADR-012 #8): open reach-out tasks (task + person) due today or earlier, split
 * into Aging (≤ 7 days overdue, including every never-touched contact's first week) and Stale.
 */
export function reachPiles(items: readonly AgendaItem[], now: Date, staleAfterDays = 7, scheduled?: ReadonlyMap<string, unknown>): ReachPiles {
  const today = ymd(now);
  const entries: ReachEntry[] = [];
  for (const item of items) {
    if (item.deleted || item.kind !== 'task' || !item.person || !isOpen(item)) continue;
    // CA-14c: someone you already have a meeting with is not an overdue reach-out.
    if (scheduled?.has(item.person)) continue;
    const s = parseWhen(item.start);
    if (!s || s.day > today) continue;
    entries.push({ item, daysOverdue: dayDiff(today, s.day), neverTouched: item.notes === NEVER_TOUCHED_NOTE });
  }
  entries.sort((a, b) => b.daysOverdue - a.daysOverdue || a.item.title.localeCompare(b.item.title));
  return {
    aging: entries.filter((e) => e.daysOverdue <= staleAfterDays),
    stale: entries.filter((e) => e.daysOverdue > staleAfterDays),
  };
}

/** Epoch ms of a timed item's local `start`/`end` stamp, or null (all-day, malformed). */
export function stampMs(s: string | null | undefined): number | null {
  const w = parseWhen(s);
  if (!w || w.min === null) return null;
  const [y, m, d] = w.day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, Math.floor(w.min / 60), w.min % 60).getTime();
}

export interface UpcomingMeeting {
  startMs: number;
  title: string;
}

/**
 * CA-14c: personId → the soonest upcoming meeting (`startMs > nowMs`) with them. Only open, timed events;
 * declined and cancelled events never reach the agenda, so they never count (health reverts by itself).
 */
export function upcomingMeetingMap(items: readonly AgendaItem[], personsOf: (i: AgendaItem) => readonly string[], nowMs: number): Map<string, UpcomingMeeting> {
  const out = new Map<string, UpcomingMeeting>();
  for (const i of items) {
    if (i.deleted || i.kind !== 'event' || i.all_day || !isOpen(i)) continue;
    const startMs = stampMs(i.start);
    if (startMs === null || startMs <= nowMs) continue;
    for (const id of personsOf(i)) {
      const cur = out.get(id);
      if (!cur || startMs < cur.startMs) out.set(id, { startMs, title: i.title });
    }
  }
  return out;
}

/** `Scheduled · Tue 2:30 PM` (CA-14c). */
export function scheduledLabel(startMs: number): string {
  const d = new Date(startMs);
  const wd = d.toLocaleDateString('en-US', { weekday: 'short' });
  return `Scheduled · ${wd} ${fmtClock(d.getHours() * 60 + d.getMinutes())}`;
}

/** One-line summary of the open hours left in a day plan: `08:45–21:00 · 12 h 15 min open`. */
export function openSummary(plan: DayPlan): { startMin: number; endMin: number; minutes: number } | null {
  const free = plan.timeline.filter((e): e is Extract<TimelineEntry, { type: 'free' }> => e.type === 'free');
  if (free.length === 0) return null;
  return { startMin: free[0]!.startMin, endMin: free[free.length - 1]!.endMin, minutes: plan.freeMinutes };
}
