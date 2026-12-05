/**
 * Calendar attendees ↔ contacts (Nick, 2026-12-01: "events should expose who is in attendance to
 * contacts to cross reference and mark as a contact"). Pure matching on email; nothing is stored.
 */
import type { Person } from '../today/grammar.ts';
import type { Attendee } from './device.ts';

export interface AttendeeRow {
  name: string;
  email: string;
  status: string;
  organizer: boolean;
  /** The matching contact (core_people id = Contacts person id), if any. */
  contact: Person | null;
  /** How the contact was found: by this exact address, or by a name only one contact has (2026-12-04). */
  matchedBy: 'email' | 'name' | null;
  /** The name the calendar gave (the row shows the contact's own name when matched). */
  calendarName: string;
}

/** Name for matching: accents, punctuation and case dropped; "Last, First" read as "First Last". */
export function nameKey(s: string): string {
  let t = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const comma = /^([^,]+),\s*([^,]+)$/.exec(t);
  if (comma) t = `${comma[2]} ${comma[1]}`;
  return t.replace(/\([^)]*\)/g, ' ').replace(/[^a-z\s'-]/g, ' ').replace(/['-]/g, '').replace(/\s+/g, ' ').trim();
}
/** "ava.torres@x" → "ava torres"; only for two- or three-word local parts. */
export function nameFromEmail(email: string): string {
  const parts = (email.split('@')[0] ?? '').split(/[._-]+/).filter((x) => /^[a-z]{2,}$/i.test(x));
  return parts.length >= 2 && parts.length <= 3 ? parts.join(' ').toLowerCase() : '';
}

const STATUS: Record<number, string> = { 1: 'Going', 2: 'Declined', 3: 'Invited', 4: 'Maybe' };

/** Attendees with their matching contact, organiser first, then by name; your own addresses left out. */
export function matchAttendees(attendees: readonly Attendee[], people: readonly Person[], ownEmails: readonly string[] = []): AttendeeRow[] {
  const byEmail = new Map<string, Person>();
  for (const p of people) for (const e of p.emails ?? []) if (!byEmail.has(e.toLowerCase())) byEmail.set(e.toLowerCase(), p);
  // A name matches only when exactly one contact has it (two "Chris Lee"s match neither).
  const byName = new Map<string, Person | null>();
  for (const p of people) {
    const k = nameKey(p.displayName);
    if (!k || !k.includes(' ')) continue;
    byName.set(k, byName.has(k) && byName.get(k)?.id !== p.id ? null : p);
  }
  const mine = new Set(ownEmails.map((e) => e.toLowerCase()));
  return attendees
    .filter((a) => !mine.has(a.email.toLowerCase()))
    .map((a) => {
      const email = a.email.trim().toLowerCase();
      const calendarName = a.name.trim();
      let contact = (email && byEmail.get(email)) || null;
      let matchedBy: AttendeeRow['matchedBy'] = contact ? 'email' : null;
      if (!contact) {
        contact = byName.get(nameKey(calendarName)) ?? byName.get(nameFromEmail(email)) ?? null;
        if (contact) matchedBy = 'name';
      }
      return { name: contact?.displayName || calendarName || email, email, status: STATUS[a.status] ?? '', organizer: a.organizer, contact, matchedBy, calendarName };
    })
    .sort((x, y) => Number(y.organizer) - Number(x.organizer) || x.name.localeCompare(y.name));
}

/** Contacts route that opens the card and offers to add this address (Contacts 0.7.0). */
export const addEmailRoute = (r: Pick<AttendeeRow, 'email'> & { contact: Pick<Person, 'id'> }) => `/person/${r.contact.id}?${new URLSearchParams({ add_email: r.email }).toString()}`;

/** Contacts route that opens "add or update" prefilled (Contacts 0.4.3; 0.7.0 also offers existing people). */
export const newContactRoute = (r: Pick<AttendeeRow, 'name' | 'email'>) => `/new?${new URLSearchParams({ name: r.name === r.email ? '' : r.name, email: r.email }).toString()}`;
