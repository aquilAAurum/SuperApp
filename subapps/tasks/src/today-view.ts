// Today (/today): capacity bar, Carry-over tray (never red), scheduled visits, task rows, Add task / Flag issue.
import { moveAll, moveWeek, flip, openAddTask } from './actions.ts';
import { classifyTasks, dayCapacity } from './engine.ts';
import { button, glyph, h } from './dom.ts';
import { fmtTime, fmtWeekdayDay } from './fmt.ts';
import { openFlagIssue } from './flag.ts';
import { sanitizeText, type HomeTask } from './model.ts';
import { sortToday } from './plan.ts';
import { WINDOW_LABEL, hardPast, isHousehold, taskRow } from './rows.ts';
import { S, agendaOn, busySpans, tasks, ui } from './store.ts';
import { weatherRulesButton, weatherStrip } from './weather-view.ts';
import { empty } from './widgets.ts';

export interface TodayModel {
  main: HomeTask[];
  tray: HomeTask[];
  visits: HomeTask[];
}

/** One classification shared by the view and the glance publisher. */
export function todayModel(): TodayModel {
  const tri = classifyTasks(tasks().filter(isHousehold), S.today);
  const seen = new Set<string>();
  const main: HomeTask[] = [];
  const visits: HomeTask[] = [];
  const add = (t: HomeTask): void => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    if (t.status === 'scheduled' && t.scheduled_start) visits.push(t);
    else main.push(t);
  };
  for (const t of tri.today) add(t);
  // A missed Hard Deadline always stays in the main list with its own chip; it is never tucked into the tray.
  for (const t of tri.hardWarnings) add(t);
  const tray = tri.carryOver.filter((t) => !seen.has(t.id) && !hardPast(t) && !(t.status === 'scheduled' && t.scheduled_start));
  for (const t of tri.carryOver) if (t.status === 'scheduled' && t.scheduled_start) add(t);
  visits.sort((a, b) => (a.scheduled_start ?? '').localeCompare(b.scheduled_start ?? ''));
  return { main: sortToday(main, S.today), tray, visits };
}

function capacityBar(main: readonly HomeTask[]): HTMLElement {
  if (!S.agendaOk) return h('div', { class: 'card cap', role: 'status' }, h('p', {}, glyph('◔'), ' Calendar unavailable. Planning without free-time.'));
  const cap = dayCapacity(S.today, busySpans(S.today), main);
  const over = cap.taskMin > cap.freeMin && cap.taskCount > 0;
  const fill = h('span', {});
  fill.style.width = `${cap.freeMin <= 0 ? (cap.taskMin > 0 ? 100 : 0) : Math.min(100, Math.round((cap.taskMin / cap.freeMin) * 100))}%`;
  return h(
    'div',
    { class: 'card cap', role: 'status' },
    h('p', {}, glyph(over ? '⚠' : '◔'), ` ${cap.label}${over ? '. Consider moving a few.' : ''}`),
    h('div', { class: 'gauge', 'aria-hidden': 'true' }, fill),
  );
}

function tray(list: readonly HomeTask[]): HTMLElement | null {
  if (list.length === 0) return null;
  const open = S.trayOpen ?? list.length <= 3;
  const n = list.length;
  return h(
    'section',
    { class: 'card', 'aria-label': 'Carry over' },
    h(
      'h2',
      {},
      h('button', { type: 'button', class: 'tray-head', 'aria-expanded': open ? 'true' : 'false', 'data-k': 'tray', onclick: () => { S.trayOpen = !open; ui.render('tray'); } }, h('span', {}, `Carry over from yesterday (${n})`), glyph(open ? '▾' : '▸')),
    ),
    ...(open
      ? [
          ...(n >= 2
            ? [h('div', { class: 'row' }, button('Move all to Today', () => void moveAll(list, 'today'), { class: 'secondary' }), button('Move all to This Week', () => void moveAll(list, 'this_week'), { class: 'secondary' }))]
            : []),
          h(
            'ul',
            {},
            ...list.map((t) => {
              const title = sanitizeText(t.title, { max: 200 });
              return h(
                'li',
                { class: 'card inner' },
                h('p', {}, h('strong', {}, title), ' ', h('span', { class: 'muted' }, `was: ${t.planned_day ? fmtWeekdayDay(t.planned_day) : WINDOW_LABEL[t.soft_window ?? 'today']}`)),
                h(
                  'div',
                  { class: 'row', role: 'group', 'aria-label': `Move ${title}` },
                  button('Today', () => void flip(t, S.today), { class: 'secondary', 'aria-label': `Today, move ${title}` }),
                  button('Weekend', () => void flip(t, 'this_weekend'), { class: 'secondary', 'aria-label': `Weekend, move ${title}` }),
                  button('This Week', () => void moveWeek(t), { class: 'secondary', 'aria-label': `This Week, move ${title}` }),
                ),
              );
            }),
          ),
        ]
      : []),
  );
}

/** Calendar items from other apps on today's list (read-only). Our own scheduled visits show as task rows. */
function calendarItems(): HTMLElement | null {
  if (!S.agendaOk) return null;
  const items = agendaOn(S.today).filter((e) => e.source !== 'tasks' && e.title);
  if (items.length === 0) return null;
  return h(
    'section',
    { class: 'stack', 'aria-label': 'On your calendar' },
    h('h2', {}, 'On your calendar'),
    h('ul', {}, ...items.map((e) => h('li', { class: 'card inner' }, h('p', {}, h('span', { class: 'muted' }, e.allDay ? 'All day' : fmtTime(e.start)), ' ', e.title)))),
  );
}

export function todayView(): HTMLElement[] {
  const m = todayModel();
  const out: HTMLElement[] = [
    h(
      'div',
      { class: 'between' },
      h('h1', {}, `Today · ${fmtWeekdayDay(S.today)}`),
      h('div', { class: 'row' }, button('+ Add task', () => openAddTask(), { class: 'secondary', 'data-k': 'add' }), button('+ Flag issue', () => openFlagIssue(), { class: 'secondary', 'data-k': 'flag' }), weatherRulesButton()),
    ),
    capacityBar(m.main),
  ];
  const wx = weatherStrip();
  if (wx) out.push(wx);
  const t = tray(m.tray);
  if (t) out.push(t);
  if (m.visits.length > 0) {
    out.push(h('section', { class: 'stack', 'aria-label': 'Scheduled visits' }, h('h2', {}, 'Scheduled'), ...m.visits.map((v) => taskRow(v, 'today'))));
  }
  const cal = calendarItems();
  if (cal) out.push(cal);
  if (m.main.length > 0) out.push(h('section', { class: 'stack', 'aria-label': 'Tasks' }, h('h2', {}, 'Tasks'), ...m.main.map((x) => taskRow(x, 'today'))));
  else if (m.tray.length === 0 && m.visits.length === 0) out.push(empty('Nothing planned. Enjoy the quiet, or add something.', button('+ Add task', () => openAddTask(), { class: 'primary' })));
  return out;
}
