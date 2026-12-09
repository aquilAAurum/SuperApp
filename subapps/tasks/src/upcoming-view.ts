// Upcoming (/upcoming): soft windows grouped by plain names, optional Hard Deadlines filter, scheduled visits.
// Group headings carry only their name (no counters). Only a missed Hard Deadline gets the warning mark (in rows.ts).
import { classifyTasks } from './engine.ts';
import { button, h } from './dom.ts';
import { openAddTask } from './actions.ts';
import { GROUPS, upcomingGroup } from './plan.ts';
import { isHousehold, taskRow } from './rows.ts';
import { S, tasks, ui } from './store.ts';
import { empty, pressChip } from './widgets.ts';

export function upcomingView(): HTMLElement[] {
  const tri = classifyTasks(tasks().filter(isHousehold), S.today);
  const list = tri.upcoming.filter((t) => !S.hardOnly || !!t.hard_due_on);
  const out: HTMLElement[] = [
    h(
      'div',
      { class: 'between' },
      h('h1', {}, 'Upcoming'),
      h('div', { class: 'row' }, pressChip('Hard deadlines', S.hardOnly, () => { S.hardOnly = !S.hardOnly; ui.render('hard'); }, 'hard'), button('+ Add task', () => openAddTask(), { class: 'secondary' })),
    ),
  ];
  let any = false;
  for (const g of GROUPS) {
    const rows = list
      .filter((t) => upcomingGroup(t, S.today) === g.id)
      .sort((a, b) => (a.planned_day ?? a.scheduled_start ?? a.hard_due_on ?? '9').localeCompare(b.planned_day ?? b.scheduled_start ?? b.hard_due_on ?? '9') || a.title.localeCompare(b.title));
    if (rows.length === 0) continue;
    any = true;
    out.push(h('section', { class: 'stack', 'aria-label': g.label }, h('h2', {}, g.label), ...rows.map((t) => taskRow(t, 'upcoming'))));
  }
  if (!any) out.push(empty(S.hardOnly ? 'No hard deadlines coming up.' : 'Nothing coming up.', button('+ Add task', () => openAddTask(), { class: 'primary' })));
  return out;
}
