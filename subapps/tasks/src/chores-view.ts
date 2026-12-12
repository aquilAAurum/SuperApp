// Chores (/chores): a calm checklist per kid, 48 px check targets, positive-only weekly streak. No red, no
// overdue, no ranking between kids, no broken-streak language. Managed on the parent phone (HD-Q2).
import { openAddTask, complete } from './actions.ts';
import { button, glyph, h } from './dom.ts';
import { familyLabel } from './family.ts';
import { sanitizeText, type Assignee, type HomeTask } from './model.ts';
import { weekStart } from './plan.ts';
import { S, clearWeatherState, putTask, setWeatherState, tasks, ui, weatherStateRows } from './store.ts';
import { empty, radios, type Opt } from './widgets.ts';

const kids = (): Opt<'kid1' | 'kid2'>[] => [
  { value: 'kid1', label: familyLabel('kid1') },
  { value: 'kid2', label: familyLabel('kid2') },
];

const PARENT_CHECK = 'chores:parent_check';
const parentChecks = (): boolean => weatherStateRows().some((r) => r.key === PARENT_CHECK && r.status === 'enabled');
const SAVE_FAIL = "That change couldn't be saved. Try again.";

function row(t: HomeTask, parent: boolean): HTMLElement {
  const done = t.status === 'done';
  const waiting = t.status === 'pending_check';
  const title = sanitizeText(t.title, { max: 200 });
  const toggle = h(
    'button',
    {
      type: 'button',
      role: 'checkbox',
      'aria-checked': done || waiting ? 'true' : 'false',
      class: 'done-btn',
      'data-k': `chore:${t.id}`,
      'aria-label': title,
      onclick: () => {
        if (waiting) {
          // The kid changed their mind before the parent verified: back to the list.
          void putTask({ ...t, status: 'open' }).then(() => ui.render(`chore:${t.id}`), () => ui.toast(SAVE_FAIL));
          return;
        }
        if (!done) {
          if (!parent) return void complete(t);
          void putTask({ ...t, status: 'pending_check' }).then(
            () => {
              ui.render(`chore:${t.id}`);
              ui.toast('Nice work. Waiting for parent check.', { ms: 8000, undo: async () => { await putTask(t).catch(() => undefined); ui.render(); } });
            },
            () => ui.toast(SAVE_FAIL),
          );
          return;
        }
        // Un-checking a one-off chore reopens it; a repeating chore already queued its next turn, so it stays done.
        if (t.recurrence_mode && t.recurrence_mode !== 'none') return;
        const re: HomeTask = { ...t, status: 'open' };
        delete re.completed_on;
        void putTask(re).then(() => ui.render(`chore:${t.id}`), () => ui.toast(SAVE_FAIL));
      },
    },
    glyph('✓'),
  );
  return h(
    'li',
    { class: `card chore${done ? ' is-done' : ''}` },
    toggle,
    h('div', { class: 'task-body' }, h('h3', {}, title), done ? h('p', { class: 'muted small' }, glyph('✓'), ' Done') : null, waiting ? h('span', { class: 'chip' }, glyph('◔'), 'Waiting for parent check') : null),
    waiting ? button('Verify', () => void complete(t), { class: 'primary', 'aria-label': `Verify ${title}`, 'data-k': `verify:${t.id}` }) : null,
  );
}

function parentSwitch(on: boolean): HTMLElement {
  return h(
    'button',
    {
      type: 'button',
      role: 'switch',
      'aria-checked': on ? 'true' : 'false',
      'data-k': 'parent-check',
      onclick: () => {
        const run = on ? clearWeatherState(PARENT_CHECK) : setWeatherState(PARENT_CHECK, 'enabled');
        void run.then(() => ui.render('parent-check'), () => ui.toast(SAVE_FAIL));
      },
    },
    'Parent checks off',
  );
}

export function choresView(): HTMLElement[] {
  const kid: Assignee = S.kid;
  const from = weekStart(S.today);
  const mine = tasks().filter((t) => t.kind === 'chore' && t.assignee === kid);
  const parent = parentChecks();
  const open = mine.filter((t) => t.status === 'open' || t.status === 'scheduled' || t.status === 'pending_check').sort((a, b) => a.title.localeCompare(b.title));
  const finished = mine.filter((t) => t.status === 'done' && !!t.completed_on && t.completed_on >= from).sort((a, b) => a.title.localeCompare(b.title));
  const days = new Set(finished.map((t) => t.completed_on));
  const out: HTMLElement[] = [
    h('h1', {}, 'Chores'),
    radios('Whose chores', kids(), S.kid, (v) => { S.kid = v; ui.render(`kid:${v}`); }, { key: 'kid' }),
  ];
  out.push(parentSwitch(parent));
  if (days.size > 0) out.push(h('p', { class: 'streak' }, glyph('★'), ` ${days.size} day${days.size === 1 ? '' : 's'} this week`));
  if (open.length + finished.length === 0) {
    out.push(empty('No chores yet. Add one to get started.', button('+ Add chore', () => openAddTask({ kind: 'chore', assignee: kid }), { class: 'primary' })));
    return out;
  }
  out.push(h('ul', {}, ...open.map((t) => row(t, parent)), ...finished.map((t) => row(t, parent))));
  out.push(h('div', { class: 'row' }, button('+ Add chore', () => openAddTask({ kind: 'chore', assignee: kid }), { class: 'secondary' })));
  return out;
}
