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
}

const STATUS: Record<number, string> = { 1: 'Going', 2: 'Declined', 3: 'Invited', 4: 'Maybe' };

/** Attendees with their matching contact, organiser first, then by name; your own addresses left out. */
export function matchAttendees(attendees: readonly Attendee[], people: readonly Person[], ownEmails: readonly string[] = []): AttendeeRow[] {
  const byEmail = new Map<string, Person>();
  for (const p of people) for (const e of p.emails ?? []) if (!byEmail.has(e)) byEmail.set(e, p);
  const mine = new Set(ownEmails.map((e) => e.toLowerCase()));
  return attendees
    .filter((a) => !mine.has(a.email.toLowerCase()))
    .map((a) => {
      const email = a.email.trim().toLowerCase();
      const contact = (email && byEmail.get(email)) || null;
      return { name: a.name.trim() || contact?.displayName || email, email, status: STATUS[a.status] ?? '', organizer: a.organizer, contact };
    })
    .sort((x, y) => Number(y.organizer) - Number(x.organizer) || x.name.localeCompare(y.name));
}

/** Contacts route that opens a prefilled new-contact form (Contacts 0.4.3). */
export const newContactRoute = (r: Pick<AttendeeRow, 'name' | 'email'>) => `/new?${new URLSearchParams({ name: r.name === r.email ? '' : r.name, email: r.email }).toString()}`;
