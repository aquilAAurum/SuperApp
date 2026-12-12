// Weather tips (HD-9, T-112): a calm strip on Today with 1-tap proposals from the pure weather rules engine, and
// the "Weather insights" Eye-Icon sheet that switches each rule on or off. Runs fully locally over the synced
// core_forecast copy. Nothing is ever added or moved without a tap, and no raw alert text is rendered.
import { flip } from './actions.ts';
import { dayCapacity } from './engine.ts';
import { button, glyph, h } from './dom.ts';
import { weekdayName } from './fmt.ts';
import { addDays, sanitizeText, type HomeTask, type WeatherProposal, type WeatherRuleId, type Ymd } from './model.ts';
import { openSheet } from './sheet.ts';
import { S, assets, busySpans, clearWeatherState, deleteRec, haptic, newId, putTask, setWeatherState, taskById, tasks, ui, weatherStateRows } from './store.ts';
import { evaluateWeatherProposals, extractForecast, isQuietHours, isRuleEnabled } from './weather-rules.ts';

const RULES: ReadonlyArray<{ id: WeatherRuleId; label: string; hint: string }> = [
  { id: 'dry_flip', label: 'Dry-window flips', hint: 'Suggest a drier day for outdoor tasks.' },
  { id: 'freeze', label: 'Freeze & winterize guards', hint: 'Remind me before the first freeze and deep cold.' },
  { id: 'pre_storm', label: 'Pre-storm prep', hint: 'A short prep task when a storm alert is active.' },
  { id: 'post_storm', label: 'Post-storm & heavy-rain checks', hint: 'A quick look around after a storm or heavy rain.' },
];

const SAVE_FAIL = "That couldn't be saved. Try again.";

/**
 * The weather input on a checklist item (0.3.0): items marked "Needs dry weather" show a calm hint read from the
 * synced forecast for their day (or today for loose items). Thresholds match the dry-window rules (weather-rules.ts).
 */
export function dryHint(t: HomeTask): { text: string; wet: boolean } | null {
  if (!t.needs_dry) return null;
  const day = t.planned_day && /^\d{4}-\d{2}-\d{2}$/.test(t.planned_day) && t.planned_day > S.today ? t.planned_day : S.today;
  const when = day === S.today ? 'today' : weekdayName(day);
  const fc = S.forecastOk && S.forecast.length > 0 ? extractForecast(S.forecast as never).days.find((d) => d.date === day) : undefined;
  if (!fc) return { text: 'Needs dry weather', wet: false };
  if ((fc.pop ?? 0) >= 50 || (fc.qpf ?? 0) >= 0.25) return { text: `Needs dry weather · rain likely ${when}`, wet: true };
  if ((fc.pop ?? 0) < 30 && (fc.qpf ?? 0) < 0.1) return { text: `Needs dry weather · dry ${when}`, wet: false };
  return { text: `Needs dry weather · showers possible ${when}`, wet: false };
}
const short = (day: Ymd): string => weekdayName(day).slice(0, 3);

/** The proposals for today, evaluated locally. Empty when no forecast is synced. */
export function weatherProposals(): WeatherProposal[] {
  if (!S.forecastOk || S.forecast.length === 0) return [];
  const fc = extractForecast(S.forecast as never);
  if (fc.days.length === 0 && fc.alerts.length === 0) return [];
  const freeMinByDay: Record<Ymd, number> = {};
  if (S.agendaOk) for (let i = 0; i <= 6; i++) {
    const d = addDays(S.today, i);
    freeMinByDay[d] = dayCapacity(d, busySpans(d), []).freeMin;
  }
  const now = new Date();
  return evaluateWeatherProposals({
    today: S.today,
    nowMs: now.getTime(),
    forecast: fc.days,
    alerts: fc.alerts,
    tasks: tasks(),
    assets: assets(),
    state: weatherStateRows(),
    ...(S.agendaOk ? { freeMinByDay } : {}),
    quiet: isQuietHours(now.getHours() * 60 + now.getMinutes()),
  });
}

async function dismiss(p: WeatherProposal): Promise<void> {
  try {
    await setWeatherState(p.dismissKey, 'dismissed', p.capId ? { cap_id: p.capId } : {});
  } catch {
    ui.toast(SAVE_FAIL);
    return void ui.render();
  }
  ui.render();
  ui.toast('Okay, noted.', { ms: 8000, undo: async () => { await clearWeatherState(p.dismissKey).catch(() => undefined); ui.render(); } });
}

async function alreadyWinterized(p: WeatherProposal): Promise<void> {
  const year = p.seasonYear ?? Number(S.today.slice(0, 4));
  try {
    await setWeatherState(p.suppressKey ?? 'winterized', 'suppressed', { season_year: year });
  } catch {
    ui.toast(SAVE_FAIL);
    return void ui.render();
  }
  ui.render();
  ui.toast('Great. No more winterizing tips this season.', { ms: 8000, undo: async () => { await clearWeatherState(p.suppressKey ?? 'winterized', year).catch(() => undefined); ui.render(); } });
}

async function addProposed(p: WeatherProposal): Promise<void> {
  const t: HomeTask = { id: newId(), kind: p.kind ?? 'task', title: sanitizeText(p.title, { max: 200 }), status: 'open', soft_window: 'today', assignee: 'either', recurrence_mode: 'none' };
  if (p.criticality) t.criticality = p.criticality;
  if (p.hard_due_on) t.hard_due_on = p.hard_due_on;
  if (p.assetId) t.asset = p.assetId;
  try {
    await putTask(t);
    // Remember the tip so it does not come back (storm tips dedupe by cap_id).
    await setWeatherState(p.dismissKey, 'dismissed', p.capId ? { cap_id: p.capId } : {});
  } catch {
    ui.toast(SAVE_FAIL);
    return void ui.render();
  }
  haptic();
  ui.render();
  ui.toast('Added.', {
    ms: 10_000,
    undo: async () => {
      await deleteRec('tasks_items', t.id).catch(() => undefined);
      await clearWeatherState(p.dismissKey).catch(() => undefined);
      ui.render();
    },
  });
}

function card(p: WeatherProposal): HTMLElement {
  const title = sanitizeText(p.title, { max: 200 });
  const t = p.action === 'flip' ? taskById(p.taskId) : null;
  const actions: HTMLElement[] = [];
  if (p.action === 'flip' && p.toDay && p.fromDay) {
    const toDay = p.toDay;
    actions.push(
      button(`Flip to ${short(toDay)}`, () => { if (t) void flip(t, toDay); else ui.render(); }, { class: 'primary', 'aria-label': `Flip to ${short(toDay)}: ${title}` }),
      button(`Keep ${short(p.fromDay)}`, () => void dismiss(p), { class: 'secondary', 'aria-label': `Keep ${short(p.fromDay)}: ${title}` }),
    );
  } else {
    actions.push(button('Add task', () => void addProposed(p), { class: 'primary', 'aria-label': `Add task: ${title}` }));
    actions.push(
      p.suppressKey
        ? button('Already winterized', () => void alreadyWinterized(p), { class: 'secondary' })
        : button('Dismiss', () => void dismiss(p), { class: 'secondary', 'aria-label': `Dismiss: ${title}` }),
    );
  }
  return h(
    'li',
    { class: 'card inner', 'data-k': `wx:${p.id}` },
    h('p', {}, glyph('☁'), ' ', h('strong', {}, title)),
    p.detail ? h('p', { class: 'muted small' }, sanitizeText(p.detail, { max: 120 })) : null,
    h('div', { class: 'row' }, ...actions),
  );
}

/** The calm strip, or null when there is nothing to suggest. */
export function weatherStrip(): HTMLElement | null {
  const list = weatherProposals();
  if (list.length === 0) return null;
  return h('section', { class: 'card', 'aria-label': 'Weather tips' }, h('h2', {}, 'Weather tips'), h('ul', {}, ...list.map(card)));
}

/** The always-available Eye-Icon control in Today's header. */
export function weatherRulesButton(): HTMLButtonElement {
  return h('button', { type: 'button', class: 'secondary', 'data-k': 'wx-rules', onclick: () => openWeatherRules() }, glyph('👁'), ' Weather rules');
}

export function openWeatherRules(): void {
  openSheet('Weather insights', (api) => {
    const rows = weatherStateRows();
    const year = Number(S.today.slice(0, 4));
    const winterized = rows.some((r) => r.key === 'winterized' && r.season_year === year && r.status === 'suppressed');
    const sw = (r: (typeof RULES)[number]): HTMLElement => {
      const on = isRuleEnabled(r.id, rows);
      const key = `rule:${r.id}`;
      return h(
        'div',
        { class: 'stack' },
        h(
          'button',
          {
            type: 'button',
            role: 'switch',
            'aria-checked': on ? 'true' : 'false',
            class: 'opt',
            'data-k': `wx-${r.id}`,
            onclick: () => {
              const run = on ? setWeatherState(key, 'suppressed') : clearWeatherState(key);
              void run.then(() => { api.redraw(); ui.render(); }, () => ui.toast(SAVE_FAIL));
            },
          },
          `${r.label}: ${on ? 'On' : 'Off'}`,
        ),
        h('p', { class: 'muted small' }, r.hint),
      );
    };
    api.body.replaceChildren(
      h('p', { class: 'muted' }, 'Tips come from the forecast already on this phone. Nothing is added until you tap.'),
      ...RULES.map(sw),
      ...(winterized
        ? [h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'Winterizing is marked done for this season.'), button('Reset seasonal winterization', () => {
            void clearWeatherState('winterized', year).then(() => { api.redraw(); ui.render(); }, () => ui.toast(SAVE_FAIL));
          }, { class: 'secondary', 'data-k': 'wx-reset' }))]
        : []),
    );
    api.footer.replaceChildren(button('Done', () => api.close(), { class: 'primary' }));
  });
}
