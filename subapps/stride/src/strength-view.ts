// Strength Logger (ST-9): prepopulated from the last session, calm double-progression cue, inline onset, finish.

import { addDays, needsDisclaimer } from './acwr.ts';
import { captureOnset, onsetChip } from './capture.ts';
import { field, h } from './dom.ts';
import { exerciseRegionHint } from './regions.ts';
import {
  S, allOnsets, arr, createRec, displayLoad, emptySet, haptic, logCount, markLogged, maxLoadKg, maxLoadText, num, obj, parseLoad, str, toSetLogs, ui, unitLabel, workoutLogs,
  type ActiveWorkout, type ExerciseState, type SetRow,
} from './store.ts';
import { SEED_TEMPLATES, describeSuggestion, nextStepSuggestion, prepopulateFromHistory, type ExerciseLog, type ExerciseTemplate, type Onset, type StepOption, type WorkoutTemplate } from './strength.ts';
import { disclaimerNote, errorText, sectionCard } from './widgets.ts';

function customTemplates(): WorkoutTemplate[] {
  const out: WorkoutTemplate[] = [];
  for (const w of S.workouts) {
    if (w.kind !== 'template') continue;
    const exercises = arr(obj(w.sets).exercises)
      .map((e) => obj(e))
      .filter((e) => typeof e.exercise === 'string')
      .map((e): ExerciseTemplate => ({ id: str(e.id, str(e.exercise)), exercise: str(e.exercise), cue: str(e.cue).slice(0, 120), target_sets: num(e.target_sets) ?? 3, target_reps: num(e.target_reps) ?? 8, regions: arr(e.regions).filter((r): r is string => typeof r === 'string') }));
    if (exercises.length) out.push({ id: w.id, name: str(w.name), exercises });
  }
  return out;
}
export const allTemplates = (): WorkoutTemplate[] => [...SEED_TEMPLATES, ...customTemplates()];

const lastDone = (t: WorkoutTemplate): string => workoutLogs().filter((l) => l.templateId === t.id).map((l) => l.date).sort().pop() ?? '';

function recentOnsets(): Onset[] {
  const from = addDays(S.today, -14);
  return allOnsets().filter((o) => o.date >= from);
}

function lastLogFor(exercise: string): ExerciseLog | null {
  const logs = workoutLogs().sort((a, b) => (a.date < b.date ? 1 : -1));
  for (const l of logs) {
    const e = l.exercises.find((x) => x.exercise === exercise && x.sets.length > 0);
    if (e) return e;
  }
  return null;
}

function refreshSuggestion(row: ExerciseState): void {
  if (!row.last) return;
  const last: ExerciseLog = { ...row.last, regions: row.last.regions?.length ? row.last.regions : row.ex.regions, onsets: [...(row.last.onsets ?? []), ...row.onsets] };
  row.suggestion = nextStepSuggestion(last, recentOnsets());
  row.suggestionText = describeSuggestion(last, row.suggestion);
}

export function startWorkout(templateId: string | undefined): void {
  const template = allTemplates().find((t) => t.id === templateId) ?? SEED_TEMPLATES[0]!;
  const pre = prepopulateFromHistory(template, workoutLogs());
  const rows: ExerciseState[] = pre.map((p) => {
    const row: ExerciseState = {
      ex: p.exercise,
      from: p.from,
      placeholder: p.placeholder,
      sets: p.sets.map((s) => ({ reps: String(s.reps), load: displayLoad(s.load_kg), rpe: s.rpe === null ? '' : String(s.rpe), done: false, error: '' })),
      last: lastLogFor(p.exercise.exercise),
      suggestion: null,
      suggestionText: '',
      cueOpen: true,
      whyOpen: false,
      onsets: [],
    };
    refreshSuggestion(row);
    return row;
  });
  S.workout = { template, rows, sessionId: null, summary: false, discardArmed: false } satisfies ActiveWorkout;
}

function applyOption(row: ExerciseState, o: StepOption): void {
  const count = Math.max(o.sets, row.sets.length);
  while (row.sets.length < count) row.sets.push(emptySet());
  row.sets.forEach((s) => {
    if (o.kind === 'load' && o.load_kg !== null) s.load = displayLoad(o.load_kg);
    if (o.kind === 'reps') s.reps = String(o.reps);
    s.error = '';
  });
}

function validate(s: SetRow): string {
  if (!/^\d+$/.test(s.reps.trim()) || Number(s.reps) < 1 || Number(s.reps) > 500) return 'Reps must be a whole number from 1 to 500.';
  const kg = parseLoad(s.load);
  if (kg !== null && (isNaN(kg) || kg > maxLoadKg())) return `Load must be a number up to ${maxLoadText()}.`;
  if (s.rpe.trim() !== '' && !(Number(s.rpe) >= 0 && Number(s.rpe) <= 10)) return 'RPE must be 0 to 10.';
  return '';
}

function setRow(row: ExerciseState, i: number, key: string): HTMLElement {
  const s = row.sets[i]!;
  const errId = `err-${key}-${i}`;
  return h(
    'div',
    { class: 'stack' },
    h(
      'div',
      { class: 'set' },
      h('span', {}, `Set ${i + 1}`),
      field('Reps', s.reps, (v) => { s.reps = v; s.done = false; }, { inputmode: 'numeric', placeholder: row.placeholder, 'aria-describedby': s.error ? errId : null }),
      field(`Load (${unitLabel()})`, s.load, (v) => { s.load = v; s.done = false; }, { 'aria-describedby': s.error ? errId : null }),
      field('RPE', s.rpe, (v) => { s.rpe = v; }, { inputmode: 'decimal' }),
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': s.done ? 'true' : 'false',
          'data-k': `done-${key}-${i}`,
          onclick: () => {
            if (s.done) s.done = false;
            else {
              s.error = validate(s);
              s.done = s.error === '';
              if (s.done) haptic();
            }
            ui.render(`done-${key}-${i}`);
          },
        },
        s.done ? '✓ Done' : 'Done',
      ),
    ),
    errorText(errId, s.error),
  );
}

function exerciseCard(row: ExerciseState, ei: number): HTMLElement {
  const key = `ex${ei}`;
  const sg = row.suggestion;
  const card = sectionCard(
    'strength',
    h('div', { class: 'between' }, h('h3', {}, row.ex.exercise), h('button', { type: 'button', 'aria-expanded': row.cueOpen ? 'true' : 'false', 'data-k': `cue-${key}`, onclick: () => { row.cueOpen = !row.cueOpen; ui.render(`cue-${key}`); } }, row.cueOpen ? 'Cue ▴' : 'Cue ▾')),
    row.cueOpen ? h('p', { class: 'small muted' }, row.ex.cue) : null,
    row.from ? h('p', { class: 'small muted' }, `Carried forward from ${row.from}`) : null,
    row.suggestionText ? h('p', { class: 'small' }, row.suggestionText) : null,
    sg && sg.action !== 'progress' ? h('p', { class: 'small' }, sg.reason, sg.action === 'deload' ? ' ' : null) : null,
    sg && sg.action === 'deload' ? disclaimerNote() : null,
    sg && sg.action === 'progress'
      ? h('div', { class: 'wrap' }, ...sg.options.map((o) => h('button', { type: 'button', onclick: () => { applyOption(row, o); ui.render(); } }, o.kind === 'load' ? `Use ${displayLoad(o.load_kg)} ${unitLabel()}` : `Use ${o.sets}x${o.reps}`)), h('button', { type: 'button', class: 'link', 'aria-expanded': row.whyOpen ? 'true' : 'false', onclick: () => { row.whyOpen = !row.whyOpen; ui.render(); } }, 'Why?'))
      : null,
    sg && sg.action === 'progress' && row.whyOpen ? h('p', { class: 'small muted' }, sg.reason) : null,
    ...row.sets.map((_, i) => setRow(row, i, key)),
    h(
      'div',
      { class: 'wrap' },
      h('button', { type: 'button', 'data-k': `add-${key}`, onclick: () => { const prev = row.sets[row.sets.length - 1]; row.sets.push(prev ? { ...prev, done: false, error: '' } : emptySet()); ui.render(`add-${key}`); } }, '+ Set'),
      h('button', { type: 'button', onclick: () => void logOnset(row, ei) }, 'Log onset'),
    ),
    ...row.onsets.map((o) => h('div', { class: 'stack' }, onsetChip(o), needsDisclaimer(o) ? disclaimerNote() : null)),
  );
  return card;
}

async function logOnset(row: ExerciseState, ei: number): Promise<void> {
  const marker = Math.max(1, row.sets.filter((s) => s.done).length || row.sets.length);
  const o = await captureOnset('strength', { exercise: row.ex.exercise, marker, regionHints: row.ex.regions });
  if (!o) return;
  row.onsets.push({ ...o, exercise: row.ex.exercise });
  refreshSuggestion(row);
  ui.render(`cue-ex${ei}`);
}

async function saveWorkout(w: ActiveWorkout): Promise<void> {
  const exercises = w.rows.map((r) => ({ exercise: r.ex.exercise, sets: toSetLogs(r.sets), onsets: r.onsets, regions: r.ex.regions }));
  try {
    await createRec('stride_workouts', S.workouts, { kind: 'log', name: w.template.name, date: S.today, sets: { templateId: w.template.id, exercises }, onsets: w.rows.flatMap((r) => r.onsets) });
  } catch {
    ui.toast('The workout could not be saved. Your sets are kept. Try again.');
    return;
  }
  logCount('workout saved', { exercises: exercises.length, sets: exercises.reduce((t, e) => t + e.sets.length, 0) });
  haptic();
  S.workout = null;
  ui.render();
  ui.toast('Workout saved.');
  await markLogged('strength', w.template.id);
  ui.render();
}

function summaryView(w: ActiveWorkout): HTMLElement {
  const done = w.rows.flatMap((r) => r.sets.filter((s) => s.done));
  const volume = done.reduce((t, s) => t + (Number(s.reps) || 0) * (Number(s.load) || 0), 0);
  const onsets = w.rows.reduce((t, r) => t + r.onsets.length, 0);
  return sectionCard(
    'strength',
    h('h2', { tabindex: '-1', 'data-k': 'summary' }, 'Finish workout'),
    h('p', {}, `${done.length} sets done · volume ${Math.round(volume)} ${unitLabel()} · ${onsets} onset${onsets === 1 ? '' : 's'} recorded`),
    h('div', { class: 'wrap' }, h('button', { type: 'button', class: 'primary', onclick: () => void saveWorkout(w) }, 'Save'), h('button', { type: 'button', onclick: () => { w.summary = false; ui.render(); } }, 'Back to sets')),
  );
}

export function strengthView(): HTMLElement[] {
  const w = S.workout;
  if (!w) {
    return [
      h('h2', {}, 'Choose a workout'),
      ...allTemplates().map((t) => {
        const last = lastDone(t);
        return h('button', { type: 'button', class: 'card strength', onclick: () => { startWorkout(t.id); ui.render(); } }, h('strong', {}, t.name), h('span', { class: 'small muted' }, ` ${t.exercises.length} exercises · ${last ? `last done ${last}` : 'not done yet'}`));
      }),
    ];
  }
  if (w.summary) return [summaryView(w)];
  const hint = (r: ExerciseState): string => exerciseRegionHint(r.ex.regions);
  return [
    h('h2', {}, w.template.name),
    ...w.rows.map((r, i) => h('div', { class: 'stack' }, exerciseCard(r, i), h('p', { class: 'small muted' }, hint(r)))),
    h(
      'div',
      { class: 'wrap' },
      h('button', { type: 'button', class: 'primary', onclick: () => { w.summary = true; ui.render('summary'); } }, 'Finish workout'),
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            if (w.discardArmed) {
              S.workout = null;
              ui.render();
              return;
            }
            w.discardArmed = true;
            ui.render();
            ui.toast('Tap Discard again within 4 seconds to discard this workout.', { ms: 4000 });
            setTimeout(() => { w.discardArmed = false; if (S.workout === w) ui.render(); }, 4000);
          },
        },
        w.discardArmed ? 'Tap again to discard' : 'Discard',
      ),
    ),
  ];
}
