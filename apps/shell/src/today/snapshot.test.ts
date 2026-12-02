import { describe, expect, it } from 'vitest';
import type { AgendaItem, Glance } from './agenda.ts';
import { MAX_SNAPSHOT_CHARS, readSnapshot, snapshotOf } from './snapshot.ts';

const now = new Date(2026, 11, 1, 7, 30);
const item = (over: Partial<AgendaItem>): AgendaItem => ({ id: Math.random().toString(36).slice(2, 17).padEnd(15, 'x'), kind: 'event', title: 't', start: '2026-12-01T09:00', source_app: 'shell', status: 'open', ...over });

describe('Today snapshot (R3 S2)', () => {
  it("keeps today's and tomorrow's items and older open tasks; never calendar events", () => {
    const items = [
      item({ title: 'Standup' }),
      item({ title: 'Tomorrow', start: '2026-12-02T10:00' }),
      item({ title: 'Next week', start: '2026-12-08T10:00' }),
      item({ title: 'Reach out to Ben', kind: 'task', start: '2026-11-20', person: 'person000000001' }),
      item({ title: 'Done old task', kind: 'task', start: '2026-11-20', status: 'done' }),
      item({ title: 'Old event', start: '2026-11-20T10:00' }),
      item({ title: 'Dentist (phone calendar)', source_app: 'calendar' }),
      item({ title: 'Deleted', deleted: true }),
    ];
    const glances: Glance[] = [{ id: 'g1', app_id: 'eatwell', key: 'intake', date: '2026-12-01', title: 'Eaten', value: 400 }, { id: 'g2', app_id: 'eatwell', key: 'intake', date: '2026-11-30', title: 'Old' }];
    const s = readSnapshot(snapshotOf(items, glances, now), now)!;
    expect(s.items.map((i) => i.title).sort()).toEqual(['Reach out to Ben', 'Standup', 'Tomorrow']);
    expect(s.glances.map((g) => g.id)).toEqual(['g1']);
    expect(JSON.stringify(s)).not.toContain('Dentist');
  });

  it('is never shown on another day, or when malformed or tampered with', () => {
    const raw = snapshotOf([item({})], [], now);
    expect(readSnapshot(raw, new Date(2026, 11, 2, 7))).toBeNull();
    expect(readSnapshot('{"v":1,"day":"2026-12-01","items":"x","glances":[]}', now)).toBeNull();
    expect(readSnapshot('not json', now)).toBeNull();
    expect(readSnapshot(null, now)).toBeNull();
    expect(readSnapshot(JSON.stringify({ v: 1, day: '2026-12-01', items: [{ id: 'a', title: 'x', start: '2026-12-01', source_app: 'calendar' }], glances: [] }), now)!.items).toEqual([]);
  });

  it('stays under the size cap, dropping the oldest overdue items first', () => {
    const many = Array.from({ length: 2000 }, (_, n) => item({ title: `Task ${n} ${'x'.repeat(60)}`, kind: 'task', start: `2026-11-${String(1 + (n % 29)).padStart(2, '0')}` }));
    const raw = snapshotOf([item({ title: 'Standup' }), ...many], [], now);
    expect(raw.length).toBeLessThanOrEqual(MAX_SNAPSHOT_CHARS);
    expect(readSnapshot(raw, now)!.items.map((i) => i.title)).toContain('Standup');
  });
});
