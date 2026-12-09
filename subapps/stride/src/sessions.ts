// Planned-session cards and the Day-Flip controls with a live Goal-Horizon Impact preview (ST-3, ST-11).
// Nothing here runs on load: every change needs a tap, and Undo is the safety net (no confirm dialogs).

import { addDays, weekStartOf } from './acwr.ts';
import { h } from './dom.ts';
import { dayName, flipBlockedReason, movedLabel, moveSession, restDaysInWeek, setStatus, spokenImpact, type PlannedSession } from './impact.ts';
import { radioGroup } from './onset-sheet.ts';
import { haptic, impactFor, S, savePlan, ui } from './store.ts';
import { chip, impactBlock, worldMarker } from './widgets.ts';

export async function doMove(session: PlannedSession, to: string, type: 'flip' | 'swap' | 'pick'): Promise<void> {
  const impact = impactFor({ type, to }, session);
  const prev = S.plan;
  S.plan = moveSession(S.plan, session.id, to);
  S.swapOpenFor = null;
  ui.render();
  haptic();
  ui.toast(`${movedLabel(to)}. ${impact.text}`, {
    undo: () => {
      S.plan = prev;
      void savePlan();
      ui.render();
    },
  });
  await savePlan();
}

export async function doSkip(session: PlannedSession): Promise<void> {
  const impact = impactFor({ type: 'skip' }, session);
  const prev = S.plan;
  S.plan = setStatus(S.plan, session.id, 'skipped');
  S.swapOpenFor = null;
  ui.render();
  ui.toast(`Skipped. ${impact.text}`, {
    ms: 10_000,
    undo: () => {
      S.plan = prev;
      void savePlan();
      ui.render();
    },
  });
  await savePlan();
}

export async function undoSkip(session: PlannedSession): Promise<void> {
  S.plan = setStatus(S.plan, session.id, 'planned');
  ui.render();
  await savePlan();
}

/** Remaining days this week and next (for `Pick Day`). */
function pickDays(session: PlannedSession): string[] {
  const start = weekStartOf(S.today);
  const out: string[] = [];
  for (let i = 0; i < 14; i++) {
    const d = addDays(start, i);
    if (d >= S.today && d !== session.date) out.push(d);
  }
  return out;
}

const dayText = (d: string): string => `${dayName(d)} ${d.slice(5)}`;

export function prescription(s: PlannedSession): string {
  if (s.world === 'strength') return `${s.name === '' ? 'Session' : 'Planned'} · about ${s.minutes} min`;
  return [s.miles ? `${s.miles} mi` : '', `about ${s.minutes} min`].filter(Boolean).join(' · ');
}

/** The Day-Flip group, the day picker when open, and the always-visible impact preview. */
export function sessionActions(session: PlannedSession, onLog: (() => void) | null): HTMLElement {
  const wrap = h('div', { class: 'stack' });
  const notDone = session.status === 'planned' && session.date < S.today;
  const tomorrow = addDays(session.date, 1);
  const blocked = flipBlockedReason(S.plan, session);
  const flipImpact = impactFor({ type: 'flip', to: tomorrow }, session);
  const skipImpact = impactFor({ type: 'skip' }, session);
  const rest = restDaysInWeek(S.plan, session, S.today);
  const swapImpact = rest[0] ? impactFor({ type: 'swap', to: rest[0] }, session) : flipImpact;
  const pickImpact = impactFor({ type: 'pick', to: pickDays(session)[0] ?? tomorrow }, session);
  const k = session.id;
  const desc = (id: string, label: string, impact: typeof flipImpact): HTMLElement => h('span', { id: `${id}-${k}`, class: 'sr-only' }, spokenImpact(label, impact));

  const open = (mode: 'swap' | 'pick') => (): void => {
    S.swapOpenFor = S.swapOpenFor === k && S.moveMode === mode ? null : k;
    S.moveMode = mode;
    ui.render(`day-${mode}-${k}`);
  };

  const buttons: HTMLElement[] = [];
  if (onLog && !notDone) buttons.push(h('button', { type: 'button', class: 'primary', onclick: onLog }, 'Log it'));
  if (notDone) buttons.push(h('button', { type: 'button', 'data-k': `day-pick-${k}`, 'aria-describedby': `d-pick-${k}`, onclick: open('pick') }, 'Move it'));
  else {
    buttons.push(h('button', { type: 'button', 'aria-describedby': `d-flip-${k}`, disabled: blocked !== null, onclick: () => void doMove(session, tomorrow, 'flip') }, 'Flip to Tomorrow'));
    buttons.push(h('button', { type: 'button', 'data-k': `day-swap-${k}`, 'aria-expanded': S.swapOpenFor === k && S.moveMode === 'swap' ? 'true' : 'false', 'aria-describedby': `d-swap-${k}`, onclick: open('swap') }, 'Swap with Rest Day'));
    buttons.push(h('button', { type: 'button', 'data-k': `day-pick-${k}`, 'aria-expanded': S.swapOpenFor === k && S.moveMode === 'pick' ? 'true' : 'false', 'aria-describedby': `d-pick-${k}`, onclick: open('pick') }, 'Pick Day'));
  }
  buttons.push(h('button', { type: 'button', 'aria-describedby': `d-skip-${k}`, onclick: () => void doSkip(session) }, 'Skip'));

  wrap.append(h('div', { role: 'group', 'aria-label': "Move or skip today's session", class: 'wrap' }, ...buttons));
  if (blocked && !notDone) wrap.append(h('p', { class: 'small muted' }, blocked));

  if (S.swapOpenFor === k) {
    const days = S.moveMode === 'swap' ? rest : pickDays(session);
    wrap.append(
      days.length
        ? radioGroup(
            S.moveMode === 'swap' ? 'Rest days this week' : 'Pick a day',
            `move-${k}`,
            days.map((d) => ({ value: d, text: dayText(d), description: impactFor({ type: S.moveMode, to: d }, session).sameWeek ? '0 days impact' : 'Estimate shown after' })),
            null,
            (d) => void doMove(session, d, S.moveMode),
          )
        : h('p', { class: 'small muted' }, 'No rest days left this week. Pick Day lists the next two weeks.'),
    );
  }

  wrap.append(desc('d-flip', 'Flip to Tomorrow', flipImpact), desc('d-swap', 'Swap with Rest Day', swapImpact), desc('d-pick', 'Pick Day', pickImpact), desc('d-skip', 'Skip', skipImpact));
  wrap.append(impactBlock('Moving within the week', flipImpact), impactBlock('Skip', skipImpact));
  return wrap;
}

/** A neutral status chip for a finished, skipped or unfinished session. Never red, never an overdue banner. */
export function statusChip(s: PlannedSession): HTMLElement | null {
  if (s.status === 'logged') return chip('Done', '✓');
  if (s.status === 'skipped') return chip('Skipped', '–');
  if (s.date < S.today) return chip('Not done', '○');
  return null;
}

export function sessionHeader(s: PlannedSession): HTMLElement {
  return h('div', { class: 'between' }, h('div', { class: 'stack' }, worldMarker(s.world), h('h2', {}, s.name)), statusChip(s));
}
