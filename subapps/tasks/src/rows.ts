// Shared task row (Today, Upcoming): 1-tap Done, window / hard-deadline chips, pre-use heads-up badge, Day-Flip
// group, outsource affordances. Soft work is never red: only a real past Hard Deadline gets the warning mark.
import { openPreUseWarnings } from './engine.ts';
import { button, glyph, h, sr } from './dom.ts';
import { complete, flip, openPickDay } from './actions.ts';
import { fmtDay, fmtWeekdayDay, fmtWhen } from './fmt.ts';
import { openFlagIssue } from './flag.ts';
import { DAY_RE, sanitizeText, type Assignee, type HomeTask, type SoftWindow } from './model.ts';
import { openBrief, openCloseOut, openOutsource, openSchedule } from './outsource.ts';
import { openAssetDetail } from './assets-view.ts';
import { S, assetById, tasks, ui } from './store.ts';
import { chip } from './widgets.ts';

export const WINDOW_LABEL: Record<SoftWindow, string> = {
  today: 'Today',
  tomorrow: 'Tomorrow',
  this_week: 'This Week',
  this_weekend: 'This Weekend',
  this_month: 'This Month',
  planned: 'Planned',
};
export const OWNER_LABEL: Record<Assignee, string> = { nick: 'Nick', partner: 'Partner', either: 'Either', kid1: 'Kid 1', kid2: 'Kid 2', outsource: 'Outsource' };
const KIND_MARK: Partial<Record<HomeTask['kind'], [string, string]>> = {
  pm: ['🔧', 'Maintenance'],
  issue: ['⚠', 'Issue'],
  chore: ['★', 'Chore'],
  outsource_call: ['☎', 'Outsource'],
};

/** Plain-words soft window: a specific day reads as `Sat Dec 13`. */
export function windowText(t: HomeTask): string {
  if (t.planned_day && DAY_RE.test(t.planned_day)) return t.planned_day === S.today ? 'Today' : fmtWeekdayDay(t.planned_day);
  return WINDOW_LABEL[t.soft_window ?? 'this_week'];
}

/** Kids' chores live on the Chores tab; everything else is household planning. */
export const isHousehold = (t: HomeTask): boolean => !(t.kind === 'chore' && (t.assignee === 'kid1' || t.assignee === 'kid2'));

export const hardPast =(t: HomeTask): boolean => !!t.hard_due_on && DAY_RE.test(t.hard_due_on) && t.hard_due_on < S.today;

function recurrenceNote(t: HomeTask): string {
  if (t.recurrence_mode === 'after_completion' && t.interval_days) return `Repeats every ${t.interval_days} days after you finish it`;
  if (t.recurrence_mode === 'fixed' && t.interval_days) return `Repeats on a fixed schedule, every ${t.interval_days} days`;
  return '';
}

function chips(t: HomeTask): HTMLElement[] {
  const out: HTMLElement[] = [];
  const mark = KIND_MARK[t.kind];
  if (mark) out.push(chip(mark[1], mark[0]));
  const a = t.asset ? assetById(t.asset) : null;
  if (a) out.push(chip(a.name, '⚙'));
  if (t.status === 'scheduled' && t.scheduled_start) out.push(chip(`Scheduled · ${fmtWhen(t.scheduled_start)}`, '📅'));
  else out.push(chip(windowText(t), '📅'));
  if (t.hard_due_on && DAY_RE.test(t.hard_due_on)) {
    out.push(
      hardPast(t)
        ? h('span', { class: 'chip danger' }, glyph('⚠'), sr('Hard deadline: '), `Past due date · ${fmtDay(t.hard_due_on)}`)
        : h('span', { class: 'chip' }, glyph('🔒'), sr('Hard deadline: '), `Due ${fmtDay(t.hard_due_on)}`),
    );
  }
  if (t.assignee) out.push(chip(OWNER_LABEL[t.assignee], '☺'));
  if (S.pending.has(t.id)) out.push(chip('Pending', '⏱'));
  return out;
}

function flipGroup(t: HomeTask, full = false): HTMLElement {
  const open = full || S.moreOpen.has(t.id);
  const named = (label: string, run: () => void, extra: Record<string, string> = {}): HTMLElement => button(label, run, { class: 'secondary', 'aria-label': `${label}, move ${sanitizeText(t.title, { max: 60 })}`, ...extra });
  return h(
    'div',
    { class: 'row', role: 'group', 'aria-label': `Move ${sanitizeText(t.title, { max: 80 })}` },
    named('Tomorrow', () => void flip(t, 'tomorrow')),
    named('This Weekend', () => void flip(t, 'this_weekend')),
    ...(open
      ? [named('Next Week', () => void flip(t, 'next_week')), named('Pick Day', () => openPickDay(t))]
      : []),
    full
      ? null
      : button(open ? 'Less' : 'More', () => {
          if (open) S.moreOpen.delete(t.id);
          else S.moreOpen.add(t.id);
          ui.render(`more:${t.id}`);
        }, { class: 'ghost', 'aria-expanded': open ? 'true' : 'false', 'data-k': `more:${t.id}`, 'aria-label': `${open ? 'Fewer' : 'More'} ways to move ${sanitizeText(t.title, { max: 60 })}` }),
  );
}

function extras(t: HomeTask): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (t.kind === 'outsource_call') out.push(button('Open brief', () => openBrief(t), { class: 'secondary' }));
  else if (t.kind !== 'chore' && t.status !== 'scheduled') out.push(button('Outsource', () => openOutsource(t), { class: 'secondary', 'aria-label': `Outsource ${sanitizeText(t.title, { max: 60 })}` }));
  if (t.kind === 'pm' || t.asset) out.push(button('+ Flag issue', () => openFlagIssue(t.asset ? { assetId: t.asset, parent: t } : { parent: t }), { class: 'secondary' }));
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

export function taskRow(t: HomeTask, mode: 'today' | 'upcoming'): HTMLElement {
  const title = sanitizeText(t.title, { max: 200 });
  const warns = t.asset ? openPreUseWarnings(t.asset, tasks().filter((x) => x.id !== t.id)) : [];
  const a = t.asset ? assetById(t.asset) : null;
  const note = recurrenceNote(t);
  const oos = t.kind === 'issue' && t.impact === 'out_of_service';
  const done = h(
    'button',
    { type: 'button', role: 'checkbox', 'aria-checked': 'false', class: 'done-btn', 'data-k': `done:${t.id}`, 'aria-label': `Done: ${title}`, onclick: () => void complete(t) },
    glyph('✓'),
  );
  return h(
    'div',
    { class: `card task${hardPast(t) ? ' hard-past' : ''}${oos ? ' oos' : ''}` },
    h(
      'div',
      { class: 'task-main' },
      done,
      h(
        'div',
        { class: 'task-body' },
        h('h3', {}, title),
        h('div', { class: 'row' }, ...chips(t)),
        note ? h('p', { class: 'muted small' }, note) : null,
        ...warns.map((w) => {
          const note = w.text.replace('⚠ Open issue: ', '');
          return h('button', { type: 'button', class: 'badge', 'aria-label': `Open issue on ${a?.name ?? 'equipment'}: ${note}. View.`, onclick: () => (a ? openAssetDetail(a.id) : undefined) }, glyph('⚠'), ` Open issue: ${note}`);
        }),
      ),
    ),
    visitPrompt(t),
    mode === 'today'
      ? flipGroup(t)
      : h('div', { class: 'row' }, button(S.moreOpen.has(t.id) ? 'Hide moves' : 'Move', () => {
          if (S.moreOpen.has(t.id)) S.moreOpen.delete(t.id);
          else S.moreOpen.add(t.id);
          ui.render(`mv:${t.id}`);
        }, { class: 'secondary', 'aria-expanded': S.moreOpen.has(t.id) ? 'true' : 'false', 'data-k': `mv:${t.id}`, 'aria-label': `Move ${title}` })),
    mode === 'upcoming' && S.moreOpen.has(t.id) ? flipGroup(t, true) : null,
    h('div', { class: 'row' }, ...extras(t)),
  );
}
