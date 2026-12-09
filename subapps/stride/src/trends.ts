// Trends (/trends): fixed 28-day ACWR, 7/14-day weight trend, protein vs load, carb readiness, EatWell bridge.

import { addDays, weekStartOf } from './acwr.ts';
import { eatWellButton } from './capture.ts';
import { h } from './dom.ts';
import { weeklySplit } from './endurance.ts';
import { weeksToGoal, weightPoints } from './insights.ts';
import { settingsButton, settingsView } from './settings.ts';
import { S, bodyWeightDisplay, currentAcwr, insights, nutritionDays, str, ui } from './store.ts';
import { barChart, progress, sectionCard } from './widgets.ts';

function loadCard(): HTMLElement {
  const a = currentAcwr();
  if (a.status === 'building') {
    return sectionCard('', h('h2', {}, 'Training load'), h('p', {}, h('strong', {}, 'Building baseline')), h('p', { class: 'small muted' }, a.note), progress((a.historyDays / a.neededDays) * 100, `${a.historyDays} of ${a.neededDays} days`, 'Days of history toward the baseline'));
  }
  const icon = a.band === 'high' ? 'ⓘ' : a.band === 'building' ? '↗' : '✓';
  return sectionCard(
    a.band === 'high' ? 'attention' : '',
    h('h2', {}, 'Training load'),
    h('p', {}, h('span', { 'aria-hidden': 'true' }, `${icon} `), `${a.ratio} · ${a.label}`),
    h('p', { class: 'small' }, a.note),
    barChart(a.series, 'Daily load, last 28 days; last 7 days outlined', 'Daily load', a.series.map((_, i) => `${27 - i} days ago`), 21),
    h('p', { class: 'small muted' }, 'Last 7 days outlined.'),
  );
}

function weightCard(): HTMLElement {
  const ins = insights();
  const win = S.weightWindow;
  const t = win === 7 ? ins.weight.trend7 : ins.weight.trend14;
  const pts = weightPoints(nutritionDays(), S.bodyComp.map((b) => ({ date: str(b.date), weight_kg: typeof b.weight_kg === 'number' ? b.weight_kg : null }))).filter((p) => p.date > addDays(S.today, -win));
  let text = 'Add a few more weigh-ins to see a trend.';
  if (t.kg !== null) {
    const rate = t.ratePerWeek;
    const w = weeksToGoal(t.kg, ins.weight.goalKg, rate);
    text = `${win}-day trend ${bodyWeightDisplay(t.kg)}${rate === null || Math.abs(rate) < 0.05 ? ', steady' : `, ${rate < 0 ? 'down' : 'up'} ${bodyWeightDisplay(Math.abs(rate))}/week`}.${ins.weight.goalKg !== null && w !== null ? (w === 0 ? ' At your goal weight.' : ` About ${w} week${w === 1 ? '' : 's'} to goal weight ${bodyWeightDisplay(ins.weight.goalKg)} (estimate).`) : ''}`;
  }
  const toggle = (n: 7 | 14): HTMLElement => h('button', { type: 'button', 'aria-pressed': win === n ? 'true' : 'false', 'data-k': `win-${n}`, onclick: () => { S.weightWindow = n; ui.render(`win-${n}`); } }, `${n} days`);
  return sectionCard('health', h('h2', {}, 'Weight'), h('div', { class: 'wrap', role: 'group', 'aria-label': 'Trend window' }, toggle(7), toggle(14)), h('p', {}, text), pts.length >= 2 ? barChart(pts.map((p) => p.kg), `Weigh-ins, last ${win} days`, 'Weigh-ins (kg)', pts.map((p) => p.date)) : null, h('p', { class: 'small muted' }, 'Daily weigh-ins vary with water; the trend smooths them.'));
}

function splitHistory(): HTMLElement {
  const acts = S.activities.map((a) => ({ start: str(a.start), hr_zones: Array.isArray(a.hr_zones) ? (a.hr_zones as number[]) : null }));
  const start = weekStartOf(S.today);
  const lines = [0, 1, 2, 3].map((i) => ({ w: addDays(start, -7 * i), s: weeklySplit(acts, addDays(start, -7 * i)) })).filter((x) => x.s);
  return sectionCard('endurance', h('h2', {}, '80/20 by week'), lines.length ? h('ul', {}, ...lines.map((x) => h('li', {}, `Week of ${x.w.slice(5)}: ${x.s!.headline}`))) : h('p', { class: 'small muted' }, 'Log runs with heart-rate zones to see this.'));
}

export function trendsView(): HTMLElement[] {
  const ins = insights();
  const out: HTMLElement[] = [h('div', { class: 'between' }, h('h1', {}, 'Trends'), settingsButton())];
  if (S.settingsOpen) out.push(settingsView());
  out.push(loadCard(), weightCard(), sectionCard('health', h('h2', {}, 'Protein and load'), h('p', {}, ins.protein.text)));
  if (ins.carb) out.push(sectionCard('health', h('h2', {}, 'Long-run carb readiness'), h('p', {}, ins.carb.tip)));
  out.push(splitHistory(), sectionCard('health', h('h2', {}, 'Fueling'), h('p', { class: 'small muted' }, ins.empty ? ins.emptyText : 'Meals are logged in EatWell. Stride only reads daily totals.'), eatWellButton()));
  return out;
}
