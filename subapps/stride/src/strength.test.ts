import { describe, expect, it } from 'vitest';
import { MAX_CUE_LENGTH, SEED_TEMPLATES, describeSuggestion, kgToLb, lbToKg, nextStepSuggestion, prepopulateFromHistory, type ExerciseLog, type Onset, type WorkoutLog } from './strength.ts';

const rdl = (sets: [number, number, number | null][], extra: Partial<ExerciseLog> = {}): ExerciseLog => ({
  exercise: 'Romanian Deadlift',
  regions: ['hamstring', 'lower back'],
  sets: sets.map(([reps, lb, rpe]) => ({ reps, load_kg: lbToKg(lb), rpe })),
  ...extra,
});

describe('seed templates (ST-9)', () => {
  it('ships the three marathon-durability templates', () => {
    expect(SEED_TEMPLATES.map((t) => t.name)).toEqual(['Lower Body & Posterior Chain', 'Upper Push/Pull', "Runner's Core & Single-Leg Stability"]);
  });
  it('gives every exercise a one-line, offline form and isolation cue', () => {
    for (const t of SEED_TEMPLATES) {
      expect(t.exercises.length).toBeGreaterThanOrEqual(5);
      for (const e of t.exercises) {
        expect(e.cue.length, e.exercise).toBeGreaterThan(20);
        expect(e.cue.length, e.exercise).toBeLessThanOrEqual(MAX_CUE_LENGTH);
        expect(e.cue, e.exercise).not.toMatch(/[\n<>]|https?:/);
        expect(e.regions.length, e.exercise).toBeGreaterThan(0);
      }
      expect(new Set(t.exercises.map((e) => e.id)).size).toBe(t.exercises.length);
    }
  });
  it('includes the marathon calf and Achilles movement', () => {
    const calf = SEED_TEMPLATES[0]!.exercises.find((e) => e.id === 'calf-raise')!;
    expect(calf.cue).toContain('Achilles');
  });
});

describe('prepopulateFromHistory', () => {
  const t = SEED_TEMPLATES[0]!;
  const log = (date: string, completed: boolean, lb: number, reps = 8): WorkoutLog => ({ templateId: t.id, date, completed, exercises: [rdl([[reps, lb, 7], [reps, lb, 7], [reps, lb, 8]])] });

  it('copies the exact sets, reps, load and RPE from the most recent completed session', () => {
    const out = prepopulateFromHistory(t, [log('2026-11-20', true, 125), log('2026-12-01', true, 135), log('2026-12-05', false, 200)]);
    const first = out[0]!;
    expect(first.from).toBe('2026-12-01');
    expect(first.sets).toHaveLength(3);
    expect(first.sets.map((s) => [s.reps, kgToLb(s.load_kg!), s.rpe])).toEqual([[8, 135, 7], [8, 135, 7], [8, 135, 8]]);
    expect(first.sets.every((s) => !('done' in s) || s.done !== true)).toBe(true);
  });

  it('returns copies, not references, and leaves unknown exercises empty with a 3 x 8 hint', () => {
    const past = [log('2026-12-01', true, 135)];
    const out = prepopulateFromHistory(t, past);
    out[0]!.sets[0]!.reps = 99;
    expect(past[0]!.exercises[0]!.sets[0]!.reps).toBe(8);
    expect(out[1]!.sets).toEqual([]);
    expect(out[1]!.from).toBeNull();
    expect(out[0]!.placeholder).toBe('3 x 8');
    expect(prepopulateFromHistory(t, [])[0]).toMatchObject({ sets: [], from: null });
  });
});

describe('nextStepSuggestion (double progression)', () => {
  const clean = rdl([[8, 135, 7], [8, 135, 7], [8, 135, 8]]);

  it('offers +5 lb or +1 rep when RPE <= 8 and nothing is flagged', () => {
    const s = nextStepSuggestion(clean, []);
    expect(s.action).toBe('progress');
    expect(s.options.map((o) => [o.kind, o.load_lb, o.reps, o.sets])).toEqual([['load', 140, 8, 3], ['reps', 135, 9, 3]]);
    expect(describeSuggestion(clean, s)).toBe('Last: 3x8 @ 135 lb (RPE 8) -> Try 140 lb or 3x9');
  });

  it('uses the smaller +2.5 lb step under 100 lb and offers only reps for bodyweight work', () => {
    expect(nextStepSuggestion(rdl([[10, 45, 6]]), []).options[0]).toMatchObject({ kind: 'load', load_lb: 47.5 });
    const bw: ExerciseLog = { exercise: 'Dead Bug', sets: [{ reps: 10, load_kg: null, rpe: 6 }] };
    const s = nextStepSuggestion(bw, []);
    expect(s.options).toHaveLength(1);
    expect(s.options[0]).toMatchObject({ kind: 'reps', reps: 11, load_kg: null });
  });

  it('holds when RPE is above 8 or missing, and when there is nothing to go on', () => {
    expect(nextStepSuggestion(rdl([[8, 135, 9]]), [])).toMatchObject({ action: 'hold', options: [] });
    expect(nextStepSuggestion(rdl([[8, 135, null]]), [])).toMatchObject({ action: 'hold', options: [] });
    expect(nextStepSuggestion({ exercise: 'x', sets: [] }, [])).toMatchObject({ action: 'hold' });
  });

  it('holds with no progression when discomfort was flagged on the movement, in the log or recent onsets', () => {
    const inLog = nextStepSuggestion(rdl([[8, 135, 6]], { onsets: [{ kind: 'discomfort', region: 'hamstring', severity: 3, exercise: 'Romanian Deadlift' }] }), []);
    expect(inLog).toMatchObject({ action: 'hold', options: [] });
    expect(inLog.reason).toContain('135 lb');
    const recent: Onset[] = [{ kind: 'discomfort', region: 'Lower Back', severity: 2 }];
    expect(nextStepSuggestion(clean, recent)).toMatchObject({ action: 'hold', options: [] });
  });

  it('deloads and shows the clinician line for pain, severity >= 7, Sharp or Joint', () => {
    for (const onset of [
      { kind: 'pain', region: 'hamstring', severity: 4 },
      { kind: 'soreness', region: 'hamstring', severity: 8 },
      { kind: 'discomfort', region: 'hamstring', severity: 3, sharp: true },
      { kind: 'discomfort', region: 'lower back', severity: 3, joint: true },
    ] as Onset[]) {
      const s = nextStepSuggestion(clean, [onset]);
      expect(s.action, JSON.stringify(onset)).toBe('deload');
      expect(s.options).toEqual([]);
      expect(s.deload!.load_lb).toBe(122.5);
      expect(s.reason).toContain('If pain is sharp or lasts more than a few days, check with a clinician.');
    }
  });

  it('ignores onsets on other movements and plain tiredness or soreness', () => {
    expect(nextStepSuggestion(clean, [{ kind: 'pain', region: 'knee', severity: 9 }]).action).toBe('progress');
    expect(nextStepSuggestion(clean, [{ kind: 'pain', region: 'hamstring', severity: 9, exercise: 'Goblet or Back Squat' }]).action).toBe('progress');
    expect(nextStepSuggestion(clean, [{ kind: 'soreness', region: 'hamstring', severity: 4 }, { kind: 'tiredness', region: 'hamstring', severity: 5 }]).action).toBe('progress');
  });
});
