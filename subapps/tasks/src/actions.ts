// Task mutations shared by Today, Upcoming and Chores: one-tap complete, Day-Flip, Carry-over moves, Add task,
// Pick Day. Every change is immediate, toasts calmly and offers Undo (no confirm dialogs).
import { completeTask, dayCapacity, flipTask, type FlipTarget } from './engine.ts';
import { button, h } from './dom.ts';
import { fmtDay, weekdayName, fmtDur, fmtWeekdayDay } from './fmt.ts';
import { openFlagIssue } from './flag.ts';
import { DAY_RE, parseYmd, sanitizeText, type Assignee, type HomeTask, type SoftWindow, type Ymd } from './model.ts';
import { moveToWindow, nextDays } from './plan.ts';
import { openSheet } from './sheet.ts';
import { S, addLog, assets, busySpans, deleteRec, haptic, newId, putTask, syncAssetStatus, ui } from './store.ts';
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
  try {
    await putTask(done);
    if (next) await putTask(next);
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

/** "Move all to Today / This Week" from the Carry-over tray: one Undo restores every task. */
export async function moveAll(list: readonly HomeTask[], to: 'today' | 'this_week'): Promise<void> {
  const pairs = list.map((t) => [t, to === 'today' ? flipTask(t, S.today, S.today) : moveToWindow(t, 'this_week')] as const);
  await changeTasks(pairs, to === 'today' ? 'Moved to today.' : 'Moved to this week.');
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

// ---------------------------------------------------------------- Add task / chore

const WINDOWS: readonly Opt<SoftWindow>[] = [
  { value: 'today', label: 'Today' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'this_week', label: 'This Week' },
  { value: 'this_weekend', label: 'This Weekend' },
  { value: 'this_month', label: 'This Month' },
];
const OWNERS: readonly Opt<Assignee>[] = [
  { value: 'either', label: 'Either' },
  { value: 'nick', label: 'Nick' },
  { value: 'partner', label: 'Partner' },
  { value: 'kid1', label: 'Kid 1' },
  { value: 'kid2', label: 'Kid 2' },
];
const REPEATS: readonly Opt[] = [
  { value: '0', label: 'Does not repeat' },
  { value: '7', label: 'Every 7 days after I finish' },
  { value: '30', label: 'Every 30 days after I finish' },
  { value: '90', label: 'Every 90 days after I finish' },
  { value: '180', label: 'Every 6 months after I finish' },
  { value: '365', label: 'Every year after I finish' },
];

export function openAddTask(init: { kind?: 'task' | 'chore'; assignee?: Assignee; assetId?: string } = {}): void {
  const kind = init.kind ?? 'task';
  const f = { title: '', window: (kind === 'chore' ? 'this_week' : 'today') as SoftWindow, hard: '', owner: (init.assignee ?? 'either') as Assignee, est: '', asset: init.assetId ?? '', repeat: '0', dry: false, error: '' };
  openSheet(kind === 'chore' ? 'Add chore' : 'Add task', (api) => {
    const assetOpts: Opt[] = [{ value: '', label: 'No equipment' }, ...assets().map((a) => ({ value: a.id, label: a.name }))];
    api.body.replaceChildren(
      labelled('What needs doing?', textInput(f.title, (v) => (f.title = v), { maxlength: '200', autocomplete: 'off', 'data-k': 'title' })),
      radios('When', WINDOWS, f.window, (v) => (f.window = v), { cards: true }),
      labelled('Hard deadline (optional)', textInput(f.hard, (v) => (f.hard = v), { inputmode: 'numeric', placeholder: 'YYYY-MM-DD', maxlength: '10' }), 'Only for a real cutoff, such as a warranty claim.'),
      labelled('Who', selectOf(OWNERS, f.owner, (v) => (f.owner = v))),
      labelled('Estimate in minutes (optional)', textInput(f.est, (v) => (f.est = v), { inputmode: 'numeric', maxlength: '4' })),
      labelled('Equipment (optional)', selectOf(assetOpts, f.asset, (v) => (f.asset = v))),
      labelled('Repeat', selectOf(REPEATS, f.repeat, (v) => (f.repeat = v))),
      ...(kind === 'task'
        ? [h('button', { type: 'button', role: 'checkbox', 'aria-checked': f.dry ? 'true' : 'false', class: 'opt', 'data-k': 'needs-dry', onclick: () => { f.dry = !f.dry; api.redraw(); } }, 'Needs dry weather')]
        : []),
      ...(f.error ? [errorLine(f.error)] : []),
    );
    api.footer.replaceChildren(
      button('Save', () => {
        const title = sanitizeText(f.title, { max: 200 });
        const est = f.est.trim() === '' ? null : Number(f.est);
        if (!title) f.error = 'Add a short name for the task.';
        else if (f.hard.trim() !== '' && !parseYmd(f.hard.trim())) f.error = 'Use the date format YYYY-MM-DD, or leave the deadline empty.';
        else if (est !== null && (!Number.isInteger(est) || est < 0 || est > 1440)) f.error = 'Estimate should be whole minutes, 0 to 1440.';
        else f.error = '';
        if (f.error) return api.redraw();
        const t: HomeTask = { id: newId(), kind, title, status: 'open', soft_window: f.window, assignee: f.owner, recurrence_mode: 'none' };
        if (f.hard.trim()) t.hard_due_on = f.hard.trim();
        if (est !== null && est > 0) t.estimated_min = est;
        if (f.asset) t.asset = f.asset;
        if (f.dry) t.needs_dry = true;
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
