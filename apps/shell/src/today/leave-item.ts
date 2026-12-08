/**
 * Which agenda items can carry a drive time, and how they are keyed (ADR-020 #1-#3, D03 §A). Pure, so
 * Today, the Event sheet and the departure sync agree. Drive times live in `LeaveDriveStore`, on this
 * phone only, keyed by the calendar eventId (all instances of a repeating event) or the Supra item id.
 */
import { eventRef } from '../calendar/device.ts';
import { parseWhen, type AgendaItem } from './agenda.ts';

/** Local epoch ms of an agenda stamp (`YYYY-MM-DDTHH:MM`), or null for all-day or malformed values. */
export function stampMs(s: string | null | undefined): number | null {
  const w = parseWhen(s);
  if (!w || w.min === null) return null;
  const [y, m, d] = w.day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, Math.floor(w.min / 60), w.min % 60).getTime();
}

/** Start of a timed item (epoch ms), null for all-day or undated items. */
export const startMsOf = (i: AgendaItem): number | null => (i.all_day ? null : stampMs(i.start));

/** Timed events and appointments can have a leave time; tasks, reminders and focus blocks cannot. */
export const canLeave = (i: AgendaItem): boolean => i.kind === 'event' && !i.deleted && startMsOf(i) !== null;

/** The `LeaveDriveStore` key: the phone calendar's eventId, else the Supra item id. */
export const leaveStoreKey = (i: AgendaItem): string => eventRef(i)?.eventId ?? i.id;

/** True for items whose drive time is stored only on this phone (the sheet says so). */
export const isPhoneCalendar = (i: AgendaItem): boolean => eventRef(i) !== null;
