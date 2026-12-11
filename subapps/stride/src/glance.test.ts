import { describe, expect, it } from 'vitest';
import { buildAgenda, buildGlance, publish, type GlanceData } from './glance.ts';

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
    };
    return { data, calls };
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
});
