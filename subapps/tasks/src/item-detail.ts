// Item details (Home Director 0.3.0, HD-16): the deeper view behind a long-press on a checklist row, or its Details
// button (the accessible equivalent). Subtasks ("steps"), who it is for, how often it repeats, the dry-weather
// flag, when, the appliance it belongs to, notes, and the older planning tools (move, outsource, flag issue)
// for anyone who still wants them. Every control saves at once; text fields save when you leave them.
import { complete, flip, moveWeek, openPickDay } from './actions.ts';
import { openAssetDetail } from './assets-view.ts';
import { button, glyph, h } from './dom.ts';
import { plainNotes, whoOf, withExtras, withWho, type Who } from './family.ts';
import { fmtDay, fmtFullDay, fmtWeekdayDay, fmtWhen } from './fmt.ts';
import { openFlagIssue } from './flag.ts';
import { DAY_RE, sanitizeText, type HomeTask } from './model.ts';
import { openBrief, openOutsource } from './outsource.ts';
import { cadenceOf } from './recur.ts';
import { repeatButton } from './repeat-sheet.ts';
import { openSheet, type SheetApi } from './sheet.ts';
import { S, assetById, assets, deleteRec, haptic, newId, putTask, subtasksOf, taskById, ui } from './store.ts';
import { dryHint } from './weather-view.ts';
import { whoPicker, type WhoUi } from './who-view.ts';
import { chip, errorLine, labelled, selectOf, twoStep, type Opt } from './widgets.ts';

const SAVE_FAIL = "That change couldn't be saved. Nothing was lost; try again.";
const KIND_WORD: Record<HomeTask['kind'], string> = { task: 'Item', chore: 'Chore', pm: 'Maintenance', issue: 'Issue', outsource_call: 'Outsource call' };
const MAX_STEPS = 40;

let current: { api: SheetApi; id: string } | null = null;

/** Re-draws the open item details after any data change (called from main.ts render). */
export function refreshItemDetail(): void {
  current?.api.redraw();
}

async function save(next: HomeTask, message?: string, before?: HomeTask): Promise<boolean> {
  try {
    await putTask(next);
  } catch {
    ui.toast(SAVE_FAIL);
    return false;
  }
  ui.render();
  if (message) ui.toast(message, before ? { ms: 8000, undo: async () => { await putTask(before).catch(() => undefined); ui.render(); } } : {});
  return true;
}

const section = (title: string, ...kids: Array<HTMLElement | null>): HTMLElement => h('section', { class: 'stack', 'aria-label': title }, h('h2', {}, title), ...kids);

function textField(id: string, label: string, value: string, onInput: (v: string) => void, onCommit: () => void, multiline: boolean, attrs: Record<string, string> = {}): HTMLElement {
  const el = multiline ? h('textarea', { id, rows: '3', 'data-k': id, ...attrs }) : h('input', { type: 'text', id, 'data-k': id, autocomplete: 'off', ...attrs });
  el.value = value;
  el.addEventListener('input', () => onInput(el.value));
  el.addEventListener('change', onCommit);
  return labelled(label, el);
}

function steps(t: HomeTask, draft: { step: string; error: string }, api: SheetApi): HTMLElement {
  const subs = subtasksOf(t.id);
  const doneN = subs.filter((s) => s.status === 'done').length;
  const input = h('input', { type: 'text', id: 'step-new', 'data-k': 'step-new', maxlength: '200', autocomplete: 'off', placeholder: 'Add a step' });
  input.value = draft.step;
  input.addEventListener('input', () => (draft.step = input.value));
  const form = h('form', { class: 'add-row', 'aria-label': 'Add a step' }, h('label', { for: 'step-new', class: 'sr' }, 'New step'), input, h('button', { type: 'submit', class: 'secondary', 'data-k': 'step-add' }, 'Add step'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = sanitizeText(draft.step, { max: 200 });
    if (!title) return void input.focus();
    if (subs.length >= MAX_STEPS) {
      draft.error = `Up to ${MAX_STEPS} steps per item.`;
      return api.redraw();
    }
    draft.step = '';
    draft.error = '';
    const s: HomeTask = { id: newId(), kind: 'task', title, status: 'open', parent_task: t.id, recurrence_mode: 'none' };
    void putTask(s).then(() => { haptic(); ui.render(); document.getElementById('step-new')?.focus(); }, () => { draft.step = title; ui.toast(SAVE_FAIL); });
  });
  return section(
    'Steps',
    subs.length ? h('p', { class: 'muted small' }, `${doneN} of ${subs.length} done`) : h('p', { class: 'muted small' }, 'Break this into smaller steps if it helps.'),
    subs.length
      ? h(
          'ul',
          {},
          ...subs.map((s) => {
            const title = sanitizeText(s.title, { max: 200 });
            const on = s.status === 'done';
            return h(
              'li',
              { class: `card inner step${on ? ' is-done' : ''}` },
              h('button', {
                type: 'button',
                role: 'checkbox',
                class: 'done-btn',
                'aria-checked': on ? 'true' : 'false',
                'aria-label': `Step done: ${title}`,
                'data-k': `step:${s.id}`,
                onclick: () => {
                  const next: HomeTask = on ? { ...s, status: 'open' } : { ...s, status: 'done', completed_on: S.today };
                  if (on) delete next.completed_on;
                  void save(next);
                },
              }, glyph('✓')),
              h('span', { class: 'step-title' }, title),
              twoStep('Remove', 'Tap again to remove', () => void deleteRec('tasks_items', s.id).then(() => ui.render(), () => ui.toast(SAVE_FAIL)), (m) => ui.toast(m, { ms: 4000 })),
            );
          }),
        )
      : null,
    draft.error ? errorLine(draft.error) : null,
    form,
  );
}

function when(t: HomeTask): HTMLElement {
  const lines: HTMLElement[] = [];
  if (t.status === 'scheduled' && t.scheduled_start) lines.push(h('p', {}, `Scheduled visit · ${fmtWhen(t.scheduled_start)}`));
  else if (t.planned_day && DAY_RE.test(t.planned_day)) lines.push(h('p', {}, t.planned_day === S.today ? 'Today' : fmtWeekdayDay(t.planned_day)));
  else lines.push(h('p', { class: 'muted' }, 'No set day: it stays on the list until it is done.'));
  if (t.hard_due_on && DAY_RE.test(t.hard_due_on)) lines.push(h('p', {}, glyph('🔒'), ` Hard deadline ${fmtFullDay(t.hard_due_on)}`));
  const title = sanitizeText(t.title, { max: 60 });
  const mv = (label: string, run: () => void): HTMLButtonElement => button(label, run, { class: 'secondary', 'aria-label': `${label}, move ${title}` });
  return section(
    'When',
    ...lines,
    h(
      'div',
      { class: 'row', role: 'group', 'aria-label': `Move ${title}` },
      mv('Today', () => void flip(t, S.today)),
      mv('Tomorrow', () => void flip(t, 'tomorrow')),
      mv('This Weekend', () => void flip(t, 'this_weekend')),
      mv('Next Week', () => void flip(t, 'next_week')),
      mv('This Week', () => void moveWeek(t)),
      button('Pick Day', () => openPickDay(t), { class: 'secondary', 'aria-label': `Pick a day for ${title}` }),
    ),
  );
}

function appliance(t: HomeTask): HTMLElement {
  const list = assets();
  const a = t.asset ? assetById(t.asset) : null;
  const opts: Opt[] = [{ value: '', label: 'No appliance' }, ...list.map((x) => ({ value: x.id, label: x.name }))];
  return section(
    'Appliance',
    list.length
      ? labelled('Belongs to', selectOf(opts, a ? a.id : '', (v) => {
          const next: HomeTask = { ...t };
          if (v) next.asset = v;
          else delete next.asset;
          void save(next, v ? 'Linked.' : 'Unlinked.', t);
        }))
      : h('p', { class: 'muted' }, 'No appliances yet. Add them on the Appliances tab.'),
    a ? button(`Open ${a.name}`, () => openAssetDetail(a.id), { class: 'link' }) : null,
  );
}

function more(t: HomeTask): HTMLElement | null {
  const kids: HTMLElement[] = [];
  if (t.kind === 'outsource_call') kids.push(button('Open brief', () => openBrief(t), { class: 'secondary' }));
  else if (t.kind !== 'chore' && t.status !== 'scheduled' && t.status !== 'done') kids.push(button('Outsource', () => openOutsource(t), { class: 'secondary', 'aria-label': `Outsource ${sanitizeText(t.title, { max: 60 })}` }));
  if (t.kind === 'pm' || t.asset) kids.push(button('+ Flag issue', () => openFlagIssue(t.asset ? { assetId: t.asset, parent: t } : { parent: t }), { class: 'secondary' }));
  if (t.contractor_name) kids.unshift(h('p', {}, `Contractor: ${sanitizeText(t.contractor_name, { max: 120 })}`));
  return kids.length ? section('More', h('div', { class: 'row' }, ...kids)) : null;
}

export function openItemDetail(id: string): void {
  const first = taskById(id);
  if (!first) return ui.toast("We couldn't find that item.");
  const draft = { title: first.title, notes: plainNotes(first.notes), step: '', error: '', notesError: '' };
  const whoUi: WhoUi = { adding: false, q: '' };
  const api = openSheet(sanitizeText(first.title, { max: 80 }) || 'Item', (sheet) => {
    const t = taskById(id);
    if (!t) return void sheet.close();
    const done = t.status === 'done';
    const repeating = cadenceOf(t) !== 'none';
    const wx = dryHint(t);
    const commitTitle = (): void => {
      const title = sanitizeText(draft.title, { max: 200 });
      const cur = taskById(id);
      if (!cur || !title || title === cur.title) return;
      void save({ ...cur, title }, 'Renamed.', cur);
    };
    const commitNotes = (): void => {
      const cur = taskById(id);
      if (!cur) return;
      const text = sanitizeText(draft.notes, { max: 1700, multiline: true });
      const w = whoOf(cur);
      const notes = withExtras(text, w.cats.slice(1), w.people);
      if (notes === (cur.notes ?? '')) return;
      const next: HomeTask = { ...cur };
      if (notes) next.notes = notes;
      else delete next.notes;
      void save(next, 'Notes saved.');
    };
    const setWho = (who: Who): void => {
      const cur = taskById(id);
      if (cur) void save(withWho(cur, who));
    };
    const parts: Array<HTMLElement | null> = [
      h(
        'div',
        { class: 'between' },
        h('div', { class: 'row' }, chip(KIND_WORD[t.kind], '•'), done ? chip(`Done ${t.completed_on ? fmtDay(t.completed_on) : ''}`.trim(), '✓') : null),
        done
          ? repeating
            ? null
            : button('Reopen', () => { const re: HomeTask = { ...t, status: 'open' }; delete re.completed_on; void save(re, 'Reopened.', t); }, { class: 'secondary' })
          : button('Mark done', () => void complete(t), { class: 'primary', 'data-k': 'mark-done' }),
      ),
      textField('item-title', 'Name', draft.title, (v) => (draft.title = v), commitTitle, false, { maxlength: '200' }),
      steps(t, draft, sheet),
      section('Who', whoPicker(t, whoUi, setWho, () => sheet.redraw())),
      section('Repeat', h('div', { class: 'row' }, repeatButton(t)), repeating ? h('p', { class: 'muted small' }, 'The next one appears when you check this off.') : null),
      section(
        'Weather',
        h('button', {
          type: 'button',
          role: 'switch',
          class: 'opt',
          'aria-checked': t.needs_dry ? 'true' : 'false',
          'data-k': 'needs-dry',
          onclick: () => void save({ ...t, needs_dry: !t.needs_dry }, t.needs_dry ? 'No longer needs dry weather.' : 'Needs dry weather.', t),
        }, 'Needs dry weather'),
        wx ? h('p', { class: 'muted small' }, wx.text) : h('p', { class: 'muted small' }, 'Turn on for outdoor jobs: the forecast shows a hint and weather tips can suggest a drier day.'),
      ),
      when(t),
      appliance(t),
      section('Notes', textField('item-notes', 'Notes', draft.notes, (v) => (draft.notes = v), commitNotes, true, { maxlength: '1700' })),
      more(t),
      h(
        'div',
        { class: 'row' },
        twoStep('Delete item', 'Tap again to delete', () => {
          const subs = subtasksOf(t.id);
          void (async () => {
            try {
              for (const s of subs) await deleteRec('tasks_items', s.id);
              await deleteRec('tasks_items', t.id);
            } catch {
              ui.toast("That couldn't be removed. Try again.");
              return;
            }
            sheet.close();
            ui.render();
            ui.toast('Deleted.');
          })();
        }, (m) => ui.toast(m, { ms: 4000 })),
      ),
    ];
    sheet.body.replaceChildren(...parts.filter((x): x is HTMLElement => x !== null));
    sheet.footer.replaceChildren(button('Done', () => sheet.close(), { class: 'primary' }));
  }, { onClose: () => { current = null; } });
  current = { api, id };
}
