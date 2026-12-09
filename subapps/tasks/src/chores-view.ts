// Chores (/chores): a calm checklist per kid, 48 px check targets, positive-only weekly streak. No red, no
// overdue, no ranking between kids, no broken-streak language. Managed on the parent phone (HD-Q2).
import { openAddTask, complete } from './actions.ts';
import { button, glyph, h } from './dom.ts';
import { sanitizeText, type Assignee, type HomeTask } from './model.ts';
import { weekStart } from './plan.ts';
import { S, putTask, tasks, ui } from './store.ts';
import { empty, radios, type Opt } from './widgets.ts';

const KIDS: readonly Opt<'kid1' | 'kid2'>[] = [
  { value: 'kid1', label: 'Kid 1' },
  { value: 'kid2', label: 'Kid 2' },
];

function row(t: HomeTask): HTMLElement {
  const done = t.status === 'done';
  const title = sanitizeText(t.title, { max: 200 });
  const toggle = h(
    'button',
    {
      type: 'button',
      role: 'checkbox',
      'aria-checked': done ? 'true' : 'false',
      class: 'done-btn',
      'data-k': `chore:${t.id}`,
      'aria-label': title,
      onclick: () => {
        if (!done) return void complete(t);
        // Un-checking a one-off chore reopens it; a repeating chore already queued its next turn, so it stays done.
        if (t.recurrence_mode && t.recurrence_mode !== 'none') return;
        const re: HomeTask = { ...t, status: 'open' };
        delete re.completed_on;
        void putTask(re).then(() => ui.render(`chore:${t.id}`), () => ui.toast("That change couldn't be saved. Try again."));
      },
    },
    glyph('✓'),
  );
  return h(
    'li',
    { class: `card chore${done ? ' is-done' : ''}` },
    toggle,
    h('div', { class: 'task-body' }, h('h3', {}, title), done ? h('p', { class: 'muted small' }, glyph('✓'), ' Done') : null),
  );
}

export function choresView(): HTMLElement[] {
  const kid: Assignee = S.kid;
  const from = weekStart(S.today);
  const mine = tasks().filter((t) => t.kind === 'chore' && t.assignee === kid);
  const open = mine.filter((t) => t.status === 'open' || t.status === 'scheduled').sort((a, b) => a.title.localeCompare(b.title));
  const finished = mine.filter((t) => t.status === 'done' && !!t.completed_on && t.completed_on >= from).sort((a, b) => a.title.localeCompare(b.title));
  const days = new Set(finished.map((t) => t.completed_on));
  const out: HTMLElement[] = [
    h('h1', {}, 'Chores'),
    radios('Whose chores', KIDS, S.kid, (v) => { S.kid = v; ui.render(`kid:${v}`); }, { key: 'kid' }),
  ];
  if (days.size > 0) out.push(h('p', { class: 'streak' }, glyph('★'), ` ${days.size} day${days.size === 1 ? '' : 's'} this week`));
  if (open.length + finished.length === 0) {
    out.push(empty('No chores yet. Add one to get started.', button('+ Add chore', () => openAddTask({ kind: 'chore', assignee: kid }), { class: 'primary' })));
    return out;
  }
  out.push(h('ul', {}, ...open.map(row), ...finished.map(row)));
  out.push(h('div', { class: 'row' }, button('+ Add chore', () => openAddTask({ kind: 'chore', assignee: kid }), { class: 'secondary' })));
  return out;
}
