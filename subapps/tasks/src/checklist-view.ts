// Checklist (/today, Home Director 0.3.0, HD-11): the simple list Nick asked for. Add by title (nothing else required),
// one tap to check off, a one-touch repeat button on every row, weather inputs kept (weather tips, the rules
// sheet and a dry-weather hint on items that need it), and long-press (or the Details button) for the deeper view.
// Older planning data stays readable: dates, hard deadlines, visits, issues and appliance links show as chips.
import { addByTitle, complete } from './actions.ts';
import { classifyTasks, openPreUseWarnings, targetDay } from './engine.ts';
import { button, glyph, h, sr } from './dom.ts';
import { FAMILY, assigneeOfCat, familyLabel, isFor, whoOf, type FamilyCat } from './family.ts';
import { fmtDay, fmtWeekdayDay, fmtWhen } from './fmt.ts';
import { openItemDetail } from './item-detail.ts';
import { DAY_RE, sanitizeText, type HomeTask } from './model.ts';
import { openCloseOut, openSchedule } from './outsource.ts';
import { sortToday } from './plan.ts';
import { repeatButton } from './repeat-sheet.ts';
import { S, assetById, isSubtask, putTask, subtasksOf, tasks, ui } from './store.ts';
import { openAssetDetail } from './assets-view.ts';
import { dryHint, weatherRulesButton, weatherStrip } from './weather-view.ts';
import { whoChips } from './who-view.ts';
import { chip, empty, longPress, radios, type Opt } from './widgets.ts';

const KIND_MARK: Partial<Record<HomeTask['kind'], [string, string]>> = {
  pm: ['🔧', 'Maintenance'],
  issue: ['⚠', 'Issue'],
  chore: ['★', 'Chore'],
  outsource_call: ['☎', 'Outsource'],
};

/** Kids' chores live on the Chores tab; subtasks live inside their item. Everything else is on the Checklist. */
export const onChecklist = (t: HomeTask): boolean => !isSubtask(t) && !(t.kind === 'chore' && (t.assignee === 'kid1' || t.assignee === 'kid2'));

export const hardPast = (t: HomeTask): boolean => !!t.hard_due_on && DAY_RE.test(t.hard_due_on) && t.hard_due_on < S.today;

export interface ChecklistModel {
  /** To do now: no date, or a date today or earlier (nothing is ever "overdue", it just stays on the list). */
  now: HomeTask[];
  /** Dated after today (usually the next turn of a repeating item). */
  later: HomeTask[];
  /** Checked off today. */
  done: HomeTask[];
}

/** One classification shared by the view and the Today glance. */
export function checklistModel(all: readonly HomeTask[] = tasks()): ChecklistModel {
  const mine = all.filter(onChecklist);
  const tri = classifyTasks(mine, S.today);
  const later = tri.upcoming.filter((t) => {
    const d = targetDay(t, S.today);
    return d !== null && d > S.today && !hardPast(t);
  });
  const laterIds = new Set(later.map((t) => t.id));
  const now = mine.filter((t) => (t.status === 'open' || t.status === 'scheduled' || t.status === 'pending_check') && !laterIds.has(t.id));
  const done = mine.filter((t) => t.status === 'done' && t.completed_on === S.today).sort((a, b) => a.title.localeCompare(b.title));
  later.sort((a, b) => (targetDay(a, S.today) ?? '').localeCompare(targetDay(b, S.today) ?? '') || a.title.localeCompare(b.title));
  return { now: sortToday(now, S.today), later, done };
}

/** The glance counts items planned for today or earlier (loose "sometime" items are not a day's plan). */
export const glanceItems = (m: ChecklistModel): HomeTask[] => m.now.filter((t) => targetDay(t, S.today) !== null);

function whenChip(t: HomeTask): HTMLElement | null {
  if (t.status === 'scheduled' && t.scheduled_start) return chip(`Scheduled · ${fmtWhen(t.scheduled_start)}`, '📅');
  const d = targetDay(t, S.today);
  if (d && d > S.today) return chip(fmtWeekdayDay(d), '📅');
  return null;
}

function chips(t: HomeTask): HTMLElement[] {
  const out: HTMLElement[] = [];
  const mark = KIND_MARK[t.kind];
  if (mark) out.push(chip(mark[1], mark[0]));
  const wx = dryHint(t);
  if (wx) out.push(chip(wx.text, wx.wet ? '☂' : '☀', wx.wet ? 'warn' : ''));
  const when = whenChip(t);
  if (when) out.push(when);
  if (t.hard_due_on && DAY_RE.test(t.hard_due_on)) {
    out.push(
      hardPast(t)
        ? h('span', { class: 'chip danger' }, glyph('⚠'), sr('Hard deadline: '), `Past due date · ${fmtDay(t.hard_due_on)}`)
        : h('span', { class: 'chip' }, glyph('🔒'), sr('Hard deadline: '), `Due ${fmtDay(t.hard_due_on)}`),
    );
  }
  out.push(...whoChips(t));
  if (t.assignee === 'outsource') out.push(chip(t.contractor_name ? `Outsource · ${sanitizeText(t.contractor_name, { max: 40 })}` : 'Outsource', '☎'));
  const a = t.asset ? assetById(t.asset) : null;
  if (a) out.push(chip(a.name, '⚙'));
  const subs = subtasksOf(t.id);
  if (subs.length) out.push(chip(`${subs.filter((s) => s.status === 'done').length} of ${subs.length} steps`, '☰'));
  if (t.status === 'pending_check') out.push(chip('Waiting for parent check', '◔'));
  if (S.pending.has(t.id)) out.push(chip('Pending', '⏱'));
  return out;
}

function visitPrompt(t: HomeTask): HTMLElement | null {
  if (t.status !== 'scheduled' || !t.scheduled_start) return null;
  const when = new Date(t.scheduled_start).getTime();
  if (!Number.isFinite(when) || when > Date.now()) return null;
  return h(
    'div',
    { class: 'note' },
    h('p', {}, glyph('⏱'), ' Visit time passed. How did the visit go?'),
    h('div', { class: 'row' }, button('Mark done', () => openCloseOut(t), { class: 'primary' }), button('Reschedule', () => openSchedule(t, null), { class: 'secondary' })),
  );
}

async function reopen(t: HomeTask): Promise<void> {
  const re: HomeTask = { ...t, status: 'open' };
  delete re.completed_on;
  await putTask(re).then(() => ui.render(`done:${t.id}`), () => ui.toast("That change couldn't be saved. Try again."));
}

export function checklistRow(t: HomeTask): HTMLElement {
  const title = sanitizeText(t.title, { max: 200 });
  const done = t.status === 'done';
  const a = t.asset ? assetById(t.asset) : null;
  const warns = t.asset && !done ? openPreUseWarnings(t.asset, tasks().filter((x) => x.id !== t.id)) : [];
  const oos = t.kind === 'issue' && t.impact === 'out_of_service';
  const repeating = !!t.recurrence_mode && t.recurrence_mode !== 'none';
  const check = h(
    'button',
    {
      type: 'button',
      role: 'checkbox',
      'aria-checked': done ? 'true' : 'false',
      class: 'done-btn',
      'data-k': `done:${t.id}`,
      'aria-label': `Done: ${title}`,
      // A repeating item already queued its next turn when it was checked, so it stays checked.
      ...(done && repeating ? { 'aria-disabled': 'true' } : {}),
      onclick: () => {
        if (!done) return void complete(t);
        if (!repeating) void reopen(t);
      },
    },
    glyph('✓'),
  );
  const li = h(
    'li',
    { class: `card task press${done ? ' is-done' : ''}${hardPast(t) ? ' hard-past' : ''}${oos ? ' oos' : ''}`, 'data-id': t.id },
    h(
      'div',
      { class: 'task-main' },
      check,
      h(
        'div',
        { class: 'task-body' },
        h('h3', {}, title),
        h('div', { class: 'row' }, ...chips(t)),
        ...warns.map((w) => {
          const note = w.text.replace('⚠ Open issue: ', '');
          return h('button', { type: 'button', class: 'badge', 'aria-label': `Open issue: ${note} (${a?.name ?? 'appliance'}). View.`, onclick: () => (a ? openAssetDetail(a.id) : undefined) }, glyph('⚠'), ` Open issue: ${note}`);
        }),
      ),
    ),
    done ? null : visitPrompt(t),
    h(
      'div',
      { class: 'row' },
      done ? null : repeatButton(t),
      button(h('span', {}, glyph('⋯'), ' Details'), () => openItemDetail(t.id), { class: 'ghost', 'data-k': `det:${t.id}`, 'aria-label': `Details for ${title}`, 'aria-haspopup': 'dialog' }),
    ),
  );
  longPress(li, () => openItemDetail(t.id));
  return li;
}

function addForm(): HTMLElement {
  const input = h('input', { type: 'text', id: 'add-title', 'data-k': 'add-title', maxlength: '200', autocomplete: 'off', enterkeyhint: 'done', placeholder: 'Add an item' });
  input.value = S.draft;
  input.addEventListener('input', () => (S.draft = input.value));
  const form = h(
    'form',
    { class: 'add-row', 'aria-label': 'Add an item' },
    h('label', { for: 'add-title', class: 'sr' }, 'New item'),
    input,
    h('button', { type: 'submit', class: 'primary', 'data-k': 'add-btn' }, 'Add'),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = S.draft;
    if (!sanitizeText(text, { max: 200 })) {
      input.focus();
      return;
    }
    S.draft = '';
    // Adding while a person is filtered assigns the item to them, so it does not vanish from view.
    const extra: Partial<HomeTask> = S.whose !== 'all' ? { assignee: assigneeOfCat(S.whose) } : {};
    void addByTitle(text, extra).then((t) => {
      if (!t) S.draft = text;
    });
  });
  return form;
}

function whoseFilter(all: readonly HomeTask[]): HTMLElement | null {
  if (S.whose === 'all' && !all.some((t) => whoOf(t).cats.length > 0)) return null;
  const opts: Opt<'all' | FamilyCat>[] = [{ value: 'all', label: 'Everyone' }, ...FAMILY.map((c) => ({ value: c, label: familyLabel(c) }))];
  return radios('Whose items', opts, S.whose, (v) => { S.whose = v; ui.render(`whose:${v}`); }, { key: 'whose' });
}

export function checklistView(): HTMLElement[] {
  const all = tasks().filter(onChecklist);
  const m = checklistModel();
  const pick = (list: HomeTask[]): HomeTask[] => (S.whose === 'all' ? list : list.filter((t) => isFor(t, S.whose as FamilyCat)));
  const now = pick(m.now);
  const later = pick(m.later);
  const done = pick(m.done);
  const out: HTMLElement[] = [
    h('div', { class: 'between' }, h('h1', {}, 'Checklist'), weatherRulesButton()),
    addForm(),
  ];
  const wx = weatherStrip();
  if (wx) out.push(wx);
  const filter = whoseFilter(all);
  if (filter) out.push(filter);
  if (now.length > 0) out.push(h('section', { class: 'stack', 'aria-label': 'To do' }, h('h2', {}, 'To do'), h('ul', {}, ...now.map(checklistRow))));
  else out.push(empty(later.length || done.length ? 'All done for now.' : 'Nothing on the list. Type an item above and tap Add.'));
  if (later.length > 0) {
    out.push(
      h(
        'section',
        { class: 'stack', 'aria-label': 'Coming up' },
        h('h2', {}, h('button', { type: 'button', class: 'tray-head', 'aria-expanded': S.laterOpen ? 'true' : 'false', 'data-k': 'later', onclick: () => { S.laterOpen = !S.laterOpen; ui.render('later'); } }, h('span', {}, `Coming up (${later.length})`), glyph(S.laterOpen ? '▾' : '▸'))),
        S.laterOpen ? h('ul', {}, ...later.map(checklistRow)) : null,
      ),
    );
  }
  if (done.length > 0) {
    out.push(
      h(
        'section',
        { class: 'stack', 'aria-label': 'Done today' },
        h('h2', {}, h('button', { type: 'button', class: 'tray-head', 'aria-expanded': S.doneOpen ? 'true' : 'false', 'data-k': 'done-today', onclick: () => { S.doneOpen = !S.doneOpen; ui.render('done-today'); } }, h('span', {}, `Done today (${done.length})`), glyph(S.doneOpen ? '▾' : '▸'))),
        S.doneOpen ? h('ul', {}, ...done.map(checklistRow)) : null,
      ),
    );
  }
  return out;
}
