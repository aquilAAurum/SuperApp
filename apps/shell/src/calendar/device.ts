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
}

export type CalendarChoice = AgendaCategory | 'hidden';

export interface CalendarSettings {
  enabled: boolean;
  /** Per calendar: the category its events get, or hidden. Unlisted calendars show as `you`. */
  map: Record<string, CalendarChoice>;
}

export const DEFAULT_CALENDAR_SETTINGS: CalendarSettings = { enabled: false, map: {} };
export const PREF_CALENDARS = 'calendars.v1';
export const CALENDAR_SOURCE = 'calendar';

const DECLINED = 2;
const TENTATIVE = 4;
const CANCELLED = 2;
const MAX_ALL_DAY_SPAN = 14;
const CHOICES = new Set<CalendarChoice>(['you', 'partner', 'kid1', 'kid2', 'family', 'fyi', 'hidden']);

export function validSettings(raw: unknown): CalendarSettings {
  const r = (raw ?? {}) as Partial<CalendarSettings>;
  const map: Record<string, CalendarChoice> = {};
  for (const [k, v] of Object.entries(r.map ?? {})) if (/^\d{1,12}$/.test(k) && CHOICES.has(v as CalendarChoice)) map[k] = v as CalendarChoice;
  return { enabled: r.enabled === true, map };
}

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
    const choice = s.map[e.calendarId] ?? 'you';
    if (choice === 'hidden' || e.selfStatus === DECLINED || e.status === CANCELLED) continue;
    const fyi = e.selfStatus === TENTATIVE || e.status === 0 || choice === 'fyi';
    const base = {
      kind: 'event' as const,
      title: (e.title || '(no title)').slice(0, 200),
      source_app: CALENDAR_SOURCE,
      status: 'open' as const,
      category: choice,
      commitment: fyi ? ('fyi' as const) : ('hard' as const),
      notes: `${e.eventId}:${e.begin}`,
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

/** `cal-…` items carry `eventId:begin` in notes so a tap can open the event in the calendar app. */
export function eventRef(item: AgendaItem): { eventId: string; begin: number } | null {
  if (item.source_app !== CALENDAR_SOURCE) return null;
  const m = /^(\d{1,19}):(\d{1,15})$/.exec(item.notes ?? '');
  return m ? { eventId: m[1]!, begin: Number(m[2]) } : null;
}
