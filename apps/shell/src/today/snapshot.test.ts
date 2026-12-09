import { describe, expect, it } from 'vitest';
import type { AgendaItem, Glance } from './agenda.ts';
import { buildGlanceable, chipPublicText, cleanGlanceTitle, GLANCEABLE_KEYS, MAX_GLANCE_TITLE, MAX_SNAPSHOT_CHARS, readSnapshot, sanitizeGlanceable, snapshotOf } from './snapshot.ts';
import { CapabilityBroker } from '../native/CapabilityBroker.ts';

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

describe('Glanceable snapshot (ADR-021, P26-G1/G2, T-96/T-97)', () => {
  it('P26-G1: carries only the allowlisted keys, never notes, location or attendees (T-96)', () => {
    const g = buildGlanceable(
      [item({ title: 'Dentist', start: '2026-12-01T15:00', notes: 'SECRET-NOTE', location: '1 Private Rd', person: 'person000000001' } as Partial<AgendaItem>)],
      now,
      () => 25,
    )!;
    expect(g.snapshot).toEqual({ nextTitle: 'Dentist', timeLabel: '3:00 PM', leaveBy: '2:35 PM', updatedAt: String(now.getTime()) });
    expect(Object.keys(g.snapshot).every((k) => (GLANCEABLE_KEYS as readonly string[]).includes(k))).toBe(true);
    const wire = JSON.stringify(g.snapshot);
    for (const leak of ['SECRET-NOTE', 'Private Rd', 'person0']) expect(wire).not.toContain(leak);
  });

  it('picks the next upcoming timed block; skips started, all-day, deleted, done and phone-calendar items', () => {
    const g = buildGlanceable(
      [
        item({ title: 'Started', start: '2026-12-01T07:00' }),
        item({ title: 'All day', start: '2026-12-01T09:00', all_day: true }),
        item({ title: 'Deleted', start: '2026-12-01T08:00', deleted: true }),
        item({ title: 'Done', start: '2026-12-01T08:00', status: 'done' }),
        item({ title: 'Phone', start: '2026-12-01T08:00', source_app: 'calendar' }),
        item({ title: 'Later', start: '2026-12-01T11:00' }),
        item({ title: 'Soonest', start: '2026-12-01T09:05' }),
      ],
      now,
    )!;
    expect(g.snapshot.nextTitle).toBe('Soonest');
    expect(g.snapshot.timeLabel).toBe('9:05 AM');
    expect(g.snapshot.leaveBy).toBeUndefined();
    expect(buildGlanceable([item({ start: '2026-12-01T06:00' })], now)).toBeNull();
  });

  it('omits leaveBy once it has passed', () => {
    const g = buildGlanceable([item({ title: 'Soon', start: '2026-12-01T07:40' })], now, () => 25)!;
    expect(g.snapshot.leaveBy).toBeUndefined();
  });

  it('cuts the title to 60 characters and strips control and bidi characters', () => {
    expect(cleanGlanceTitle(`  ${'x'.repeat(100)}  `)).toHaveLength(MAX_GLANCE_TITLE);
    expect(cleanGlanceTitle('a‮b\nc\u0007d')).toBe('a b c d');
    const g = buildGlanceable([item({ title: 'y'.repeat(90), start: '2026-12-01T10:00' })], now)!;
    expect(g.snapshot.nextTitle.length).toBeLessThanOrEqual(60);
  });

  it('sanitizeGlanceable drops unknown keys at the native boundary', () => {
    const dirty = { nextTitle: 'A', timeLabel: '3:00 PM', updatedAt: '1', notes: 'leak' } as never;
    expect(Object.keys(sanitizeGlanceable(dirty)).sort()).toEqual(['nextTitle', 'timeLabel', 'updatedAt']);
  });

  it('T-97: the lock-screen text is only a time', () => {
    const base = { nextTitle: 'Dentist', timeLabel: '3:00 PM', updatedAt: '1' };
    expect(chipPublicText({ ...base, leaveBy: '2:35 PM' })).toBe('Leave 2:35 PM');
    expect(chipPublicText(base)).toBe('Next at 3:00 PM');
    expect(chipPublicText({ ...base, leaveBy: '2:35 PM' })).not.toContain('Dentist');
  });

  it('P26-G2: the broker wipe is a no-op off-device and never throws (sign-out)', async () => {
    const b = new CapabilityBroker();
    await expect(b.clearGlanceable()).resolves.toBeUndefined();
    await expect(b.updateGlanceable(buildGlanceable([item({ start: '2026-12-01T10:00' })], now)!)).resolves.toBeUndefined();
    await expect(b.setStatusChipEnabled(false)).resolves.toBeUndefined();
  });
});
