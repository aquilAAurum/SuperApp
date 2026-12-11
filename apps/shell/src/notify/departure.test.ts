import { describe, expect, it } from 'vitest';
import { buildDeparture, DEPARTURE_WINDOW_MS, syncDepartures, type DeparturePayload, type DeparturePort } from './departure.ts';
import { deliveryTime } from './policy.ts';

const at = (h: number, m: number, day = 10) => new Date(2026, 11, day, h, m).getTime();
const HOUR = 3600_000;
const ev = { key: 'ev42', title: 'Soccer practice', startMs: at(15, 0), location: '12 Main St, Milford MA' };

describe('buildDeparture (P24-L4, T-89)', () => {
  it('builds the alerts payload with redacted lock-screen text and expiry at start', () => {
    const p = buildDeparture(ev, { driveMin: 25, prepMin: 0 }, at(9, 0))!;
    expect(p.channel).toBe('alerts');
    expect(p.fireMs).toBe(at(14, 35));
    expect(p.timeoutAfterMs).toBe(25 * 60_000);
    expect(p.title).toBe('Soccer practice');
    expect(p.body).toBe('Leave by 2:35 · 25m drive');
    expect(p.publicTitle).toBe('Time to leave');
    expect(p.openLink).toBe('superapp://today/leave/ev42');
    expect(p.navigateLink).toBe('superapp://today/leave/ev42?go=navigate');
  });
  it('mentions prep when set', () => {
    expect(buildDeparture({ ...ev, startMs: at(9, 0) }, { driveMin: 25, prepMin: 15 }, at(6, 0))!.body).toBe('Leave by 8:20 · 25m drive + 15m prep');
  });
  it('leaks no place, attendee or note anywhere in the payload', () => {
    const p = buildDeparture({ ...ev, title: 'Dentist' }, { driveMin: 25, prepMin: 0 }, at(9, 0))!;
    const json = JSON.stringify(p);
    expect(json).not.toMatch(/Main|Milford|location|attendee|notes/i);
    expect(Object.keys(p).sort()).toEqual(['body', 'channel', 'exact', 'fireMs', 'key', 'navigateLink', 'nid', 'openLink', 'publicTitle', 'startMs', 'timeoutAfterMs', 'title']);
  });
  it('offers no Navigate link without a usable place', () => {
    for (const location of [undefined, null, '', '   ', '\r\n']) expect(buildDeparture({ ...ev, location }, { driveMin: 25, prepMin: 0 }, at(9, 0))!.navigateLink, String(location)).toBeNull();
  });
  it('truncates the title to 80 characters and strips control characters', () => {
    const p = buildDeparture({ ...ev, title: `A\r\n${'x'.repeat(200)}` }, { driveMin: 25, prepMin: 0 }, at(9, 0))!;
    expect(p.title.length).toBe(80);
    expect(p.title).not.toMatch(/[\r\n]/);
  });
  it('bypasses quiet hours: alerts are not held (ADR-015 #3)', () => {
    const p = buildDeparture({ ...ev, startMs: at(7, 10) }, { driveMin: 25, prepMin: 0 }, at(3, 0))!;
    const d = deliveryTime(p.channel, new Date(p.fireMs), { start: '22:00', end: '07:00' });
    expect(d.held).toBe(false);
    expect(d.at.getTime()).toBe(p.fireMs);
  });
  it('is skipped at or after the start, with nothing set, with a past leave time, or beyond 48 h', () => {
    expect(buildDeparture(ev, { driveMin: 25, prepMin: 0 }, ev.startMs)).toBeNull();
    expect(buildDeparture(ev, { driveMin: 0, prepMin: 0 }, at(9, 0))).toBeNull();
    expect(buildDeparture(ev, { driveMin: 25, prepMin: 0 }, at(14, 40))).toBeNull();
    expect(buildDeparture(ev, { driveMin: 25, prepMin: 0 }, ev.startMs - 25 * 60_000 - DEPARTURE_WINDOW_MS - 1)).toBeNull();
    expect(buildDeparture(ev, { driveMin: 25, prepMin: 0 }, ev.startMs - 25 * 60_000 - DEPARTURE_WINDOW_MS + 1)).not.toBeNull();
  });
  it('rejects unsafe keys', () => {
    expect(buildDeparture({ ...ev, key: 'a/b?x=1' }, { driveMin: 25, prepMin: 0 }, at(9, 0))).toBeNull();
  });
});

function fakePort(exact: boolean) {
  const calls = { scheduled: [] as DeparturePayload[], cancelled: [] as string[], exactChecks: 0 };
  const port: DeparturePort = {
    canScheduleExactAlarms: async () => (calls.exactChecks++, exact),
    scheduleDeparture: async (p) => (calls.scheduled.push(p), { exact: p.exact }),
    cancelDeparture: async (k) => void calls.cancelled.push(k),
  };
  return { port, calls };
}

describe('syncDepartures (P24-L5, T-88)', () => {
  const times = { driveMin: 25, prepMin: 0 };
  it('schedules exact when the permission is granted', async () => {
    const { port, calls } = fakePort(true);
    const r = await syncDepartures(port, [{ event: ev, times }], [], at(9, 0));
    expect(calls.scheduled.map((p) => p.exact)).toEqual([true]);
    expect(r).toMatchObject({ scheduled: 1, inexact: false, failed: 0, keys: ['ev42'] });
  });
  it('falls back to inexact and reports it when denied or revoked, without throwing', async () => {
    const { port, calls } = fakePort(false);
    const r = await syncDepartures(port, [{ event: ev, times }], [], at(9, 0));
    expect(calls.scheduled.map((p) => p.exact)).toEqual([false]);
    expect(r.inexact).toBe(true);
    expect(r.scheduled).toBe(1);
  });
  it('treats a failing permission check as denied', async () => {
    const { port, calls } = fakePort(true);
    port.canScheduleExactAlarms = async () => {
      throw new Error('boom');
    };
    const r = await syncDepartures(port, [{ event: ev, times }], [], at(9, 0));
    expect(calls.scheduled[0]!.exact).toBe(false);
    expect(r.inexact).toBe(true);
  });
  it('cancels stale alarms (removed, moved out of window, no drive time) and keeps current ones', async () => {
    const { port, calls } = fakePort(true);
    const r = await syncDepartures(port, [{ event: ev, times }, { event: { ...ev, key: 'gone' }, times: null }], ['ev42', 'gone', 'deleted'], at(9, 0));
    expect(calls.cancelled.sort()).toEqual(['deleted', 'gone']);
    expect(r.cancelled).toBe(2);
    expect(r.keys).toEqual(['ev42']);
  });
  it('one native failure does not stop the rest', async () => {
    const { port, calls } = fakePort(true);
    const base = port.scheduleDeparture;
    port.scheduleDeparture = async (p) => {
      if (p.key === 'bad') throw new Error('native');
      return base(p);
    };
    const r = await syncDepartures(port, [{ event: { ...ev, key: 'bad' }, times }, { event: ev, times }], [], at(9, 0));
    expect(r).toMatchObject({ scheduled: 1, failed: 1 });
    expect(calls.scheduled).toHaveLength(1);
  });
  it('does not check exact alarms when nothing is to be scheduled', async () => {
    const { port, calls } = fakePort(true);
    await syncDepartures(port, [], [], at(9, 0) - HOUR);
    expect(calls.exactChecks).toBe(0);
  });
});
