// Strength engine (SA-2026-012 §3.1, ST-9): pre-seeded marathon-durability templates with one-line
// Form & Muscle-Isolation cues, history prepopulation and a safe double-progression suggestion.
// Pure and deterministic: no DOM, no clock, no SDK. Loads are kg internally; lb is derived for display.

export type OnsetKind = 'tiredness' | 'soreness' | 'discomfort' | 'pain';

export interface Onset {
  kind: OnsetKind;
  /** Free label such as 'mid-session'. */
  timing?: string;
  /** Set # (strength) or Mile # (endurance). */
  marker?: number;
  region: string;
  side?: 'left' | 'right' | 'both';
  /** 0-10. */
  severity: number;
  sharp?: boolean;
  joint?: boolean;
  /** Movement the onset was logged on, when captured inline. */
  exercise?: string;
}

export interface SetLog {
  reps: number;
  /** null for bodyweight movements. */
  load_kg: number | null;
  rpe: number | null;
  done?: boolean;
}

export interface ExerciseTemplate {
  id: string;
  exercise: string;
  /** One line (<= 120 chars), text only, always offline. */
  cue: string;
  target_sets: number;
  target_reps: number;
  /** Body regions this movement loads, matched against onset regions. */
  regions: string[];
  bodyweight?: boolean;
}

export interface WorkoutTemplate {
  id: string;
  name: string;
  exercises: ExerciseTemplate[];
}

export interface ExerciseLog {
  exercise: string;
  sets: SetLog[];
  /** Onsets captured on this movement during the session. */
  onsets?: Onset[];
  regions?: string[];
}

export interface WorkoutLog {
  templateId: string;
  /** YYYY-MM-DD. */
  date: string;
  completed: boolean;
  exercises: ExerciseLog[];
}

export const MAX_CUE_LENGTH = 120;
export const KG_PER_LB = 0.45359237;

export const lbToKg = (lb: number): number => Math.round(lb * KG_PER_LB * 1000) / 1000;
export const kgToLb = (kg: number): number => Math.round((kg / KG_PER_LB) * 2) / 2;

const ex = (id: string, exercise: string, cue: string, target_sets: number, target_reps: number, regions: string[], bodyweight = false): ExerciseTemplate => ({
  id,
  exercise,
  cue,
  target_sets,
  target_reps,
  regions,
  ...(bodyweight ? { bodyweight: true } : {}),
});

export const SEED_TEMPLATES: readonly WorkoutTemplate[] = [
  {
    id: 'lower-posterior',
    name: 'Lower Body & Posterior Chain',
    exercises: [
      ex('rdl', 'Romanian Deadlift', 'Soft knees, hinge hips straight back, bar tight to shins: load hamstrings, neutral spine.', 3, 8, ['hamstring', 'lower back', 'glute']),
      ex('back-squat', 'Goblet or Back Squat', 'Knees track over toes, ribs stacked over hips, drive through the mid-foot: quads and glutes.', 3, 8, ['quad', 'knee', 'glute']),
      ex('hip-thrust', 'Barbell Hip Thrust', 'Chin tucked, ribs down, pause at the top: squeeze glutes, do not arch the lower back.', 3, 10, ['glute', 'hamstring']),
      ex('calf-raise', 'Single-Leg Calf Raise', '3-sec slow lower off the step, pause at the bottom: isolates soleus and Achilles for durability.', 3, 12, ['calf', 'achilles']),
      ex('step-up', 'Weighted Step-Up', 'Whole foot on the box, push through the heel, no push-off from the back leg: glute and quad.', 3, 8, ['quad', 'glute', 'knee']),
    ],
  },
  {
    id: 'upper-push-pull',
    name: 'Upper Push/Pull',
    exercises: [
      ex('bench', 'Dumbbell Bench Press', 'Shoulder blades pinned back and down, elbows about 45 degrees: chest and triceps, not shoulders.', 3, 8, ['chest', 'shoulder']),
      ex('row', 'One-Arm Dumbbell Row', 'Flat back, pull the elbow to the hip, pause at the top: lats and mid-back, no body swing.', 3, 10, ['upper back', 'shoulder']),
      ex('ohp', 'Half-Kneeling Overhead Press', 'Squeeze the glute on the down knee, ribs down, press in a straight line: shoulders without back arch.', 3, 8, ['shoulder', 'lower back']),
      ex('pulldown', 'Lat Pulldown or Assisted Pull-Up', 'Lead with the elbows, chest up to the bar: lats, keep shoulders away from the ears.', 3, 10, ['upper back', 'shoulder']),
      ex('face-pull', 'Band Face Pull', 'Pull to eye level, thumbs back, hold one second: rear delts and upper back for running posture.', 2, 15, ['shoulder', 'upper back']),
    ],
  },
  {
    id: 'core-single-leg',
    name: "Runner's Core & Single-Leg Stability",
    exercises: [
      ex('rdl-sl', 'Single-Leg RDL', 'Hips square to the floor, soft standing knee, reach long: glute and hamstring balance on one leg.', 3, 8, ['hamstring', 'glute', 'ankle']),
      ex('split-squat', 'Bulgarian Split Squat', 'Torso tall, front knee over mid-foot, drop straight down: quad and glute of the front leg.', 3, 8, ['quad', 'glute', 'knee']),
      ex('side-plank', 'Side Plank with Hip Lift', 'Stack hips and shoulders, lift the hip, do not roll forward: obliques and glute medius.', 3, 30, ['abs and core', 'hip'], true),
      ex('dead-bug', 'Dead Bug', 'Low back flat to the floor, exhale as the opposite arm and leg lower: deep core without arching.', 3, 10, ['abs and core', 'lower back'], true),
      ex('copenhagen', 'Copenhagen Plank (Short Lever)', 'Hips straight, top-leg inner thigh drives up: adductors and groin resilience; stop at any pinch.', 2, 20, ['groin', 'hip'], true),
      ex('pallof', 'Pallof Press', 'Stand tall, press straight out and resist the twist: anti-rotation core, ribs down.', 3, 10, ['abs and core']),
    ],
  },
];

const completedOnly = (logs: readonly WorkoutLog[]): WorkoutLog[] => logs.filter((l) => l.completed).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

export interface PrefilledExercise {
  exercise: ExerciseTemplate;
  /** Sets carried forward (copies, never `done`) or empty slots when there is no history. */
  sets: SetLog[];
  /** Date of the session the values came from; null when there is no history. */
  from: string | null;
  /** Placeholder hint for a first-time exercise, e.g. "3 x 8". */
  placeholder: string;
}

/**
 * Fills every exercise with the exact sets, reps, loads and RPE of the most recent completed session
 * that logged that exercise (matched by name, so renamed templates keep their history). Prefilled sets are
 * never marked done: the owner confirms each with a tap. First time ever: no sets, a "3 x 8" hint.
 */
export function prepopulateFromHistory(template: WorkoutTemplate, pastLogs: readonly WorkoutLog[]): PrefilledExercise[] {
  const logs = completedOnly(pastLogs);
  return template.exercises.map((exercise) => {
    const placeholder = `${exercise.target_sets} x ${exercise.target_reps}`;
    for (const log of logs) {
      const found = log.exercises.find((e) => e.exercise === exercise.exercise && e.sets.length > 0);
      if (found) return { exercise, sets: found.sets.map((s) => ({ reps: s.reps, load_kg: s.load_kg, rpe: s.rpe })), from: log.date, placeholder };
    }
    return { exercise, sets: [], from: null, placeholder };
  });
}

export type StepAction = 'progress' | 'hold' | 'deload';

export interface StepOption {
  kind: 'load' | 'reps';
  sets: number;
  reps: number;
  load_kg: number | null;
  load_lb: number | null;
}

export interface StepSuggestion {
  action: StepAction;
  /** Calm one-line reason, shown under "Why?". */
  reason: string;
  /** Present only for `progress`: the owner picks one; nothing is applied automatically. */
  options: StepOption[];
  /** For `deload`: the lighter load to start from. */
  deload?: StepOption;
}

/** Highest-loaded set, and the rep floor across working sets (conservative for "3x8"). */
function summarize(log: ExerciseLog): { sets: number; reps: number; load_kg: number | null; maxRpe: number | null } {
  const sets = log.sets.filter((s) => s.reps > 0);
  const loads = sets.map((s) => s.load_kg).filter((l): l is number => l !== null && l > 0);
  const rpes = sets.map((s) => s.rpe).filter((r): r is number => r !== null);
  return {
    sets: sets.length,
    reps: sets.length ? Math.min(...sets.map((s) => s.reps)) : 0,
    load_kg: loads.length ? Math.max(...loads) : null,
    maxRpe: rpes.length ? Math.max(...rpes) : null,
  };
}

const matches = (o: Onset, log: ExerciseLog): boolean => {
  if (o.exercise) return o.exercise === log.exercise;
  return (log.regions ?? []).map((r) => r.toLowerCase()).includes(o.region.toLowerCase());
};

const isPainSignal = (o: Onset): boolean => o.kind === 'pain' || o.severity >= 7 || o.sharp === true || o.joint === true;
const isFlag = (o: Onset): boolean => o.kind === 'discomfort' || o.kind === 'pain' || isPainSignal(o);

const option = (kind: StepOption['kind'], sets: number, reps: number, load_kg: number | null): StepOption => ({
  kind,
  sets,
  reps,
  load_kg,
  load_lb: load_kg === null ? null : kgToLb(load_kg),
});

/**
 * Safe double progression. Previous session top RPE <= 8 and no Discomfort/Pain on this movement
 * (in the session itself or the recent onsets) -> offer `+2.5 lb` (or `+5 lb` from 100 lb up) OR `+1 rep`.
 * Discomfort on the movement -> hold. Pain (or severity >= 7, Sharp, Joint) -> deload about 10 percent.
 * Tiredness and Soreness alone never block progression. Missing RPE or sets -> hold (nothing to base a step on).
 */
export function nextStepSuggestion(lastExerciseLog: ExerciseLog, recentOnsets: readonly Onset[] = []): StepSuggestion {
  const s = summarize(lastExerciseLog);
  const flagged = [...(lastExerciseLog.onsets ?? []), ...recentOnsets].filter((o) => matches(o, lastExerciseLog) && isFlag(o));
  const where = s.load_kg === null ? `${s.sets}x${s.reps}` : `${s.sets}x${s.reps} @ ${kgToLb(s.load_kg)} lb`;

  if (flagged.some(isPainSignal)) {
    const lighter = s.load_kg === null ? null : lbToKg(Math.max(0, Math.round((kgToLb(s.load_kg) * 0.9) / 2.5) * 2.5));
    return {
      action: 'deload',
      reason: 'Pain was flagged on this movement. Start lighter, modify it, or skip it. If pain is sharp or lasts more than a few days, check with a clinician.',
      options: [],
      deload: option('load', s.sets, s.reps, lighter),
    };
  }
  if (flagged.length) {
    return { action: 'hold', reason: `Discomfort was flagged on this movement, so hold at ${where} this time.`, options: [] };
  }
  if (s.sets === 0 || s.reps === 0) return { action: 'hold', reason: 'No completed sets to base a step on yet.', options: [] };
  if (s.maxRpe === null) return { action: 'hold', reason: `No RPE was logged, so hold at ${where} and add an RPE.`, options: [] };
  if (s.maxRpe > 8) return { action: 'hold', reason: `Last RPE was ${s.maxRpe} (above 8), so hold at ${where}.`, options: [] };

  const options: StepOption[] = [];
  if (s.load_kg !== null) {
    const lb = kgToLb(s.load_kg);
    options.push(option('load', s.sets, s.reps, lbToKg(lb + (lb >= 100 ? 5 : 2.5))));
  }
  options.push(option('reps', s.sets, s.reps + 1, s.load_kg));
  return {
    action: 'progress',
    reason: 'Previous session RPE was 8 or lower with no pain or discomfort on this movement, so a small step is suggested.',
    options,
  };
}

/** Calm inline cue, e.g. "Last: 3x8 @ 135 lb (RPE 7) -> Try 140 lb or 3x9". */
export function describeSuggestion(last: ExerciseLog, suggestion: StepSuggestion): string {
  const s = summarize(last);
  const lastText = `Last: ${s.sets}x${s.reps}${s.load_kg === null ? '' : ` @ ${kgToLb(s.load_kg)} lb`}${s.maxRpe === null ? '' : ` (RPE ${s.maxRpe})`}`;
  if (suggestion.action === 'progress') {
    const parts = suggestion.options.map((o) => (o.kind === 'load' ? `${o.load_lb} lb` : `${o.sets}x${o.reps}`));
    return `${lastText} -> Try ${parts.join(' or ')}`;
  }
  if (suggestion.action === 'deload') return `${lastText} -> Start lighter${suggestion.deload?.load_lb ? ` at ${suggestion.deload.load_lb} lb` : ''}`;
  return `${lastText} -> Hold`;
}
