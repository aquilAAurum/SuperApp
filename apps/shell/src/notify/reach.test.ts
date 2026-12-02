import { describe, expect, it } from 'vitest';
import { reachPiles, type AgendaItem } from '../today/agenda.ts';
import { DEFAULT_QUIET_HOURS } from './policy.ts';
import { reachNudge, reachPersonOf, validReach } from './reach.ts';

const now = new Date(2026, 11, 2, 8, 30);
const item = (title: string, start: string, person: string, notes = ''): AgendaItem => ({ id: `r${person}`, kind: 'task', title, start, all_day: true, status: 'open', source_app: 'contacts', person, notes });
const piles = reachPiles([item('Reach out to Ben Okafor', '2026-11-20', 'person000000001'), item('Reach out to Joey Li', '2026-12-02', 'person000000002', 'No touch logged yet')], now);

describe('daily reach-out reminder (R3 S4)', () => {
  it('is off by default and validates the time', () => {
    expect(validReach(null)).toEqual({ on: false, time: '10:00' });
    expect(validReach({ on: true, time: '25:00' })).toEqual({ on: true, time: '10:00' });
    expect(reachNudge(piles, { on: false, time: '10:00' }, now, DEFAULT_QUIET_HOURS)).toBeNull();
  });

  it('names whoever waited longest, today if the time is still ahead, with two actions', () => {
    const n = reachNudge(piles, { on: true, time: '10:00' }, now, DEFAULT_QUIET_HOURS)!;
    expect(n).toMatchObject({ personId: 'person000000001', name: 'Ben Okafor', title: 'Supra: Reach out to Ben O.', body: '12 days overdue · 1 more waiting.', deepLink: 'superapp://shell/person/person000000001' });
    expect(n.at).toEqual(new Date(2026, 11, 2, 10, 0));
    expect(n.actions.map((a) => a.id)).toEqual(['logged', 'message']);
    expect(reachPersonOf(n.deepLink)).toBe('person000000001');
  });

  it('moves to tomorrow once the time has passed, and respects quiet hours', () => {
    expect(reachNudge(piles, { on: true, time: '08:00' }, now, DEFAULT_QUIET_HOURS)!.at).toEqual(new Date(2026, 11, 3, 8, 0));
    expect(reachNudge(piles, { on: true, time: '06:00' }, now, DEFAULT_QUIET_HOURS)!.at).toEqual(new Date(2026, 11, 3, 7, 0)); // quiet until 07:00
    expect(reachNudge({ aging: [], stale: [] }, { on: true, time: '10:00' }, now, DEFAULT_QUIET_HOURS)).toBeNull();
  });
});
