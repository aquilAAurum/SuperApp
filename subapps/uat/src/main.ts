// Test checklist (SA-2026-013): Nick runs a build's Pixel checklist on the phone and hands the
// result to the chat as one Markdown report. Checklists are data in the bundle (./checklists);
// results live in this app's synced collections (uat_runs, uat_results). Bridge API 1.5 only:
// app.*, sys.capabilities, data.*, device.info, nav.share, files.upload. DOM via createElement and
// textContent only (no innerHTML), no dialogs, no network.
import { applyTheme } from './theme.ts';
import { connect, BridgeError } from '@superapp/sdk';
import { CHECKLISTS } from './checklists/index.ts';
import {
  APP_VERSION,
  byItem,
  COLLECTIONS,
  emptyResult,
  filterItems,
  FILTER_LABEL,
  latestRun,
  parseNumber,
  progress,
  RESULT_LABEL,
  RESULTS,
  resultId,
  sections,
  shotFile,
  shotKey,
  type Checklist,
  type Filter,
  type Item,
  type ItemResult,
  type Result,
  type Run,
} from './model.ts';
import { buildReport, toBase64, type ReportEnv } from './report.ts';

const sa = connect({ appId: 'uat' });

type View = 'home' | 'list' | 'item' | 'report';
const state = {
  view: 'home' as View,
  checklist: null as Checklist | null,
  index: 0,
  filter: 'all' as Filter,
  runs: [] as Run[],
  results: [] as ItemResult[],
  loaded: false,
  confirmNewRun: false,
  env: {
    appVersion: APP_VERSION,
    shellVersion: null,
    apiVersion: null,
    platform: null,
    model: null,
    osVersion: null,
    webView: null,
    formFactor: null,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    now: new Date(),
  } as ReportEnv,
};
/** Records this phone has written, so the next write is an update (the mirror may not have answered yet). */
const known = new Set<string>();
/** Local copy of each result while it is being edited; the subscription catches up behind it. */
const drafts = new Map<string, ItemResult>();
let returnFocus: string | null = null;

// ---- tiny DOM helpers ---------------------------------------------------------------------------

type Child = Node | string | null | false | undefined;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | boolean> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false) continue;
    if (k === 'class') n.className = String(v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== false && c !== undefined) n.append(c);
  return n;
}
const $ = (id: string) => document.getElementById(id);

function button(label: string, onClick: () => void, cls = '', attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = el('button', { type: 'button', class: cls, ...attrs }, label);
  b.addEventListener('click', onClick);
  return b;
}

function say(text: string): void {
  const s = $('status');
  if (s) s.textContent = text;
}

function alertLine(text: string): void {
  const a = $('alert');
  if (!a) return;
  a.textContent = text;
  a.hidden = !text;
}

const errText = (err: unknown) => (err instanceof BridgeError ? err.code : 'unexpected error');

// ---- data ---------------------------------------------------------------------------------------

const runOf = (c: Checklist) => latestRun(state.runs, c.id);

function resultsFor(c: Checklist): Map<string, ItemResult> {
  const run = runOf(c);
  const m = byItem(state.results, run?.id ?? null);
  for (const d of drafts.values()) if (run && d.run === run.id) m.set(d.item, d);
  return m;
}

/** Writes run one after another, so a first create always lands before the update that follows it. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn);
  queue = p.catch(() => undefined);
  return p;
}

async function ensureRun(c: Checklist): Promise<Run> {
  const have = runOf(c);
  if (have) return have;
  const { record } = await sa.data.create<Run>(COLLECTIONS.runs, { checklist: c.id, build: '', started_at: new Date().toISOString() });
  known.add(record.id);
  state.runs = [...state.runs, record];
  return record;
}

function saveResult(c: Checklist, item: Item, patch: Partial<Pick<ItemResult, 'result' | 'values' | 'note' | 'shots'>>): Promise<void> {
  return serial(async () => {
    try {
      const run = await ensureRun(c);
      const id = resultId(run.id, item.id);
      const base = drafts.get(id) ?? state.results.find((r) => r.id === id && !r.deleted) ?? emptyResult(run.id, c.id, item.id);
      const next: ItemResult = { ...base, ...patch, at: new Date().toISOString() };
      drafts.set(id, next);
      const data = { run: run.id, checklist: c.id, item: item.id, result: next.result, values: next.values, note: next.note, shots: next.shots, at: next.at };
      const exists = known.has(id) || state.results.some((r) => r.id === id);
      const res = exists ? await sa.data.update(COLLECTIONS.results, id, data) : await sa.data.create(COLLECTIONS.results, data, id);
      known.add(id);
      say(res.pending ? 'Saved on this phone; waiting for your server.' : 'Saved.');
    } catch (err) {
      say(`Couldn't save: ${errText(err)}.`);
      void sa.sys.log('warn', 'uat.save_failed', { item: item.id, code: errText(err) }).catch(() => undefined);
    }
  });
}

function saveBuild(c: Checklist, build: string): Promise<void> {
  return serial(async () => {
    try {
      const run = await ensureRun(c);
      const res = await sa.data.update(COLLECTIONS.runs, run.id, { build });
      state.runs = state.runs.map((r) => (r.id === run.id ? { ...r, build } : r));
      say(res.pending ? 'Saved on this phone; waiting for your server.' : 'Saved.');
    } catch (err) {
      say(`Couldn't save: ${errText(err)}.`);
    }
  });
}

function newRun(c: Checklist): Promise<void> {
  return serial(async () => {
    try {
      const previous = runOf(c);
      const { record } = await sa.data.create<Run>(COLLECTIONS.runs, { checklist: c.id, build: previous?.build ?? '', started_at: new Date().toISOString() });
      known.add(record.id);
      state.runs = [...state.runs, record];
      state.confirmNewRun = false;
      render();
      say('New run started. The earlier run stays on your server.');
    } catch (err) {
      say(`Couldn't start a new run: ${errText(err)}.`);
    }
  });
}

// ---- screens ------------------------------------------------------------------------------------

const SHOT_HINT = "Supra can't take screenshots. Use the phone's (power + volume down) and rename the file to the name shown, e.g. P2-1_F-2.png. Recordings (.mp4) use the screen recorder.";

function bar(backLabel: string | null, onBack: () => void, extra?: Child): HTMLElement {
  return el('div', { class: 'bar' }, backLabel ? button(`← ${backLabel}`, onBack, 'ghost', { 'data-testid': 'back', 'aria-label': `Back to ${backLabel.toLowerCase()}` }) : null, el('span', { class: 'spacer' }), extra);
}

function progressLine(c: Checklist): string {
  const p = progress(c, resultsFor(c));
  return `${p.done} of ${p.total} done · ${p.fail} failed · ${p.blocked} blocked`;
}

function home(): HTMLElement {
  const list = el('ul', { class: 'plain', 'data-testid': 'checklists' });
  for (const c of CHECKLISTS) {
    const b = button('', () => open(c), 'card-button', { id: `open-${c.id}`, 'data-testid': `open-${c.id}` });
    b.append(el('span', { class: 'strong block' }, c.title), el('span', { class: 'muted block small' }, progressLine(c)));
    list.append(el('li', {}, b));
  }
  return el(
    'main',
    { class: 'view' },
    el('h1', { tabindex: '-1' }, 'Test checklist'),
    el('p', { class: 'muted' }, 'Pick the build you are checking. Mark each item, type the numbers, tick the screenshots, then send the Report to the chat.'),
    list,
    el('p', { class: 'hint' }, SHOT_HINT),
  );
}

function listView(c: Checklist): HTMLElement {
  const results = resultsFor(c);
  const p = progress(c, results);
  const run = runOf(c);
  const build = el('input', { id: 'build', type: 'text', maxlength: '200', autocomplete: 'off', value: run?.build ?? '', 'aria-describedby': 'build-hint' });
  build.addEventListener('change', () => void saveBuild(c, build.value.trim()));

  const filters = el('div', { class: 'filters', role: 'group', 'aria-label': 'Show' });
  for (const f of ['all', 'notdone', 'problems'] as Filter[]) {
    filters.append(
      button(FILTER_LABEL[f], () => {
        state.filter = f;
        returnFocus = `filter-${f}`;
        render();
      }, state.filter === f ? 'chip on' : 'chip', { id: `filter-${f}`, 'aria-pressed': String(state.filter === f) }),
    );
  }

  const shown = filterItems(c, results, state.filter);
  const groups = el('div', { class: 'groups', 'data-testid': 'items' });
  for (const g of sections(shown)) {
    const ul = el('ul', { class: 'plain' });
    for (const item of g.items) {
      const res = results.get(item.id)?.result ?? '';
      const b = button('', () => openItem(c, c.items.indexOf(item)), 'item-button', { id: `item-${item.id}`, 'data-testid': `item-${item.id}` });
      b.append(el('span', { class: 'iid' }, item.id), el('span', { class: 'ititle' }, item.title), el('span', { class: `badge r-${res || 'none'}` }, RESULT_LABEL[res]));
      ul.append(el('li', {}, b));
    }
    groups.append(el('section', {}, el('h2', {}, g.section), ul));
  }
  if (!shown.length) groups.append(el('p', { class: 'muted' }, state.filter === 'notdone' ? 'Nothing here: every item is done.' : 'No failed or blocked items.'));

  const newRunBox = state.confirmNewRun
    ? el(
        'div',
        { class: 'card' },
        el('p', {}, 'This starts an empty run of the same checklist. The current run stays on your server.'),
        el('div', { class: 'row' }, button('Start the new run', () => void newRun(c), 'primary', { id: 'new-run-yes' }), button('Cancel', () => {
          state.confirmNewRun = false;
          returnFocus = 'new-run';
          render();
        }, 'ghost', { id: 'new-run-no' })),
      )
    : button('Start a new run', () => {
        state.confirmNewRun = true;
        returnFocus = 'new-run-yes';
        render();
      }, 'ghost wide', { id: 'new-run' });

  return el(
    'main',
    { class: 'view' },
    el('h1', { tabindex: '-1' }, c.title),
    el('div', { class: 'field' }, el('label', { for: 'build' }, 'Build under test'), build, el('span', { id: 'build-hint', class: 'hint' }, 'APK, CI run and SHA, e.g. "P2-1 S1 debug APK, run 47012345678, 58f849b".')),
    el('div', { class: 'field' }, el('progress', { max: String(p.total), value: String(p.done), 'aria-label': 'Progress' }), el('p', { 'data-testid': 'progress' }, progressLine(c))),
    button('Report', () => go('report'), 'primary wide', { id: 'open-report', 'data-testid': 'open-report' }),
    filters,
    el('p', { class: 'hint' }, SHOT_HINT),
    groups,
    newRunBox,
  );
}

function itemView(c: Checklist, item: Item): HTMLElement {
  const results = resultsFor(c);
  const run = runOf(c);
  const r = (run && results.get(item.id)) || null;
  const current = (): ItemResult => {
    const rr = runOf(c);
    const id = rr ? resultId(rr.id, item.id) : '';
    return drafts.get(id) ?? (rr ? resultsFor(c).get(item.id) : undefined) ?? emptyResult(rr?.id ?? '', c.id, item.id);
  };

  const body = el('main', { class: 'view item' });
  body.append(
    el('h1', { tabindex: '-1' }, `${item.id} · ${item.title}`),
    el('p', { class: 'muted small' }, [item.section, item.severity, item.standard].filter(Boolean).join(' · ')),
    el('h2', {}, 'Before you start'),
    el('ul', { class: 'pre' }, ...item.pre.map((x) => el('li', {}, x))),
    el('h2', {}, 'Steps'),
    el('ol', { class: 'steps' }, ...item.steps.map((x) => el('li', {}, x))),
    el('h2', {}, 'Expected'),
    el('p', { class: 'expected' }, item.expected),
  );

  if (item.measures.length) {
    const fs = el('fieldset', {}, el('legend', {}, 'Record'));
    for (const m of item.measures) {
      const wrap = el('div', { class: 'runs' });
      for (let i = 0; i < m.runs; i++) {
        const id = `m-${m.key}-${i}`;
        const v = r?.values[m.key]?.[i];
        const input = el('input', { id, type: 'text', inputmode: 'decimal', autocomplete: 'off', maxlength: '12', value: typeof v === 'number' ? String(v) : '' });
        // WCAG 3.3.1: a value that is not a number is named in text, and is not saved over the last good one.
        const err = el('span', { id: `${id}-err`, class: 'field-error', hidden: true }, 'Numbers only, e.g. 412 or 1.5. Not saved.');
        input.addEventListener('change', () => {
          const n = parseNumber(input.value);
          const invalid = input.value.trim() !== '' && n === null;
          input.setAttribute('aria-invalid', String(invalid));
          err.hidden = !invalid;
          if (invalid) input.setAttribute('aria-describedby', err.id);
          else input.removeAttribute('aria-describedby');
          if (invalid) return;
          const values = { ...current().values };
          const arr = Array.from({ length: m.runs }, (_, k) => values[m.key]?.[k] ?? null);
          arr[i] = n;
          values[m.key] = arr;
          void saveResult(c, item, { values });
        });
        const label = m.runs > 1 ? `${m.label}, run ${i + 1} (${m.unit})` : `${m.label} (${m.unit})`;
        wrap.append(el('div', { class: 'field' }, el('label', { for: id }, label), input, err));
      }
      fs.append(wrap);
    }
    body.append(fs);
  }

  const shots = el('fieldset', {}, el('legend', {}, 'Screenshots'), el('p', { class: 'hint' }, SHOT_HINT));
  for (const s of item.shots) {
    const key = shotKey(s);
    const file = shotFile(c, item, s);
    const st = r?.shots[key];
    const box = el('input', { id: `shot-${key}`, type: 'checkbox', 'aria-describedby': `shot-${key}-shows` });
    box.checked = !!st?.taken;
    const label = el('input', { id: `shot-${key}-label`, type: 'text', maxlength: '80', autocomplete: 'off', value: st?.label ?? '' });
    const write = () => void saveResult(c, item, { shots: { ...current().shots, [key]: { taken: box.checked, label: label.value.trim() } } });
    box.addEventListener('change', write);
    label.addEventListener('change', write);
    shots.append(
      el(
        'div',
        { class: 'shot' },
        el('div', { class: 'check' }, box, el('label', { for: `shot-${key}` }, `Taken: ${file}`)),
        el('p', { id: `shot-${key}-shows`, class: 'hint' }, `Must show: ${s.shows}`),
        el('div', { class: 'field' }, el('label', { for: `shot-${key}-label` }, `Label for ${file}`), label),
      ),
    );
  }
  body.append(shots);

  const resultSet = el('fieldset', { class: 'results' }, el('legend', {}, 'Result'));
  for (const res of RESULTS) {
    const radio = el('input', { id: `result-${res}`, type: 'radio', name: 'result', value: res });
    radio.checked = r?.result === res;
    radio.addEventListener('change', () => {
      if (radio.checked) void saveResult(c, item, { result: res as Result });
    });
    resultSet.append(el('div', { class: `opt r-${res}` }, radio, el('label', { for: `result-${res}` }, RESULT_LABEL[res])));
  }
  body.append(resultSet);

  const note = el('textarea', { id: 'note', maxlength: '2000', rows: '4' });
  note.value = r?.note ?? '';
  note.addEventListener('change', () => void saveResult(c, item, { note: note.value }));
  body.append(el('div', { class: 'field' }, el('label', { for: 'note' }, 'Note'), note));

  const prev = button('Previous', () => openItem(c, state.index - 1), 'ghost', { id: 'prev' });
  const next = button('Next', () => openItem(c, state.index + 1), 'primary', { id: 'next' });
  prev.disabled = state.index <= 0;
  next.disabled = state.index >= c.items.length - 1;
  body.append(el('div', { class: 'row nav' }, prev, next));
  return body;
}

function reportView(c: Checklist): HTMLElement {
  state.env.now = new Date();
  const rep = buildReport(c, runOf(c), resultsFor(c), state.env);
  const share = button('Share as text', () => void shareReport(rep.title, rep.shareText), 'primary wide', { id: 'share', 'data-testid': 'share' });
  const save = button('Save .md to my server', () => void uploadReport(rep.fileName, rep.markdown), 'ghost wide', { id: 'save', 'data-testid': 'save' });
  return el(
    'main',
    { class: 'view' },
    el('h1', { tabindex: '-1' }, `Report: ${c.label}`),
    el('p', {}, progressLine(c)),
    el('p', { class: 'hint' }, `Attach to the chat: the shared text, or the file ${rep.fileName} with the screenshots listed at its end.`),
    share,
    save,
    el('h2', {}, 'Preview'),
    el('pre', { class: 'preview', tabindex: '0', 'aria-label': 'Report preview', 'data-testid': 'report-preview' }, rep.markdown),
  );
}

async function shareReport(title: string, text: string): Promise<void> {
  try {
    const r = await sa.nav.share({ title, text });
    say(r.shared ? 'Shared.' : 'Nothing shared.');
  } catch (err) {
    say(err instanceof BridgeError && err.code === 'UNAVAILABLE' ? 'No share sheet here.' : `Couldn't share: ${errText(err)}.`);
  }
}

async function uploadReport(name: string, markdown: string): Promise<void> {
  say('Saving the file to your server…');
  try {
    const f = await sa.files.upload({ name, mime: 'text/markdown', dataBase64: toBase64(markdown), tags: ['uat'] });
    say(`Saved to your server as ${f.name}.`);
  } catch (err) {
    const code = errText(err);
    say(code === 'SCOPE_DENIED' ? 'Supra needs your OK to save files (files.write).' : code === 'UNAVAILABLE' || code === 'OFFLINE_QUEUED' ? "Couldn't save the file: needs your server." : `Couldn't save the file: ${code}.`);
  }
}

// ---- navigation and render ------------------------------------------------------------------------

function header(): HTMLElement {
  const c = state.checklist;
  if (state.view === 'home' || !c) return bar(null, () => undefined);
  if (state.view === 'list') return bar('Checklists', back);
  if (state.view === 'item') return bar('List', back, el('span', { class: 'muted small', 'data-testid': 'position' }, `${state.index + 1} of ${c.items.length}`));
  return bar('List', back);
}

function render(): void {
  const c = state.checklist;
  const body = state.view === 'home' || !c ? home() : state.view === 'list' ? listView(c) : state.view === 'item' ? itemView(c, c.items[state.index]!) : reportView(c);
  const app = $('app')!;
  app.replaceChildren(
    header(),
    el('p', { id: 'alert', role: 'alert', class: 'error', hidden: true }),
    body,
    el('p', { id: 'status', role: 'status', class: 'status' }, state.loaded ? '' : 'Loading…'),
  );
  const target = (returnFocus && $(returnFocus)) || document.querySelector<HTMLElement>('main h1');
  returnFocus = null;
  target?.focus();
}

function go(view: View): void {
  state.view = view;
  state.confirmNewRun = false;
  void sa.app.handleBack(view !== 'home').catch(() => undefined);
  returnFocus = null; // a new screen starts at its heading
  render();
  $('app')!.scrollTop = 0;
}

function open(c: Checklist): void {
  state.checklist = c;
  state.filter = 'all';
  go('list');
}

function openItem(c: Checklist, index: number): void {
  if (index < 0 || index >= c.items.length) return;
  state.index = index;
  go('item');
}

function back(): void {
  const c = state.checklist;
  if (state.view === 'item' && c) {
    const id = c.items[state.index]!.id;
    state.view = 'list';
    // Back to the item's row; if the filter now hides it, focus falls back to the heading.
    returnFocus = filterItems(c, resultsFor(c), state.filter).some((i) => i.id === id) ? `item-${id}` : null;
    void sa.app.handleBack(true).catch(() => undefined);
    render();
    return;
  }
  if (state.view === 'report') {
    state.view = 'list';
    returnFocus = 'open-report';
    render();
    return;
  }
  if (state.view === 'list' && c) {
    state.view = 'home';
    returnFocus = `open-${c.id}`;
    void sa.app.handleBack(false).catch(() => undefined);
    render();
  }
}

async function loadEnv(): Promise<void> {
  try {
    const caps = await sa.sys.capabilities();
    Object.assign(state.env, { shellVersion: caps.shellVersion, apiVersion: caps.apiVersion, platform: caps.platform, formFactor: caps.formFactor });
  } catch {
    // keep "unknown"
  }
  try {
    const info = await sa.call<{ model?: string; osVersion?: string; webViewVersion?: string }>('device.info');
    Object.assign(state.env, { model: info.model || null, osVersion: info.osVersion || null, webView: info.webViewVersion || null });
  } catch {
    // device.info is optional: the report says "unknown"
  }
}

async function main(): Promise<void> {
  const ctx = await sa.ready;
  applyTheme(document.documentElement, ctx);
  document.documentElement.lang = ctx.locale || 'en';
  await sa.app.setTitle('Test checklist');
  try {
    sa.app.onBack(back);
  } catch {
    // shells before API 1.2: Back closes the app
  }
  state.env.apiVersion = ctx.apiVersion;
  state.env.formFactor = ctx.formFactor;
  // Lists re-render on changes; an open item keeps its fields as typed (drafts carry its state).
  const refresh = () => {
    if (state.view === 'home' || state.view === 'list') {
      const active = document.activeElement?.id || null;
      returnFocus = active && active !== 'build' ? active : returnFocus;
      if (active === 'build') return; // don't redraw under the cursor
      render();
    }
  };
  await sa.data.subscribe<Run>(COLLECTIONS.runs, (items) => {
    state.runs = items.filter((x) => !x.deleted);
    for (const r of state.runs) known.add(r.id);
    refresh();
  });
  await sa.data.subscribe<ItemResult>(COLLECTIONS.results, (items) => {
    state.results = items.map((x) => ({ ...x, values: x.values ?? {}, shots: x.shots ?? {}, note: x.note ?? '', result: (x.result ?? '') as Result }));
    for (const r of state.results) {
      known.add(r.id);
      const d = drafts.get(r.id);
      if (d && r.at >= d.at) drafts.delete(r.id);
    }
    state.loaded = true;
    refresh();
  });
  sa.data.onSyncFailed((e) => alertLine(`A change to ${e.collection} needs attention (${e.status}). Open Settings → Sync centre.`));
  state.loaded = true;
  render();
  await sa.app.ready();
  await loadEnv();
  if (!sa.isHosted) say('Standalone mode: results are kept in memory only.');
}

main().catch((err) => {
  alertLine('Could not connect to Supra.');
  void sa.sys.log('error', 'uat.start_failed', { message: String(err).slice(0, 200) }).catch(() => undefined);
});
