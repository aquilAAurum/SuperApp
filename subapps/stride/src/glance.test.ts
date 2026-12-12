import { describe, expect, it } from 'vitest';
import { buildAgenda, buildGlance, publish, staleAgenda, type GlanceData } from './glance.ts';

const input = { today: '2028-01-10', eventName: 'Boston Marathon 2028', weekN: 3, totalWeeks: 70, plannedToday: 1, openProposals: 0 };

describe('Today glance (ST-5, T-105)', () => {
  it('is neutral when nothing is open', () => {
    const g = buildGlance(input);
    expect(g).toMatchObject({ app_id: 'stride', key: 'today', date: '2028-01-10', title: 'Stride', value: 1, unit: 'session' });
    expect(g.detail).toBe('Week 3 of 70 · 1 planned');
  });

  it('only says a suggestion is waiting when a proposal is open', () => {
    const g = buildGlance({ ...input, openProposals: 2 });
    expect(g.detail).toBe('A suggestion is waiting for you.');
    expect(JSON.stringify(g)).not.toMatch(/pain|hamstring|knee|weight|kg|lb|body|clinician/i);
  });

  it('handles rest days and plurals within schema limits', () => {
    expect(buildGlance({ ...input, plannedToday: 0 }).detail).toContain('rest day');
    expect(buildGlance({ ...input, plannedToday: 2 }).unit).toBe('sessions');
    expect(buildGlance(input).title.length).toBeLessThanOrEqual(60);
  });
});

describe('soft agenda projection', () => {
  it('projects a timed session as a low-priority focus block', () => {
    const a = buildAgenda({ id: 's1', date: '2028-01-10', name: 'Easy Run', minutes: 40, hour: 17 });
    expect(a).toMatchObject({ kind: 'focus', source_app: 'stride', source_key: 'stride:session:s1', start: '2028-01-10T17:00', end: '2028-01-10T17:40', all_day: false, status: 'open', priority: 0 });
  });

  it('is all-day without an hour, and maps logged/skipped to done/skipped', () => {
    expect(buildAgenda({ id: 's2', date: '2028-01-10', name: 'Core', minutes: 35 })).toMatchObject({ start: '2028-01-10', all_day: true });
    expect(buildAgenda({ id: 's2', date: '2028-01-10', name: 'Core', minutes: 35, status: 'logged' }).status).toBe('done');
    expect(buildAgenda({ id: 's2', date: '2028-01-10', name: 'Core', minutes: 35, status: 'skipped' }).status).toBe('skipped');
  });
});

describe('publish', () => {
  function fake() {
    const store: Record<string, { id: string; [k: string]: unknown }[]> = { core_glances: [], core_agenda: [] };
    const calls: string[] = [];
    const data: GlanceData = {
      list: async (c) => ({ items: store[c]! }),
      create: async (c, d) => {
        calls.push(`create:${c}`);
        const record = { id: `r${store[c]!.length}`, ...d };
        store[c]!.push(record);
        return { record };
      },
      update: async (c, id, d) => {
        calls.push(`update:${c}`);
        const r = store[c]!.find((x) => x.id === id)!;
        Object.assign(r, d);
        return { record: r };
      },
      delete: async (c, id) => {
        calls.push(`delete:${c}`);
        store[c] = store[c]!.filter((x) => x.id !== id);
        return { pending: false };
      },
    };
    return { data, calls, store };
  }
  const session = { id: 's1', date: '2028-01-10', name: 'Easy Run', minutes: 40, hour: 17 };

  it('creates once, is idempotent, and updates on change', async () => {
    const { data, calls } = fake();
    await publish(data, input, [session]);
    expect(calls).toEqual(['create:core_glances', 'create:core_agenda']);
    await publish(data, input, [session]);
    expect(calls).toHaveLength(2);
    await publish(data, { ...input, openProposals: 1 }, [{ ...session, status: 'logged' }]);
    expect(calls.slice(2)).toEqual(['update:core_glances', 'update:core_agenda']);
  });

  // Nick 2026-12-12: "When a Stride exercise is moved, the Agenda item doesn't move."
  it('moves the Agenda row when today\'s session is flipped to tomorrow, and adds the session flipped in', async () => {
    const { data, calls, store } = fake();
    const tue = { id: 's2', date: '2028-01-11', name: 'Core', minutes: 35 };
    await publish(data, input, [session], [session, tue]);
    expect(store.core_agenda).toHaveLength(1);
    // Flip: s1 goes to Tuesday, s2 comes to Monday (impact.moveSession keeps both ids).
    const moved = { ...session, date: '2028-01-11' };
    const came = { ...tue, date: '2028-01-10' };
    calls.length = 0;
    await publish(data, input, [came], [moved, came]);
    expect(calls).toEqual(['create:core_agenda', 'update:core_agenda']);
    const byKey = Object.fromEntries(store.core_agenda!.map((r) => [r.source_key, r.start]));
    expect(byKey).toEqual({ 'stride:session:s1': '2028-01-11T17:00', 'stride:session:s2': '2028-01-10' });
    // Nothing left on Monday for the moved session, and a second publish changes nothing.
    calls.length = 0;
    await publish(data, input, [came], [moved, came]);
    expect(calls).toEqual([]);
  });

  it('removes a row from today on whose session left the plan, and never touches past rows', async () => {
    const { data, store } = fake();
    store.core_agenda!.push({ id: 'old', source_app: 'stride', source_key: 'stride:session:gone-past', start: '2028-01-03' });
    await publish(data, input, [session], [session]);
    await publish(data, input, [], []);
    expect(store.core_agenda!.map((r) => r.id)).toEqual(['old']);
  });

  it('keeps working without a delete method (the row then stays) and without a plan (today only, as before)', async () => {
    const { data, store } = fake();
    await publish(data, input, [session], [session]);
    const { delete: _drop, ...noDelete } = data;
    await publish(noDelete, input, [], []);
    expect(store.core_agenda).toHaveLength(1);
    await publish(data, input, [], undefined);
    expect(store.core_agenda).toHaveLength(1);
  });
});

describe('staleAgenda', () => {
  const today = '2028-01-10';
  const rows = [
    { id: 'a', source_key: 'stride:session:s1', start: '2028-01-10T17:00' },
    { id: 'b', source_key: 'stride:session:s2', start: '2028-01-12' },
    { id: 'c', source_key: 'stride:session:s3', start: '2028-01-09' },
    { id: 'd', source_key: 'other:thing', start: '2028-01-10' },
    { id: 'e', source_key: 'stride:session:s4', start: '2028-01-10', deleted: true },
  ];
  it('moves rows whose session changed day, drops orphans from today on, and skips history, foreign and deleted rows', () => {
    const plan = [
      { id: 's1', date: '2028-01-13', name: 'Easy Run', minutes: 40, hour: 17 },
      { id: 's3', date: '2028-01-14', name: 'Long Run', minutes: 90 },
    ];
    const r = staleAgenda(rows, plan, today, new Set());
    expect(r.move.map((m) => [m.row.id, m.want.start])).toEqual([['a', '2028-01-13T17:00']]);
    expect(r.drop.map((x) => x.id)).toEqual(['b']);
  });
  it('leaves rows just published for today alone', () => {
    const r = staleAgenda(rows, [], today, new Set(['stride:session:s1', 'stride:session:s2']));
    expect(r.move).toEqual([]);
    expect(r.drop).toEqual([]);
  });
});
