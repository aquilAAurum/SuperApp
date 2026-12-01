import { describe, expect, it } from 'vitest';
import { matchAttendees, newContactRoute } from './attendees.ts';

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
      ['Ava T', 'Going', false, 'person000000001'],
      ['zed@new.example', 'Invited', false, null],
    ]);
  });

  it('builds the Contacts prefill route', () => {
    expect(newContactRoute({ name: 'Sam Organiser', email: 'sam@x.example' })).toBe('/new?name=Sam+Organiser&email=sam%40x.example');
    expect(newContactRoute({ name: 'zed@new.example', email: 'zed@new.example' })).toBe('/new?name=&email=zed%40new.example');
  });
});
