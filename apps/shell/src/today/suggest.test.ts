import { describe, expect, it } from 'vitest';
import { planDay, reachPiles, type AgendaItem, type Glance } from './agenda.ts';
import { suggestBlocks } from './suggest.ts';

const DAY = '2026-11-28';
const at = (h: number, m = 0) => new Date(2026, 10, 28, h, m);
const item = (over: Partial<AgendaItem>): AgendaItem => ({ id: Math.random().toString(36).slice(2), kind: 'event', title: 'x', start: DAY, source_app: 'shell', status: 'open', ...over });
const eatwell: Glance = { id: 'g', app_id: 'eatwell', key: 'intake', date: DAY, title: 'Eaten today', value: 400 };
const ben = item({ kind: 'task', title: 'Reach out to Ben Okafor', start: '2026-11-20', all_day: true, source_app: 'contacts', person: 'person000000001' });
const joey = item({ kind: 'task', title: 'Reach out to Joey Li', start: DAY, all_day: true, source_app: 'contacts', person: 'person000000002', notes: 'No touch logged yet' });

function run(items: AgendaItem[], now: Date, glances: Glance[] = [eatwell], dismissed: string[] = []) {
  return suggestBlocks(planDay(items, DAY, now), reachPiles(items, now), glances, now, new Set(dismissed));
}

describe('suggested blocks (ADR-012 #5)', () => {
  it('suggests lunch in free lunchtime and a call with whoever waited longest', () => {
    const s = run([ben, joey, item({ title: 'Standup', start: `${DAY}T09:00`, end: `${DAY}T09:30` })], at(10, 2));
    expect(s.map((x) => [x.key, x.title, x.startMin, x.endMin])).toEqual([
      ['reach:person000000001', 'Call Ben O.', 610, 625],
      ['lunch', 'Lunch', 720, 750],
    ]);
    expect(s[0]).toMatchObject({ kind: 'task', reason: '8 days overdue', deepLink: 'superapp://contacts/person/person000000001' });
  });

  it('skips busy lunchtime, no EatWell, past times and dismissed suggestions', () => {
    const busy = item({ title: 'Lunch meeting', start: `${DAY}T12:00`, end: `${DAY}T13:30` });
    expect(run([busy], at(10)).map((x) => x.key)).toEqual([]);
    expect(run([], at(10), []).map((x) => x.key)).toEqual([]);
    expect(run([], at(14)).map((x) => x.key)).toEqual([]);
    expect(run([ben, joey], at(10), [eatwell], ['lunch', 'reach:person000000001']).map((x) => x.title)).toEqual(['Call Joey L.']);
  });

  it('does not put two suggestions in the same minutes, and nothing after 20:00 or on other days', () => {
    const s = run([ben, item({ title: 'Busy', start: `${DAY}T10:00`, end: `${DAY}T12:00` }), item({ title: 'Busy', start: `${DAY}T12:30`, end: `${DAY}T21:00` })], at(10));
    expect(s.map((x) => [x.title, x.startMin])).toEqual([['Lunch', 720]]); // the call has no room left
    expect(run([ben], at(20, 30), [])).toEqual([]);
    expect(suggestBlocks(planDay([ben], '2026-11-29', at(10)), reachPiles([ben], at(10)), [eatwell], at(10), new Set())).toEqual([]);
  });
});
