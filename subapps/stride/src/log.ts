// Log (/log): Strength, Endurance and Weigh-In tabs (a real tablist with roving tabindex and arrow keys).

import { h } from './dom.ts';
import type { PlannedSession } from './impact.ts';
import { enduranceView, pickTemplate } from './endurance-view.ts';
import { strengthView, startWorkout } from './strength-view.ts';
import { S, ui, type LogTab } from './store.ts';
import { weighInView } from './weighin.ts';

const LOG_TABS: readonly { id: LogTab; label: string }[] = [
  { id: 'strength', label: 'Strength' },
  { id: 'endurance', label: 'Endurance' },
  { id: 'weighin', label: 'Weigh-In' },
];

/** `Log it` on a session card: open the matching world pre-filled (navigation and prefill only; saves need a tap). */
export function startFromSession(s: PlannedSession): void {
  if (s.world === 'strength') {
    if (!S.workout) startWorkout(s.templateId);
  } else pickTemplate(s.runType ?? 'easy');
  ui.go('log', s.world);
}

export function logView(): HTMLElement[] {
  const tabs = h(
    'div',
    { role: 'tablist', 'aria-label': 'Log type', class: 'seg' },
    ...LOG_TABS.map((t, i) =>
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          id: `tab-${t.id}`,
          'aria-selected': S.logTab === t.id ? 'true' : 'false',
          'aria-controls': 'log-panel',
          tabindex: S.logTab === t.id ? '0' : '-1',
          'data-k': `logtab-${t.id}`,
          onclick: () => { S.logTab = t.id; ui.render(`logtab-${t.id}`); },
          onkeydown: (e: Event) => {
            const k = (e as KeyboardEvent).key;
            const step = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : k === 'Home' ? -i : k === 'End' ? LOG_TABS.length - 1 - i : 0;
            if (!step) return;
            e.preventDefault();
            const n = LOG_TABS[(i + step + LOG_TABS.length) % LOG_TABS.length]!;
            S.logTab = n.id;
            ui.render(`logtab-${n.id}`);
          },
        },
        t.label,
      ),
    ),
  );
  const body = S.logTab === 'strength' ? strengthView() : S.logTab === 'endurance' ? enduranceView() : weighInView();
  return [h('h1', {}, 'Log'), tabs, h('div', { id: 'log-panel', role: 'tabpanel', 'aria-labelledby': `tab-${S.logTab}`, class: 'stack' }, ...body)];
}
