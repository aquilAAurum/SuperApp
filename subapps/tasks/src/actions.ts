// Item mutations shared by the Checklist, item details and Chores: one-tap complete (subtasks reset on the next
// turn), Day moves, add-by-title, Pick Day. Every change is immediate, toasts calmly and offers Undo.
import { completeTask, dayCapacity, flipTask, type FlipTarget } from './engine.ts';
import { button } from './dom.ts';
import { fmtDay, weekdayName, fmtDur, fmtWeekdayDay } from './fmt.ts';
import { openFlagIssue } from './flag.ts';
import { FAMILY, assigneeOfCat, familyLabel } from './family.ts';
import { DAY_RE, sanitizeText, type Assignee, type HomeTask, type Ymd } from './model.ts';
import { CADENCES } from './recur.ts';
import { moveToWindow, nextDays } from './plan.ts';
import { openSheet } from './sheet.ts';
import { S, addLog, busySpans, deleteRec, haptic, newId, putTask, subtasksOf, syncAssetStatus, ui } from './store.ts';
import { errorLine, labelled, radios, selectOf, textInput, type Opt } from './widgets.ts';

const SAVE_FAIL = "That change couldn't be saved. Nothing was lost; try again.";

async function changeTasks(pairs: ReadonlyArray<readonly [HomeTask, HomeTask]>, message: string): Promise<void> {
  try {
    for (const [, n] of pairs) await putTask(n);
  } catch {
    ui.toast(SAVE_FAIL);
    ui.render();
    return;
  }
  ui.render();
  ui.toast(message, {
    ms: 10_000,
    undo: async () => {
      for (const [p] of pairs) await putTask(p).catch(() => undefined);
      ui.render();
    },
  });
}

// ---------------------------------------------------------------- one-tap completion (HD-6)

export async function complete(t: HomeTask): Promise<void> {
  const { done, next } = completeTask(t, S.today, newId);
  let logId: string | null = null;
  // A repeating item's subtasks come back unchecked on its next turn (0.3.0).
  const subCopies: HomeTask[] = next
    ? subtasksOf(t.id).map((s) => {
        const c: HomeTask = { id: newId(), kind: 'task', title: s.title, status: 'open', parent_task: next.id, recurrence_mode: 'none' };
        return c;
      })
    : [];
  try {
    await putTask(done);
    if (next) await putTask(next);
    for (const c of subCopies) await putTask(c);
    if (t.kind === 'pm' && t.asset) {
      logId = await addLog({ asset: t.asset, task: t.id, occurred_on: S.today, summary: sanitizeText(t.title, { max: 500 }), actor: 'diy' });
    }
    if (t.kind === 'issue' && t.asset) await syncAssetStatus(t.asset);
  } catch {
    ui.toast(SAVE_FAIL);
    ui.render();
    return;
  }
  haptic();
  ui.render();
  const nextText = next?.planned_day ? ` Next: ${fmtDay(next.planned_day)}.` : '';
  ui.toast(`Done · ${sanitizeText(t.title, { max: 80 })}.${nextText}`, {
    ms: 8000,
    actions: [{ label: '+ Flag issue', run: () => openFlagIssue(t.asset ? { assetId: t.asset, parent: t } : { parent: t }) }],
    undo: async () => {
      await putTask(t).catch(() => undefined);
      if (next) await deleteRec('tasks_items', next.id).catch(() => undefined);
      for (const c of subCopies) await deleteRec('tasks_items', c.id).catch(() => undefined);
      if (logId) await deleteRec('tasks_service_logs', logId).catch(() => undefined);
      if (t.kind === 'issue' && t.asset) await syncAssetStatus(t.asset);
      ui.render();
    },
  });
}

// ---------------------------------------------------------------- Day-Flip and carry-over moves (HD-1)

function flipMessage(target: FlipTarget, t: HomeTask, day: Ymd): string {
  let m: string;
  if (target === 'tomorrow') m = 'Moved to tomorrow.';
  else if (target === 'this_weekend') m = 'Moved to this weekend.';
  else if (target === 'next_week') m = 'Moved to next week.';
  else m = day === S.today ? 'Moved to today.' : `Moved to ${weekdayName(day)}.`;
  if (t.hard_due_on && DAY_RE.test(t.hard_due_on) && day > t.hard_due_on) m += ` Its due date is ${fmtDay(t.hard_due_on)}.`;
  return m;
}

export async function flip(t: HomeTask, target: FlipTarget): Promise<void> {
  const next = flipTask(t, target, S.today);
  await changeTasks([[t, next]], flipMessage(target, t, next.planned_day ?? S.today));
}

export async function moveWeek(t: HomeTask): Promise<void> {
  await changeTasks([[t, moveToWindow(t, 'this_week')]], 'Moved to this week.');
}

export function openPickDay(t: HomeTask): void {
  let chosen: Ymd | null = null;
  openSheet(`Pick a day for ${sanitizeText(t.title, { max: 60 })}`, (api) => {
    const days = nextDays(S.today, 14);
    const opts: Opt[] = days.map((d) => {
      const free = S.agendaOk ? `${fmtDur(dayCapacity(d, busySpans(d), []).freeMin)} free` : undefined;
      return { value: d, label: d === S.today ? `Today · ${fmtDay(d)}` : fmtWeekdayDay(d), ...(free ? { desc: free } : {}) };
    });
    api.body.replaceChildren(
      radios('Day', opts, chosen, (v) => {
        chosen = v;
        api.footer.querySelector<HTMLButtonElement>('button.primary')?.removeAttribute('disabled');
      }, { cards: true }),
    );
    api.footer.replaceChildren(
      button('Move here', () => {
        if (!chosen) return;
        const d = chosen;
        api.close();
        void flip(t, d);
      }, { class: 'primary', ...(chosen ? {} : { disabled: true }) }),
    );
  });
}

// ---------------------------------------------------------------- Add item / chore (0.3.0: title is the only field)

/** Creates one open item from a title. Nothing else is required; everything else lives in the item's details. */
export async function addByTitle(raw: string, extra: Partial<HomeTask> = {}): Promise<HomeTask | null> {
  const title = sanitizeText(raw, { max: 200 });
  if (!title) return null;
  const t: HomeTask = { id: newId(), kind: 'task', title, status: 'open', soft_window: 'today', recurrence_mode: 'none', ...extra };
  try {
    await putTask(t);
  } catch {
    ui.toast(SAVE_FAIL);
    return null;
  }
  haptic();
  ui.render('add-title');
  ui.toast(`Added · ${title}.`, { ms: 10_000, undo: async () => { await deleteRec('tasks_items', t.id).catch(() => undefined); ui.render(); } });
  return t;
}

/** The chore sheet: a name, whose chore, and an optional one-touch cadence. */
export function openAddTask(init: { kind?: 'task' | 'chore'; assignee?: Assignee } = {}): void {
  const kind = init.kind ?? 'task';
  const f = { title: '', owner: (init.assignee ?? 'either') as Assignee, repeat: '0', error: '' };
  const owners: Opt<Assignee>[] = FAMILY.map((c) => ({ value: assigneeOfCat(c), label: familyLabel(c) }));
  const repeats: Opt[] = [{ value: '0', label: 'Does not repeat' }, ...CADENCES.map((c) => ({ value: String(c.days), label: c.label }))];
  openSheet(kind === 'chore' ? 'Add chore' : 'Add task', (api) => {
    api.body.replaceChildren(
      labelled('What needs doing?', textInput(f.title, (v) => (f.title = v), { maxlength: '200', autocomplete: 'off', 'data-k': 'title' })),
      labelled('Who', selectOf(owners, f.owner, (v) => (f.owner = v))),
      labelled('Repeat', selectOf(repeats, f.repeat, (v) => (f.repeat = v))),
      ...(f.error ? [errorLine(f.error)] : []),
    );
    api.footer.replaceChildren(
      button('Save', () => {
        const title = sanitizeText(f.title, { max: 200 });
        f.error = title ? '' : 'Add a short name.';
        if (f.error) return api.redraw();
        const t: HomeTask = { id: newId(), kind, title, status: 'open', soft_window: kind === 'chore' ? 'this_week' : 'today', assignee: f.owner, recurrence_mode: 'none' };
        if (Number(f.repeat) > 0) {
          t.recurrence_mode = 'after_completion';
          t.interval_days = Number(f.repeat);
        }
        void putTask(t).then(
          () => {
            haptic();
            api.close();
            ui.render();
            ui.toast('Added.', { ms: 10_000, undo: async () => { await deleteRec('tasks_items', t.id).catch(() => undefined); ui.render(); } });
          },
          () => ui.toast(SAVE_FAIL),
        );
      }, { class: 'primary' }),
    );
  });
}
