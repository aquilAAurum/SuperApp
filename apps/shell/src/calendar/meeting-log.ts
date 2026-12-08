/**
 * CA-12 (T-107): auto-log meetings with contacts. Pure planner: which matched contacts on which
 * finished calendar events still need a `Meeting` interaction. Nothing here reads the clock, the
 * phone or the server; the shell feeds it and performs the writes. Only a contact id, the event's
 * day and a sanitised title (<= 80 chars) ever leave the phone: no attendee emails, no event notes.
 */
import { ymd, stampMs, type AgendaItem } from '../today/agenda.ts';
import { eventRef } from './device.ts';

/** More matched attendees than this is an all-hands: no auto-log, a 1-tap button instead. */
export const AUTO_LOG_CAP = 12;
/** The touch route accepts days within ~1 day of today, so only recently finished meetings are logged. */
export const LOOKBACK_MS = 30 * 3600 * 1000;
export const SOURCE = 'supra-meeting';
export const PREF_MEETING_LEDGER = 'meetinglog.v1';
export const MAX_LEDGER = 600;

export interface MeetingEvent {
  eventId: string;
  title: string;
  startMs: number;
  endMs: number;
  /** Local day the meeting started (`YYYY-MM-DD`). */
  day: string;
  /** Matched contacts (core_people ids), de-duplicated. */
  personIds: string[];
}

export interface MeetingWrite {
  key: string;
  entity: string;
  occurred_on: string;
  kind: 'Meeting';
  summary: string;
  source: typeof SOURCE;
  eventId: string;
}

export interface MeetingPlan {
  /** Writes to perform now. */
  writes: MeetingWrite[];
  /** Over-cap events: the sheet offers "Log meeting for N contacts". */
  manual: { eventId: string; count: number }[];
}

/** One line, no control characters, <= 80 chars. */
// eslint-disable-next-line no-control-regex
export const sanitizeTitle = (t: string) => t.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

/** `meeting:<eventId>:<YYYY-MM-DD>:<personId>`: the same meeting with the same person is the same key forever. */
export const meetingKey = (eventId: string, day: string, personId: string) => `meeting:${eventId}:${day}:${personId}`;

/** Server `opId` (8-64 of `[A-Za-z0-9_-]`) derived deterministically from the key, so the server dedupes too (cyrb53 x2). */
export function opIdOf(key: string): string {
  const h = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < key.length; i++) {
      const c = key.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  };
  return `mtg_${h(1)}${h(2)}`;
}

/** Finished (`endMs <= nowMs`), timed phone-calendar events. Declined/cancelled/hidden ones are not agenda items at all. */
export function meetingEvents(items: readonly AgendaItem[], personsOf: (i: AgendaItem) => readonly string[], nowMs: number): MeetingEvent[] {
  const out: MeetingEvent[] = [];
  for (const i of items) {
    const ref = eventRef(i);
    if (!ref || i.deleted || i.kind !== 'event' || i.all_day || i.status === 'skipped') continue;
    const startMs = stampMs(i.start);
    if (startMs === null) continue;
    const endMs = stampMs(i.end) ?? startMs;
    if (endMs > nowMs || nowMs - endMs > LOOKBACK_MS) continue;
    const personIds = [...new Set(personsOf(i))];
    if (!personIds.length) continue;
    out.push({ eventId: ref.eventId, title: i.title, startMs, endMs, day: ymd(new Date(startMs)), personIds });
  }
  return out;
}

export interface ExistingInteraction {
  entity: string;
  occurred_on: string;
  kind?: string;
  source?: string;
  summary?: string;
}

/**
 * Plan the writes. `processed` is the phone-local ledger of keys already handled; `existing` are
 * interactions already in Contacts (matched on entity + day + Meeting + supra-meeting + same summary),
 * so a ledger lost with the app data still never double-logs.
 */
export function planMeetingLog(events: readonly MeetingEvent[], processed: ReadonlySet<string>, existing: readonly ExistingInteraction[] = []): MeetingPlan {
  const have = new Set(existing.filter((x) => x.kind === 'Meeting' && x.source === SOURCE).map((x) => `${x.entity}|${x.occurred_on}|${x.summary ?? ''}`));
  const writes: MeetingWrite[] = [];
  const manual: MeetingPlan['manual'] = [];
  for (const e of events) {
    if (e.personIds.length > AUTO_LOG_CAP) {
      const pending = e.personIds.filter((p) => !processed.has(meetingKey(e.eventId, e.day, p)));
      if (pending.length) manual.push({ eventId: e.eventId, count: pending.length });
      continue;
    }
    const summary = sanitizeTitle(e.title);
    for (const p of e.personIds) {
      const key = meetingKey(e.eventId, e.day, p);
      if (processed.has(key) || have.has(`${p}|${e.day}|${summary}`)) continue;
      writes.push({ key, entity: p, occurred_on: e.day, kind: 'Meeting', summary, source: SOURCE, eventId: e.eventId });
    }
  }
  return { writes, manual };
}

/** The ledger as stored: newest keys last, capped so it cannot grow without bound. */
export function parseLedger(raw: string | null): string[] {
  try {
    const v = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string' && k.startsWith('meeting:')).slice(-MAX_LEDGER) : [];
  } catch {
    return [];
  }
}
export const addToLedger = (ledger: readonly string[], keys: readonly string[]): string[] => [...new Set([...ledger, ...keys])].slice(-MAX_LEDGER);
