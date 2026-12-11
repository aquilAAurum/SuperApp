import { describe, expect, it } from 'vitest';
import { cleanMinutes, formatDriveVerdict, formatLeaveLine, fmtDuration, leaveTime, LeaveDriveStore, PREF_LEAVE_DRIVE, validLeaveMap } from './leave.ts';

const at = (h: number, m: number, day = 10) => new Date(2026, 11, day, h, m).getTime();
const MIN = 60_000;

describe('leaveTime (P24-L1, ADR-020 #1)', () => {
  it('subtracts drive only', () => expect(leaveTime(at(15, 0), 25, 0)).toBe(at(14, 35)));
  it('subtracts drive plus prep', () => expect(leaveTime(at(8, 20) + 40 * MIN, 25, 15)).toBe(at(8, 20)));
  it('crosses midnight to the previous day', () => expect(leaveTime(at(0, 10), 25, 0)).toBe(at(23, 45, 9)));
  it('clamps values above 240 to 240', () => expect(leaveTime(at(12, 0), 999, 0)).toBe(at(12, 0) - 240 * MIN));
  it('returns null with nothing set', () => expect(leaveTime(at(12, 0), 0, 0)).toBeNull());
  it('rejects invalid values', () => {
    for (const bad of [-1, 1.5, Number.NaN, Infinity]) expect(leaveTime(at(12, 0), bad, 0), String(bad)).toBeNull();
    expect(leaveTime(Number.NaN, 25, 0)).toBeNull();
  });
  it('cleanMinutes accepts 0..240 integers only', () => {
    expect(cleanMinutes(0)).toBe(0);
    expect(cleanMinutes(240)).toBe(240);
    expect(cleanMinutes(241)).toBe(240);
    expect(cleanMinutes('25')).toBeNull();
  });
});

describe('formatLeaveLine (P24-L2, D03 §A.1)', () => {
  const start = at(15, 0);
  it('drive only, AM/PM dropped when it matches the start period', () => {
    expect(formatLeaveLine({ startMs: start }, { driveMin: 25, prepMin: 0 }, at(9, 0))).toBe('Leave 2:35 · 25m drive (fixed)');
  });
  it('drive and prep', () => {
    expect(formatLeaveLine({ startMs: at(9, 0) }, { driveMin: 25, prepMin: 15 }, at(6, 0))).toBe('Leave 8:20 · 25m drive + 15m prep (fixed)');
  });
  it('keeps AM/PM when the period differs from the start', () => {
    expect(formatLeaveLine({ startMs: at(12, 10) }, { driveMin: 25, prepMin: 0 }, at(8, 0))).toBe('Leave 11:45 AM · 25m drive (fixed)');
  });
  it('long durations read 1h 5m / 2h', () => {
    expect(fmtDuration(65)).toBe('1h 5m');
    expect(fmtDuration(120)).toBe('2h');
    expect(formatLeaveLine({ startMs: start }, { driveMin: 120, prepMin: 0 }, at(9, 0))).toBe('Leave 1:00 · 2h drive (fixed)');
  });
  it('says now once the leave time has passed and before the start', () => {
    expect(formatLeaveLine({ startMs: start }, { driveMin: 25, prepMin: 0 }, at(14, 40))).toBe('Leave now · 25m drive (fixed)');
  });
  it('null at or after the start, or with nothing set', () => {
    expect(formatLeaveLine({ startMs: start }, { driveMin: 25, prepMin: 0 }, start)).toBeNull();
    expect(formatLeaveLine({ startMs: start }, { driveMin: 25, prepMin: 0 }, start + MIN)).toBeNull();
    expect(formatLeaveLine({ startMs: start }, { driveMin: 0, prepMin: 0 }, at(9, 0))).toBeNull();
  });
});

describe('formatDriveVerdict', () => {
  it('maps causes to owner words', () => {
    expect(formatDriveVerdict({ verdict: 'likely', why: 'Snow likely' })).toBe('Snow: allow extra time');
    expect(formatDriveVerdict({ verdict: 'warning', why: 'Freezing rain' })).toBe('Icy roads: allow extra time');
    expect(formatDriveVerdict({ verdict: 'heads_up', why: 'Dense fog' })).toBe('Poor visibility: allow extra time');
    expect(formatDriveVerdict({ verdict: 'heads_up', why: 'Strong wind' })).toBe('Check the drive');
  });
  it('is null when the drive is fine', () => {
    expect(formatDriveVerdict({ verdict: 'ok' })).toBeNull();
    expect(formatDriveVerdict(null)).toBeNull();
  });
});

describe('LeaveDriveStore (ADR-020 #3, E-3)', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { m, getPref: async (k: string) => m.get(k) ?? null, setPref: async (k: string, v: string) => void m.set(k, v) };
  };
  const NOW = at(12, 0);

  it('saves, reads back under one key, and removes on 0/0', async () => {
    const p = mem();
    const s = new LeaveDriveStore(p, () => NOW);
    expect(await s.set('42', { driveMin: 25, prepMin: 15 })).toBe(true);
    expect(await s.get('42')).toEqual({ driveMin: 25, prepMin: 15 });
    expect([...p.m.keys()]).toEqual([PREF_LEAVE_DRIVE]);
    expect(await new LeaveDriveStore(p, () => NOW).get('42')).toEqual({ driveMin: 25, prepMin: 15 });
    await s.set('42', { driveMin: 0, prepMin: 0 });
    expect(await s.get('42')).toBeNull();
  });
  it('rejects invalid ids and minutes; stores no title or place', async () => {
    const p = mem();
    const s = new LeaveDriveStore(p, () => NOW);
    expect(await s.set('bad id!', { driveMin: 25, prepMin: 0 })).toBe(false);
    expect(await s.set('1', { driveMin: -5, prepMin: 0 })).toBe(false);
    await s.set('1', { driveMin: 25, prepMin: 0 }, NOW);
    expect(Object.keys(JSON.parse(p.m.get(PREF_LEAVE_DRIVE)!)['1']).sort()).toEqual(['driveMin', 'endMs', 'prepMin', 'updatedAt']);
  });
  it('prunes entries that ended more than 30 days ago', async () => {
    const s = new LeaveDriveStore(mem(), () => NOW);
    await s.set('old', { driveMin: 10, prepMin: 0 }, NOW - 31 * 24 * 3600_000);
    await s.set('recent', { driveMin: 10, prepMin: 0 }, NOW - 29 * 24 * 3600_000);
    expect(await s.prune()).toBe(1);
    expect(await s.get('old')).toBeNull();
    expect(await s.get('recent')).not.toBeNull();
  });
  it('clear wipes everything (sign-out)', async () => {
    const s = new LeaveDriveStore(mem(), () => NOW);
    await s.set('1', { driveMin: 10, prepMin: 0 });
    await s.clear();
    expect(await s.get('1')).toBeNull();
  });
  it('survives corrupt storage', async () => {
    const p = mem();
    p.m.set(PREF_LEAVE_DRIVE, '{not json');
    expect(await new LeaveDriveStore(p, () => NOW).get('1')).toBeNull();
    expect(validLeaveMap({ '1': { driveMin: 999, prepMin: 0 }, '2': 'x', '3 4': { driveMin: 5, prepMin: 0 } })).toEqual({ '1': { driveMin: 240, prepMin: 0, updatedAt: 0 } });
  });
});
