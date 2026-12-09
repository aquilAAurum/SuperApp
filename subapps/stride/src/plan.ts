// Plan (/plan): Boston 2028 weekly plan. Moving is always through the Pick Day list (no drag and drop).

import { PLAN_START, addDays, daysBetween, weekStartOf, type PhaseName } from './acwr.ts';
import { h } from './dom.ts';
import { dayName, defaultWeekPlan, type PlannedSession } from './impact.ts';
import { prescription, sessionActions, sessionHeader } from './sessions.ts';
import { S, horizonNow, savePlan, ui } from './store.ts';
import { settingsButton, settingsView } from './settings.ts';
import { chip, sectionCard, worldMarker } from './widgets.ts';
import { startFromSession } from './log.ts';

const PHASES: PhaseName[] = ['Aerobic Base & Durability', 'Stepping-Stone Milestones', 'Marathon Build', 'Peak', 'Taper'];

function weekCard(weekStart: string): HTMLElement {
  const n = Math.floor(daysBetween(PLAN_START, weekStart) / 7) + 1;
  const rows = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i);
    const sessions = S.plan.filter((s) => s.date === date);
    const label = h('span', { class: 'wrap' }, h('strong', {}, dayName(date)), ` ${date.slice(5)}`, ...(sessions.length ? sessions.map((s) => h('span', { class: 'wrap' }, worldMarker(s.world), s.status === 'skipped' ? chip('Skipped', '–') : s.status === 'logged' ? chip('Done', '✓') : s.date < S.today ? chip('Not done', '○') : null)) : [h('span', { class: 'muted' }, 'Rest')]));
    const sel = sessions.find((s) => s.id === S.planSel);
    return h(
      'div',
      { class: 'stack' },
      h('button', { type: 'button', 'aria-expanded': sel ? 'true' : 'false', 'data-k': `plan-${date}`, disabled: sessions.length === 0, onclick: () => { S.planSel = sel ? null : sessions[0]!.id; S.swapOpenFor = null; ui.render(`plan-${date}`); } }, label),
      sel ? sessionDetail(sel) : null,
    );
  });
  return sectionCard('', h('div', { class: 'between' }, h('h2', {}, `Week of ${weekStart.slice(5)}`), n > 0 && n % 4 === 0 ? chip('Deload week', '↓') : null), ...rows);
}

function sessionDetail(s: PlannedSession): HTMLElement {
  const active = s.status === 'planned' || s.status === undefined;
  return h('div', { class: `card sub ${s.world}` }, sessionHeader(s), h('p', { class: 'small' }, prescription(s)), active ? sessionActions(s, s.date === S.today ? () => startFromSession(s) : null) : null);
}

export function planView(): HTMLElement[] {
  const hz = horizonNow();
  const start = weekStartOf(S.today);
  const out: HTMLElement[] = [
    h('div', { class: 'between' }, h('h1', {}, 'Plan'), settingsButton()),
    sectionCard('', h('h2', {}, 'Phases'), h('ol', { class: 'small' }, ...PHASES.map((p) => h('li', { 'aria-current': p === hz.phase ? 'step' : null }, p === hz.phase ? `${p} (now)` : p))), h('p', { class: 'small muted' }, 'Weekly build stays within 5-10 percent, with a deload every 4th week.')),
  ];
  if (S.settingsOpen) out.push(settingsView());
  if (S.plan.filter((s) => s.date >= start).length === 0) {
    out.push(sectionCard('', h('p', {}, 'No plan yet. Start with the Boston 2028 base-building plan.'), h('button', { type: 'button', class: 'primary', onclick: () => { S.plan = [...S.plan, ...defaultWeekPlan(start)]; void savePlan(); ui.render(); } }, 'Use Boston 2028 plan')));
  }
  out.push(weekCard(start), weekCard(addDays(start, 7)));
  return out;
}
