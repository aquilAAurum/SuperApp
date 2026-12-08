import { describe, expect, it } from 'vitest';
import { addEmailRoute, matchAttendees, nameFromEmail, nameKey, newContactRoute } from './attendees.ts';

const people = [
  { id: 'person000000001', displayName: 'Ava Torres', emails: ['ava@northwind.example'] },
  { id: 'person000000002', displayName: 'Ben Okafor', emails: [] },
];

describe('calendar attendees ↔ contacts', () => {
  it('matches on email, keeps the organiser first, and leaves out your own address', () => {
    const rows = matchAttendees(
      [
        { name: '', email: 'Zed@new.example', status: 3, organizer: false },
        { name: 'Ava T', email: 'AVA@northwind.example', status: 1, organizer: false },
        { name: 'Nick', email: 'nick@gmail.example', status: 1, organizer: true },
        { name: 'Sam Organiser', email: 'sam@x.example', status: 4, organizer: true },
      ],
      people,
      ['nick@gmail.example'],
    );
    expect(rows.map((r) => [r.name, r.status, r.organizer, r.contact?.id ?? null])).toEqual([
      ['Sam Organiser', 'Maybe', true, null],
      ['Ava Torres', 'Going', false, 'person000000001'], // the contact's own name, not the calendar's
      ['zed@new.example', 'Invited', false, null],
    ]);
  });

  it('leaves out every one of your addresses: work, personal and calendar account (CA-11)', () => {
    const rows = matchAttendees(
      [
        { name: 'Me', email: 'Nick@work.example', status: 1, organizer: false },
        { name: 'Me', email: 'nick@home.example', status: 1, organizer: false },
        { name: 'Me', email: 'nick.cal@gmail.example', status: 1, organizer: true },
        { name: 'Ava T', email: 'ava@northwind.example', status: 1, organizer: false },
      ],
      people,
      ['nick@work.example', 'nick@home.example', 'NICK.CAL@gmail.example'],
    );
    expect(rows.map((r) => r.email)).toEqual(['ava@northwind.example']);
  });

  it('matches by a name only one contact has, from the calendar name or the address', () => {
    const team = [...people, { id: 'person000000003', displayName: 'Chris Lee', emails: [] }, { id: 'person000000004', displayName: 'Chris  Lee', emails: [] }, { id: 'person000000005', displayName: 'José Núñez', emails: [] }];
    const rows = matchAttendees(
      [
        { name: 'Okafor, Ben', email: 'ben@new.example', status: 1, organizer: false },
        { name: '', email: 'jose.nunez@corp.example', status: 1, organizer: false },
        { name: 'Chris Lee', email: 'chris@corp.example', status: 1, organizer: false },
        { name: 'Ava T', email: 'ava@northwind.example', status: 1, organizer: false },
      ],
      team,
    );
    const by = Object.fromEntries(rows.map((r) => [r.email, [r.name, r.matchedBy, r.contact?.id ?? null]]));
    expect(by['ben@new.example']).toEqual(['Ben Okafor', 'name', 'person000000002']);
    expect(by['jose.nunez@corp.example']).toEqual(['José Núñez', 'name', 'person000000005']);
    expect(by['chris@corp.example']).toEqual(['Chris Lee', null, null]); // two contacts share it: no guess
    expect(by['ava@northwind.example']).toEqual(['Ava Torres', 'email', 'person000000001']);
    expect(rows.find((r) => r.email === 'ben@new.example')?.calendarName).toBe('Okafor, Ben');
  });

  it('normalises names and reads names from addresses', () => {
    expect(nameKey('  Núñez, José (FMCG) ')).toBe('jose nunez');
    expect(nameKey("Mary-Kate O'Neil")).toBe('marykate oneil');
    expect(nameFromEmail('ava.torres@x.example')).toBe('ava torres');
    expect(nameFromEmail('atorres@x.example')).toBe('');
    expect(nameFromEmail('a.b.c.d@x.example')).toBe('');
  });

  it('builds the Contacts add-email route for a name match', () => {
    expect(addEmailRoute({ email: 'ben@new.example', contact: { id: 'person000000002' } })).toBe('/person/person000000002?add_email=ben%40new.example');
  });

  it('builds the Contacts prefill route', () => {
    expect(newContactRoute({ name: 'Sam Organiser', email: 'sam@x.example' })).toBe('/new?name=Sam+Organiser&email=sam%40x.example');
    expect(newContactRoute({ name: 'zed@new.example', email: 'zed@new.example' })).toBe('/new?name=&email=zed%40new.example');
  });
});
