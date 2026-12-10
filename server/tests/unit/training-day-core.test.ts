import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
type Row = Record<string, unknown>;
const lib = require('../../pb_hooks/lib/training-day-core.js') as {
  summarizeTrainingDay(date: string, activities: Row[], readiness: Row | null, recovery: Row | null, tomorrow: Row[]): Row | null;
  hasSignal(row: Row | null): boolean;
  addDays(date: string, n: number): string;
  FIELDS: string[];
};

const D = '2026-12-01';
const run = (min: number, o: Row = {}): Row => ({ start: `${D}T07:00:00Z`, sport: 'run', category: 'cardio', duration_s: min * 60, distance_m: min * 170, kcal: min * 10, ...o });
const lift = (min: number, o: Row = {}): Row => ({ start: `${D}T18:00:00Z`, sport: 'strength', category: 'strength', duration_s: min * 60, kcal: min * 6, ...o });

describe('core_training_day projection (T-114)', () => {
  it('sums live same-day activities and ignores deleted and other-day rows', () => {
    const row = lib.summarizeTrainingDay(D, [run(30), run(20, { start: `${D}T17:00:00Z` }), lift(25), run(99, { deleted: true }), run(99, { start: '2026-11-30T07:00:00Z' })], null, null, []);
    expect(row).toMatchObject({ date: D, run_minutes: 50, run_distance_m: 8500, strength_minutes: 25, active_kcal: 650, session_kind: 'mixed' });
  });

  it('derives session_kind', () => {
    const kind = (a: Row[]) => lib.summarizeTrainingDay(D, a, null, null, [])!.session_kind;
    expect(kind([])).toBe('rest');
    expect(kind([run(30)])).toBe('cardio');
    expect(kind([lift(30)])).toBe('strength');
    expect(kind([run(30), lift(30)])).toBe('mixed');
  });

  it('derives recovery_state and protein_g_per_kg in priority order', () => {
    const st = (a: Row[], r: Row | null) => lib.summarizeTrainingDay(D, a, r, null, [])!;
    expect(st([], null)).toMatchObject({ recovery_state: 'normal', protein_g_per_kg: 1.6 });
    expect(st([lift(20)], null)).toMatchObject({ recovery_state: 'elevated_protein', protein_g_per_kg: 1.9 });
    expect(st([run(60)], null)).toMatchObject({ recovery_state: 'elevated_protein', protein_g_per_kg: 1.9 });
    expect(st([run(59)], null)).toMatchObject({ recovery_state: 'normal' });
    expect(st([], { fatigue: 4 })).toMatchObject({ recovery_state: 'maintenance', protein_g_per_kg: 1.7 });
    expect(st([], { sleep_q: 2 })).toMatchObject({ recovery_state: 'maintenance' });
    expect(st([], { sleep_q: 3, fatigue: 3 })).toMatchObject({ recovery_state: 'normal' });
    expect(st([lift(30)], { fatigue: 5 })).toMatchObject({ recovery_state: 'elevated_protein' });
    expect(st([], { regions: [{ region: 'knee', pain: 5 }] })).toMatchObject({ recovery_state: 'repair', protein_g_per_kg: 2 });
    expect(st([], { regions: [{ region: 'calf', severity: 6 }] })).toMatchObject({ recovery_state: 'repair' });
    expect(st([], { regions: [{ region: 'calf', pain: 2, sharp: true }] })).toMatchObject({ recovery_state: 'repair' });
    expect(st([lift(60)], { regions: { knee: { pain: 7 } } })).toMatchObject({ recovery_state: 'repair' });
    expect(st([], { regions: [{ region: 'calf', pain: 4 }] })).toMatchObject({ recovery_state: 'normal' });
  });

  it('extracts sleep, fatigue and tomorrow long run', () => {
    const tomorrow = [{ start: '2026-12-02T07:00:00Z', category: 'cardio', duration_s: 45 * 60 }, { start: '2026-12-02T07:00:00Z', category: 'cardio', duration_s: 95 * 60 }, { category: 'strength', duration_s: 120 * 60 }];
    const row = lib.summarizeTrainingDay(D, [], { sleep_q: 4, fatigue: 2 }, { sleep_min: 431 }, tomorrow)!;
    expect(row).toMatchObject({ sleep_q: 4, fatigue: 2, sleep_min: 431, tomorrow_long_run_min: 95 });
    const none = lib.summarizeTrainingDay(D, [], null, null, [{ category: 'cardio', duration_s: 59 * 60 }])!;
    expect(none).toMatchObject({ sleep_q: null, fatigue: null, sleep_min: null, tomorrow_long_run_min: 0 });
    expect(lib.hasSignal(none)).toBe(false);
    expect(lib.hasSignal(row)).toBe(true);
  });

  it('never carries pain notes, region text or other free text: only the declared numeric fields', () => {
    const row = lib.summarizeTrainingDay(D, [run(30, { notes: 'left knee twinge', title: 'Secret' })], { sleep_q: 3, regions: [{ region: 'left knee', note: 'sharp stabbing pain', pain: 6 }], image_file: 'scan.png' }, null, [])!;
    expect(Object.keys(row).sort()).toEqual([...lib.FIELDS].sort());
    expect(JSON.stringify(row)).not.toMatch(/knee|stabbing|Secret|scan|twinge/);
  });

  it('rejects an invalid date and adds days across month ends', () => {
    expect(lib.summarizeTrainingDay('bogus', [], null, null, [])).toBeNull();
    expect(lib.addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(lib.addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
