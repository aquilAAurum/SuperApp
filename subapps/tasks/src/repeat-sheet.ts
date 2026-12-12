// One-touch recurrence chooser (HD-11): the row's repeat button opens this sheet; one tap on a cadence saves it,
// closes the sheet and offers Undo. Custom asks for "every N days / weeks / months".
import { button, glyph, h } from './dom.ts';
import { sanitizeText, type HomeTask } from './model.ts';
import { CADENCES, cadenceLabel, cadenceOf, customDays, monthsIn, withCadence, type CustomUnit } from './recur.ts';
import { openSheet } from './sheet.ts';
import { haptic, putTask, taskById, ui } from './store.ts';
import { errorLine, labelled, selectOf, textInput, type Opt } from './widgets.ts';

const UNITS: readonly Opt<CustomUnit>[] = [
  { value: 'days', label: 'days' },
  { value: 'weeks', label: 'weeks' },
  { value: 'months', label: 'months' },
];

async function save(before: HomeTask, intervalDays: number | null): Promise<boolean> {
  const next = withCadence(before, intervalDays);
  try {
    await putTask(next);
  } catch {
    ui.toast("That change couldn't be saved. Nothing was lost; try again.");
    return false;
  }
  haptic();
  ui.render();
  ui.toast(intervalDays === null ? 'Does not repeat.' : `Repeats: ${cadenceLabel(next)}.`, {
    ms: 8000,
    undo: async () => {
      await putTask(before).catch(() => undefined);
      ui.render();
    },
  });
  return true;
}

function initialCustom(t: HomeTask): { n: string; unit: CustomUnit } {
  const d = t.interval_days ?? 0;
  if (!d) return { n: '2', unit: 'weeks' };
  const m = monthsIn(d);
  if (m) return { n: String(m), unit: 'months' };
  if (d % 7 === 0) return { n: String(d / 7), unit: 'weeks' };
  return { n: String(d), unit: 'days' };
}

export function openRepeat(taskId: string): void {
  const start = taskById(taskId);
  if (!start) return;
  const title = sanitizeText(start.title, { max: 60 });
  const custom = { open: cadenceOf(start) === 'custom', ...initialCustom(start), error: '' };
  openSheet(`Repeat ${title}`, (api) => {
    const t = taskById(taskId);
    if (!t) return void api.close();
    const cur = cadenceOf(t);
    const pick = (days: number | null): void => {
      void save(t, days).then((ok) => {
        if (ok) api.close();
      });
    };
    const opt = (label: string, on: boolean, run: () => void, extra: Record<string, string> = {}): HTMLButtonElement =>
      h('button', { type: 'button', class: 'opt', 'aria-pressed': on ? 'true' : 'false', onclick: run, ...extra }, h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'), label);
    api.body.replaceChildren(
      h('p', { class: 'muted' }, 'Tap how often. The next one appears when you check this off, so missed ones never pile up.'),
      h(
        'div',
        { class: 'radios cards', role: 'group', 'aria-label': 'How often' },
        opt('Does not repeat', cur === 'none', () => pick(null), { 'data-k': 'rep:none' }),
        ...CADENCES.map((c) => opt(c.label, cur === c.id, () => pick(c.days), { 'data-k': `rep:${c.id}` })),
        opt(cur === 'custom' ? `Custom · ${cadenceLabel(t)}` : 'Custom…', cur === 'custom', () => {
          custom.open = !custom.open;
          api.redraw();
        }, { 'data-k': 'rep:custom', 'aria-expanded': custom.open ? 'true' : 'false' }),
      ),
      ...(custom.open
        ? [
            h(
              'div',
              { class: 'card inner' },
              h(
                'div',
                { class: 'row' },
                labelled('Every', textInput(custom.n, (v) => (custom.n = v), { inputmode: 'numeric', maxlength: '4', 'data-k': 'rep-n' })),
                labelled('Unit', selectOf(UNITS, custom.unit, (v) => (custom.unit = v))),
              ),
              custom.error ? errorLine(custom.error) : null,
              button('Save custom', () => {
                const days = customDays(Number(custom.n.trim()), custom.unit);
                if (days === null) {
                  custom.error = 'Use a whole number: up to 3650 days, 521 weeks or 121 months.';
                  return api.redraw();
                }
                custom.error = '';
                pick(days);
              }, { class: 'primary', 'data-k': 'rep-save' }),
            ),
          ]
        : []),
    );
    api.footer.replaceChildren();
  });
}

/** The row's one-touch button: "↻ Weekly", or "↻ Repeat" when the item does not repeat. */
export function repeatButton(t: HomeTask): HTMLButtonElement {
  const label = cadenceLabel(t);
  const on = cadenceOf(t) !== 'none';
  return h(
    'button',
    {
      type: 'button',
      class: on ? 'secondary rep on' : 'secondary rep',
      'data-k': `rep:${t.id}`,
      'aria-label': on ? `Repeats ${label}. Change how often ${sanitizeText(t.title, { max: 60 })} repeats` : `Repeat ${sanitizeText(t.title, { max: 60 })}`,
      onclick: () => openRepeat(t.id),
    },
    glyph('↻'),
    ` ${label}`,
  );
}
