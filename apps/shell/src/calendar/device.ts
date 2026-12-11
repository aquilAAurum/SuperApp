/**
 * Phone calendars on Today and Week (ADR-013 #2 and §2.1, Refresh R3 S1). Pure rules: which device
 * events show, how they map to agenda items, and the per-calendar settings. Events stay in memory on
 * the phone; they are never written to the mirror or synced to the mini PC.
 */
import { addDays, ymd, type AgendaCategory, type AgendaItem } from '../today/agenda.ts';

export interface DeviceCalendar {
  id: string;
  name: string;
  account: string;
  color?: number;
  visible?: boolean;
}

export interface DeviceEvent {
  eventId: string;
  title: string;
  /** Epoch ms. All-day events start and end at UTC midnight. */
  begin: number;
  end: number;
  allDay: boolean;
  calendarId: string;
  /** CalendarContract.Attendees: 0 none, 1 accepted, 2 declined, 3 invited, 4 tentative. */
  selfStatus?: number;
  /** CalendarContract.Events.STATUS: 0 tentative, 1 confirmed, 2 cancelled. */
  status?: number;
  /** DISPLAY_COLOR: the event's own colour, else its calendar's (ARGB int). */
  color?: number;
  /** EVENT_LOCATION, in memory only: used by the Navigate button, never stored or synced (ADR-020 #10). */
  location?: string;
}

export interface Attendee {
  name: string;
  email: string;
  /** CalendarContract.Attendees: 0 none, 1 accepted, 2 declined, 3 invited, 4 tentative. */
  status: number;
  organizer: boolean;
}

export type CalendarChoice = AgendaCategory | 'hidden';

export interface CalendarSettings {
  enabled: boolean;
  /** Per calendar: the category its events get, or hidden. Unlisted calendars show as `you`. */
  map: Record<string, CalendarChoice>;
  /**
   * Per calendar, per event colour (Nick, 2026-12-01: a shared calendar colour-coded by whose
   * event it is). Overrides the calendar's choice for events of that colour.
   */
  colors: Record<string, Record<string, CalendarChoice>>;
  /** Per event (eventId): overrides everything else. Kept to the most recent MAX_EVENT_CHOICES. */
  events: Record<string, CalendarChoice>;
  /**
   * Per calendar: the category it had before it was hidden with the Show/Hide switch (D03 §C.6),
   * so switching it back on restores it. Absent when nothing is remembered (then `you`).
   */
  previous?: Record<string, AgendaCategory>;
  /** Per event (eventId): extra categories and contact ids the owner added (CA-9/CA-10); never leaves the phone. */
  extras?: Record<string, EventExtras>;
}

export interface EventExtras {
  categories: AgendaCategory[];
  people: string[];
}

export const MAX_EVENT_CHOICES = 300;
export const DEFAULT_CALENDAR_SETTINGS: CalendarSettings = { enabled: false, map: {}, colors: {}, events: {} };
export const PREF_CALENDARS = 'calendars.v1';
export const CALENDAR_SOURCE = 'calendar';

const DECLINED = 2;
const TENTATIVE = 4;
const CANCELLED = 2;
const MAX_ALL_DAY_SPAN = 14;
const CHOICES = new Set<CalendarChoice>(['you', 'partner', 'kid1', 'kid2', 'family', 'fyi', 'hidden']);

const ID = /^\d{1,19}$/;
const COLOR = /^-?\d{1,10}$/;

function choices(raw: unknown, key: RegExp): Record<string, CalendarChoice> {
  const out: Record<string, CalendarChoice> = {};
  if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) if (key.test(k) && CHOICES.has(v as CalendarChoice)) out[k] = v as CalendarChoice;
  return out;
}

export function validSettings(raw: unknown): CalendarSettings {
  const r = (raw ?? {}) as Partial<CalendarSettings>;
  const colors: Record<string, Record<string, CalendarChoice>> = {};
  if (r.colors && typeof r.colors === 'object') for (const [cal, m] of Object.entries(r.colors)) if (ID.test(cal)) colors[cal] = choices(m, COLOR);
  const events = Object.entries(choices(r.events, ID)).slice(-MAX_EVENT_CHOICES);
  const previous = Object.fromEntries(Object.entries(choices(r.previous, ID)).filter(([, v]) => v !== 'hidden')) as Record<string, AgendaCategory>;
  const extras: Record<string, EventExtras> = {};
  if (r.extras && typeof r.extras === 'object') {
    for (const [id, v] of Object.entries(r.extras).slice(-MAX_EVENT_CHOICES)) {
      if (!ID.test(id) || !v || typeof v !== 'object') continue;
      const categories = (Array.isArray(v.categories) ? v.categories : []).filter((c): c is AgendaCategory => CHOICES.has(c) && (c as string) !== 'hidden').slice(0, 6);
      const people = (Array.isArray(v.people) ? v.people : []).filter((p): p is string => typeof p === 'string' && /^[a-z0-9]{15}$/.test(p)).slice(0, 12);
      if (categories.length || people.length) extras[id] = { categories, people };
    }
  }
  return { enabled: r.enabled === true, map: choices(r.map, ID), colors, events: Object.fromEntries(events), ...(Object.keys(previous).length ? { previous } : {}), ...(Object.keys(extras).length ? { extras } : {}) };
}

/** The category for one event: its own choice, else its colour's within its calendar, else the calendar's. */
export function choiceFor(e: Pick<DeviceEvent, 'eventId' | 'calendarId' | 'color'>, s: CalendarSettings): CalendarChoice {
  return s.events?.[e.eventId] ?? (e.color !== undefined ? s.colors?.[e.calendarId]?.[String(e.color)] : undefined) ?? s.map?.[e.calendarId] ?? 'you';
}

/** `#rrggbb` for an Android ARGB int. */
export const hexColor = (argb: number) => `#${((argb >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;

export const isHiddenCalendar = (id: string, s: CalendarSettings) => (s.map[id] ?? 'you') === 'hidden';

export const shownCalendars = (cals: readonly DeviceCalendar[], s: CalendarSettings) => cals.filter((c) => (s.map[c.id] ?? 'you') !== 'hidden');

const pad = (n: number) => String(n).padStart(2, '0');
const localStamp = (ms: number) => {
  const d = new Date(ms);
  return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Device events → agenda items (read-only, `source_app: calendar`). Declined and cancelled events
 * are left out; tentative ones are FYI (ADR-013 §2.1). An all-day event appears on each day it
 * covers, up to two weeks.
 */
export function toAgendaItems(events: readonly DeviceEvent[], s: CalendarSettings): AgendaItem[] {
  const out: AgendaItem[] = [];
  for (const e of events) {
    const choice = choiceFor(e, s);
    if (choice === 'hidden' || e.selfStatus === DECLINED || e.status === CANCELLED) continue;
    const fyi = e.selfStatus === TENTATIVE || e.status === 0 || choice === 'fyi';
    const extra = s.extras?.[e.eventId];
    const base = {
      ...(extra?.categories.length ? { categories: extra.categories } : {}),
      ...(extra?.people.length ? { people: extra.people } : {}),
      kind: 'event' as const,
      title: (e.title || '(no title)').slice(0, 200),
      source_app: CALENDAR_SOURCE,
      status: 'open' as const,
      category: choice,
      commitment: fyi ? ('fyi' as const) : ('hard' as const),
      notes: `${e.eventId}:${e.begin}:${e.calendarId}:${e.color ?? ''}`,
      ...(e.location ? { location: e.location.slice(0, 500) } : {}),
    };
    if (e.allDay) {
      const first = utcDay(e.begin);
      const lastExclusive = utcDay(Math.max(e.end, e.begin + 86_400_000));
      let day = first;
      for (let n = 0; n < MAX_ALL_DAY_SPAN && day < lastExclusive; n++, day = addDays(day, 1))
        out.push({ ...base, id: `cal-${e.eventId}-${e.begin}-${n}`, start: day, end: '', all_day: true });
    } else {
      out.push({ ...base, id: `cal-${e.eventId}-${e.begin}`, start: localStamp(e.begin), end: localStamp(Math.max(e.end, e.begin)), all_day: false });
    }
  }
  return out;
}

/** The window read around a day: two weeks back, four ahead (≤ 62 days, the plugin's limit). */
export function rangeAround(day: string): { from: number; to: number; key: string } {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const from = new Date(y, m - 1, d - 14).getTime();
  const to = new Date(y, m - 1, d + 29).getTime();
  return { from, to, key: day };
}

/** Calendar items carry `eventId:begin:calendarId:color` in notes (never shown) for the event sheet. */
export function eventRef(item: AgendaItem): { eventId: string; begin: number; calendarId: string; color: number | null } | null {
  if (item.source_app !== CALENDAR_SOURCE) return null;
  const m = /^(\d{1,19}):(\d{1,15})(?::(\d{1,19}):(-?\d{1,10})?)?$/.exec(item.notes ?? '');
  return m ? { eventId: m[1]!, begin: Number(m[2]), calendarId: m[3] ?? '', color: m[4] ? Number(m[4]) : null } : null;
}
