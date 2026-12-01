import { describe, expect, it } from 'vitest';
import { matchPerson, parseQuickAdd } from './grammar.ts';

// Saturday 28 Nov 2026, 10:02.
const now = new Date(2026, 10, 28, 10, 2);
const people = [
  { id: 'p1', displayName: 'Ava Torres' },
  { id: 'p2', displayName: 'Ben Okafor' },
  { id: 'p3', displayName: 'Ben Stiles' },
];

describe('quick-add grammar (I-14)', () => {
  it('reads day, time, length, buffer and category, and leaves the title', () => {
    const p = parseQuickAdd('Dentist tomorrow 3:30pm for 45m +15m drive #partner', now);
    expect(p).toMatchObject({ title: 'Dentist', kind: 'event', day: '2026-11-29', timeMin: 15 * 60 + 30, durationMin: 45, buffer: { minutes: 15, label: 'Drive' }, category: 'partner', fyi: false });
    expect(p.chips).toEqual(['Tomorrow', '15:30', '45 min', '+15 min drive', '#partner']);
  });

  it('understands 24-hour times, noon, weekdays and hours', () => {
    expect(parseQuickAdd('Standup at 09:15', now)).toMatchObject({ title: 'Standup', timeMin: 555, day: null, kind: 'event' });
    expect(parseQuickAdd('Lunch with Sam noon', now)).toMatchObject({ title: 'Lunch with Sam', timeMin: 720 });
    expect(parseQuickAdd('Soccer monday 5pm for 1h30', now)).toMatchObject({ title: 'Soccer', day: '2026-11-30', timeMin: 17 * 60, durationMin: 90 });
    expect(parseQuickAdd('Brunch saturday 11am', now)).toMatchObject({ day: '2026-11-28' }); // today counts
    expect(parseQuickAdd('Midnight snack 12am', now).timeMin).toBe(0);
  });

  it('links "call <name>" to one contact, and only when the name is unambiguous', () => {
    expect(parseQuickAdd('call ava friday', now, people)).toMatchObject({ title: 'Call Ava Torres', kind: 'task', day: '2026-12-04', person: { id: 'p1' } });
    expect(parseQuickAdd('text Ben Okafor about the trip', now, people)).toMatchObject({ title: 'Text Ben Okafor about the trip', person: { id: 'p2' } });
    expect(parseQuickAdd('call ben', now, people)).toMatchObject({ title: 'call ben', person: null, kind: null });
    expect(matchPerson('a', people)).toBeNull();
  });

  it('reads reminders and focus blocks', () => {
    expect(parseQuickAdd('remind me to pay rent 5pm', now)).toMatchObject({ title: 'pay rent', kind: 'reminder', timeMin: 17 * 60 });
    expect(parseQuickAdd('focus 2h', now)).toMatchObject({ title: 'Focus', kind: 'focus', durationMin: 120 });
    expect(parseQuickAdd('Focus on the budget at 14:00 for 90m', now)).toMatchObject({ title: 'Focus on the budget', kind: 'focus', timeMin: 840, durationMin: 90 });
  });

  it('leaves text alone when nothing matches, and refuses impossible values', () => {
    expect(parseQuickAdd('Buy milk', now)).toMatchObject({ title: 'Buy milk', kind: null, day: null, timeMin: null, chips: [] });
    expect(parseQuickAdd('Room 13:75', now).timeMin).toBeNull();
    expect(parseQuickAdd('Meet 13pm', now).timeMin).toBeNull();
    expect(parseQuickAdd('Trip +500m drive', now).buffer).toBeNull();
    expect(parseQuickAdd('Read #fyi', now)).toMatchObject({ category: 'fyi', fyi: true, title: 'Read' });
  });
});
