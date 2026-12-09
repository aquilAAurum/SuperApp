// Settings drawer: units, Boston target time and pace, goal weight, shoes, weather-swap toggle, target event.

import { validateTargetEvent } from './acwr.ts';
import { field, h } from './dom.ts';
import { MARATHON_M, formatDuration, formatPace, paceSecPerMile } from './endurance.ts';
import { radioGroup } from './onset-sheet.ts';
import { S, goal, goalTarget, kgToDisplayWeight, num, saveGoal, saveSettings, settings, shoes, str, ui, useKg } from './store.ts';
import { lbToKg } from './strength.ts';
import { errorText, sectionCard } from './widgets.ts';

const D = { time: '', weight: '', shoe: '', shoeMiles: '', eventName: '', eventDate: '', error: '' };
let seeded = false;

function parseTime(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t.trim());
  if (!m) return null;
  const s = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
  return s >= 7200 && s <= 36000 ? s : null;
}

const attempt = async (fn: () => Promise<void>): Promise<void> => {
  try {
    await fn();
    D.error = '';
  } catch {
    ui.toast('That setting could not be saved. Try again.');
  }
  ui.render();
};

export function settingsView(): HTMLElement {
  if (!seeded) {
    seeded = true;
    const t = num(goalTarget().marathon_s);
    D.time = t ? formatDuration(t) : '';
    D.eventName = str(goal().event_name, 'Boston Marathon 2028');
    D.eventDate = str(goal().event_date, '2028-04-17');
  }
  const targetS = parseTime(D.time) ?? num(goalTarget().marathon_s);
  const goalKg = num(goalTarget().goal_weight_kg);
  return sectionCard(
    '',
    h('h2', { tabindex: '-1', 'data-k': 'settings-title' }, 'Settings'),
    radioGroup('Units', 'units', [{ value: 'imperial', text: 'lb / mi' }, { value: 'metric', text: 'kg / km' }], useKg() ? 'metric' : 'imperial', (v) => void attempt(() => saveSettings({ units: v }))),
    h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: settings().weather_swap !== false, onchange: (e: Event) => void attempt(() => saveSettings({ weather_swap: (e.target as HTMLInputElement).checked })) }), 'Propose indoor swaps for bad weather'),
    field('Boston target time (h:mm:ss)', D.time, (v) => (D.time = v), { inputmode: 'numeric' }),
    targetS ? h('p', { class: 'small muted' }, `Target pace ${formatPace(paceSecPerMile(MARATHON_M, targetS))} per mi`) : null,
    h('button', { type: 'button', onclick: () => {
      const s = parseTime(D.time);
      if (!s) { D.error = 'Use a finish time like 3:15:00.'; return ui.render('settings-error'); }
      void attempt(() => saveGoal({ target: { ...goalTarget(), marathon_s: s } }));
    } }, 'Save target time'),
    field(`Goal weight (${useKg() ? 'kg' : 'lb'})`, D.weight || (goalKg ? String(useKg() ? goalKg : Math.round(goalKg / 0.45359237)) : ''), (v) => (D.weight = v)),
    goalKg ? h('p', { class: 'small muted' }, `Now ${kgToDisplayWeight(goalKg)}`) : null,
    h('button', { type: 'button', onclick: () => {
      const n = Number(D.weight);
      if (!isFinite(n) || n < 20 || n > 900) { D.error = 'Enter a goal weight.'; return ui.render('settings-error'); }
      void attempt(() => saveGoal({ target: { ...goalTarget(), goal_weight_kg: useKg() ? n : lbToKg(n) } }));
    } }, 'Save goal weight'),
    h('h3', {}, 'Shoes'),
    ...shoes().map((s) => h('div', { class: 'between' }, h('span', {}, `${s.name}${s.retired ? ' (retired)' : ''}`), s.retired ? null : h('button', { type: 'button', onclick: () => void attempt(() => saveSettings({ shoes: shoes().map((x) => (x.id === s.id ? { ...x, retired: true } : x)) })) }, 'Retire'))),
    field('Shoe name', D.shoe, (v) => (D.shoe = v), { inputmode: 'text', maxlength: 40 }),
    field('Miles already on them', D.shoeMiles, (v) => (D.shoeMiles = v)),
    h('button', { type: 'button', onclick: () => {
      const name = D.shoe.trim().slice(0, 40);
      const miles = D.shoeMiles.trim() === '' ? 0 : Number(D.shoeMiles);
      if (!name || !isFinite(miles) || miles < 0 || miles > 3000) { D.error = 'Give the shoes a name and a sensible mileage.'; return ui.render('settings-error'); }
      void attempt(async () => { await saveSettings({ shoes: [...shoes(), { id: `shoe-${Date.now().toString(36)}`, name, miles, retired: false }] }); D.shoe = ''; D.shoeMiles = ''; });
    } }, 'Add shoes'),
    h('h3', {}, 'Target event'),
    field('Event name', D.eventName, (v) => (D.eventName = v), { inputmode: 'text', maxlength: 60 }),
    field('Event date (YYYY-MM-DD)', D.eventDate, (v) => (D.eventDate = v), { inputmode: 'numeric' }),
    h('button', { type: 'button', onclick: () => {
      const r = validateTargetEvent(D.eventName, D.eventDate, S.today);
      if (!r.ok) { D.error = r.error; return ui.render('settings-error'); }
      void attempt(() => saveGoal({ event_name: r.event_name, event_date: r.event_date }));
    } }, 'Save event'),
    errorText('settings-error', D.error),
    h('button', { type: 'button', class: 'primary', onclick: () => { S.settingsOpen = false; ui.render(); } }, 'Close settings'),
  );
}

export const settingsButton = (): HTMLElement => h('button', { type: 'button', 'aria-expanded': S.settingsOpen ? 'true' : 'false', 'data-k': 'settings-btn', onclick: () => { S.settingsOpen = !S.settingsOpen; ui.render(S.settingsOpen ? 'settings-title' : 'settings-btn'); } }, 'Settings');
