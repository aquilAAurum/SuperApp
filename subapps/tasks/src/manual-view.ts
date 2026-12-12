// Appliance manuals (Home Director 0.3.0, HD-14, HD-15). The owner picks a PDF with the existing file picker
// (files.pick), it is saved with files.upload, read on the phone (pdf-text.ts, no network), sorted into sections
// (manual-parse.ts), and the parsed result is saved as a JSON file next to it (files.upload). The appliance row
// keeps only the two file ids and a few counts (`manual_file_ids`, a 5,000-character field). The side panel
// ("sidecar") shows the summary, routine maintenance (one tap makes a repeating checklist item), spare parts with
// Amazon links, warranty and service, troubleshooting, contents, and the full text by page, plus the original.
// Downloading a manual by URL is not possible from a subapp (connect-src 'none', no server fetch method for
// files): "Find it online" opens a web search instead, and the downloaded PDF is then picked as usual.
import { amazonSearchUrl, partBuyUrl } from './amazon.ts';
import { button, glyph, h } from './dom.ts';
import { sanitizeText, type HomeAsset, type HomeTask } from './model.ts';
import { parseManual, readParsed, summarize, type ParsedManual, type SectionKind } from './manual-parse.ts';
import { extractPdfText } from './pdf-text.ts';
import { cadenceLabel } from './recur.ts';

/** "Monthly", "Seasonal / Quarterly", "Every 6 months": the same words as the repeat button. */
const every = (days: number): string => cadenceLabel({ recurrence_mode: 'after_completion', interval_days: days });
import { openSheet, type SheetApi } from './sheet.ts';
import { assetById, hasMethod, haptic, launch, logCount, newId, putAsset, putTask, sa, tasks, ui, type ManualRef } from './store.ts';
import { chip, radios, twoStep, type Opt } from './widgets.ts';

export const MANUAL_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
/** Keeps `manual_file_ids` well inside its 5,000-character field. */
export const MAX_MANUALS = 8;

const cache = new Map<string, ParsedManual>();

// ---------------------------------------------------------------- bytes

export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

const nextFrame = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** PDF bytes → parsed manual (never throws: a failure becomes `problem: 'unreadable'`). */
export async function readManual(bytes: Uint8Array): Promise<ParsedManual> {
  try {
    return parseManual(await extractPdfText(bytes));
  } catch {
    return { v: 1, pages: [], toc: [], sections: [], maintenance: [], parts: [], warranty: [], problem: 'unreadable' };
  }
}

async function saveParsed(name: string, parsed: ParsedManual): Promise<string | null> {
  try {
    const json = new TextEncoder().encode(JSON.stringify(parsed));
    const up = await sa.files.upload({ name: sanitizeText(`${name.replace(/\.pdf$/i, '')} (parsed).json`, { max: 120 }), mime: 'application/json', dataBase64: toBase64(json), tags: ['tasks-manual-parsed'] });
    cache.set(up.id, parsed);
    return up.id;
  } catch {
    return null;
  }
}

async function setManuals(assetId: string, edit: (list: ManualRef[]) => ManualRef[]): Promise<void> {
  const cur = assetById(assetId);
  if (!cur) return;
  await putAsset({ ...cur, manual_files: edit(cur.manual_files).slice(0, MAX_MANUALS) });
}

/** Pick → upload the original → (PDF) read it here → upload the parsed sections → remember both on the appliance. */
export async function addManual(assetId: string): Promise<void> {
  const bad = (): void => ui.toast("That file can't be added. It may be the wrong type or too large.");
  const a = assetById(assetId);
  if (!a) return;
  if (a.manual_files.length >= MAX_MANUALS) return ui.toast(`Up to ${MAX_MANUALS} manuals or photos per appliance. Remove one first.`);
  let ref: ManualRef;
  let bytes: Uint8Array | null = null;
  try {
    const picked = await sa.files.pick({ accept: MANUAL_TYPES, multiple: false });
    const f = picked.files[0];
    if (!f) return (picked.skipped ?? 0) > 0 ? bad() : undefined;
    if (!MANUAL_TYPES.includes(f.mime)) return bad();
    const name = sanitizeText(f.name, { max: 120 }) || 'File';
    const up = await sa.files.upload({ name, mime: f.mime, dataBase64: f.dataBase64, tags: ['tasks-manual'] });
    ref = { id: up.id, name: sanitizeText(up.name, { max: 120 }) || name, mime: f.mime };
    if (f.mime === 'application/pdf') bytes = fromBase64(f.dataBase64);
    await setManuals(assetId, (l) => [...l, ref]);
  } catch {
    return bad();
  }
  haptic();
  ui.render();
  if (!bytes) return ui.toast('Added.');
  ui.toast('Added. Reading the manual…', { ms: 20_000 });
  await nextFrame();
  await parseAndStore(assetId, ref, bytes);
}

async function parseAndStore(assetId: string, ref: ManualRef, bytes: Uint8Array): Promise<void> {
  const parsed = await readManual(bytes);
  const summary = summarize(parsed);
  const parsedId = parsed.problem ? null : await saveParsed(ref.name, parsed);
  try {
    await setManuals(assetId, (l) => l.map((m) => (m.id === ref.id ? { ...m, summary, ...(parsedId ? { parsed: parsedId } : {}) } : m)));
  } catch {
    ui.toast("The manual was read, but that couldn't be saved. Try Read again.");
    return void ui.render();
  }
  logCount('manual.parsed', { pages: summary.pages, maintenance: summary.maintenance, parts: summary.parts, problem: summary.problem ?? '' });
  ui.render();
  if (parsed.problem === 'scanned') ui.toast('Saved. This PDF is scanned pictures, so there is no text to read. Open it to view.');
  else if (parsed.problem === 'protected') ui.toast('Saved. This PDF is password-protected, so its text cannot be read here. Open it to view.');
  else if (parsed.problem) ui.toast("Saved. This PDF couldn't be read here. Open it to view.");
  else if (!parsedId) ui.toast('Read, but the summary could not be saved to your server. Try Read again when online.');
  else ui.toast(`Manual read: ${summary.maintenance} maintenance item${summary.maintenance === 1 ? '' : 's'}, ${summary.parts} part${summary.parts === 1 ? '' : 's'}.`, { actions: [{ label: 'Open', run: () => openManualPanel(assetId, ref.id) }] });
}

/** Re-reads a stored PDF (older uploads, or after a failed save). */
async function readAgain(assetId: string, ref: ManualRef): Promise<void> {
  ui.toast('Reading the manual…', { ms: 20_000 });
  try {
    const f = await sa.files.get(ref.id);
    await parseAndStore(assetId, ref, fromBase64(f.dataBase64));
  } catch {
    ui.toast("Couldn't fetch that file. Check the connection and try again.");
  }
}

async function loadParsed(ref: ManualRef): Promise<ParsedManual | null> {
  if (!ref.parsed) return null;
  const hit = cache.get(ref.parsed);
  if (hit) return hit;
  const f = await sa.files.get(ref.parsed);
  const parsed = readParsed(JSON.parse(new TextDecoder().decode(fromBase64(f.dataBase64))));
  if (parsed) cache.set(ref.parsed, parsed);
  return parsed;
}

async function openOriginal(ref: ManualRef): Promise<void> {
  try {
    const r = await sa.files.getUrl(ref.id);
    await launch(r.url);
  } catch {
    ui.toast("Couldn't open that file.");
  }
}

async function removeManual(assetId: string, fileId: string): Promise<void> {
  try {
    await setManuals(assetId, (l) => l.filter((m) => m.id !== fileId));
  } catch {
    ui.toast("That couldn't be saved. Try again.");
  }
  ui.render();
}

// ---------------------------------------------------------------- the appliance detail section

function summaryChips(s: NonNullable<ManualRef['summary']>): HTMLElement {
  if (s.problem) return h('p', { class: 'muted small' }, s.problem === 'scanned' ? 'Scanned pages: no text to read.' : s.problem === 'protected' ? 'Password-protected: text cannot be read.' : "Couldn't be read.");
  return h(
    'div',
    { class: 'row' },
    chip(`${s.pages} page${s.pages === 1 ? '' : 's'}`, '📄'),
    chip(`${s.maintenance} maintenance`, '🔧'),
    chip(`${s.parts} part${s.parts === 1 ? '' : 's'}`, '⚙'),
    s.warranty ? chip('Warranty info', '🛡') : null,
    s.troubleshooting ? chip('Troubleshooting', '?') : null,
  );
}

const section = (title: string, ...kids: Array<HTMLElement | null>): HTMLElement => h('section', { class: 'stack', 'aria-label': title }, h('h2', {}, title), ...kids);

export function manualsSection(a: HomeAsset & { manual_files?: ManualRef[] }): HTMLElement | null {
  const files = assetById(a.id)?.manual_files ?? [];
  const canUpload = hasMethod('files.upload') && hasMethod('files.pick');
  const canGet = hasMethod('files.get');
  const model = sanitizeText(a.model_number ?? '', { max: 80 });
  const find = model && hasMethod('launcher.open') ? `https://www.google.com/search?q=${encodeURIComponent(`${sanitizeText(a.make ?? '', { max: 80 })} ${model} manual pdf`.trim())}` : null;
  if (!canUpload && files.length === 0) return null;
  return section(
    'Manuals',
    files.length === 0 ? h('p', { class: 'muted' }, 'Add the PDF manual and Home Director reads it on this phone: maintenance, parts, warranty and troubleshooting.') : null,
    ...files.map((f) => {
      const pdf = f.mime === 'application/pdf' || /\.pdf$/i.test(f.name);
      return h(
        'div',
        { class: 'card inner', 'data-k': `manual:${f.id}` },
        h('p', {}, glyph(pdf ? '📘' : '🖼'), ' ', h('strong', {}, f.name)),
        f.summary ? summaryChips(f.summary) : pdf ? h('p', { class: 'muted small' }, 'Not read yet.') : null,
        h(
          'div',
          { class: 'row' },
          f.parsed && canGet ? button('Open manual panel', () => openManualPanel(a.id, f.id), { class: 'primary', 'aria-label': `Open manual panel: ${f.name}`, 'aria-haspopup': 'dialog' }) : null,
          hasMethod('files.getUrl') ? button('Open original', () => void openOriginal(f), { class: 'secondary', 'aria-label': `Open original: ${f.name}` }) : null,
          pdf && !f.parsed && canGet && f.summary?.problem !== 'scanned' && f.summary?.problem !== 'protected' ? button('Read again', () => void readAgain(a.id, f), { class: 'secondary', 'aria-label': `Read again: ${f.name}` }) : null,
          twoStep('Remove', 'Tap again to remove', () => void removeManual(a.id, f.id), (m) => ui.toast(m, { ms: 4000 })),
        ),
      );
    }),
    h(
      'div',
      { class: 'row' },
      canUpload ? button('Add manual (PDF) or photo', () => void addManual(a.id), { class: 'secondary', 'data-k': 'add-manual' }) : null,
      find ? button('Find it online', () => void launch(find), { class: 'link', 'aria-label': `Find it online: web search for the ${model} manual` }) : null,
    ),
  );
}

// ---------------------------------------------------------------- the side panel (deep dive)

type View = 'summary' | 'maintenance' | 'parts' | 'warranty' | 'troubleshooting' | 'contents' | 'text';
const VIEWS: readonly Opt<View>[] = [
  { value: 'summary', label: 'Summary' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'parts', label: 'Parts' },
  { value: 'warranty', label: 'Warranty & service' },
  { value: 'troubleshooting', label: 'Troubleshooting' },
  { value: 'contents', label: 'Contents' },
  { value: 'text', label: 'Full text' },
];
const PAGE_STEP = 15;
const keep = (xs: Array<HTMLElement | null>): HTMLElement[] => xs.filter((x): x is HTMLElement => x !== null);

function lines(list: readonly string[]): HTMLElement {
  return h('div', { class: 'manual-text' }, ...list.map((l) => h('p', {}, l)));
}

function sectionsOf(m: ParsedManual, kind: SectionKind): HTMLElement[] {
  return m.sections.filter((s) => s.kind === kind).map((s) => h('div', { class: 'card inner' }, h('h3', {}, s.title), h('p', { class: 'muted small' }, `Page ${s.page}`), lines(s.lines)));
}

const sameTask = (t: HomeTask, assetId: string, title: string): boolean => t.asset === assetId && t.title.toLowerCase() === title.toLowerCase() && t.status !== 'done' && t.status !== 'skipped';

async function addRoutines(assetId: string, list: ParsedManual['maintenance'], manualName: string): Promise<void> {
  const fresh = list.filter((r) => r.interval_days !== null && !tasks().some((t) => sameTask(t, assetId, r.title)));
  if (fresh.length === 0) return;
  const made: HomeTask[] = [];
  try {
    for (const r of fresh) {
      const t: HomeTask = { id: newId(), kind: 'pm', title: r.title, status: 'open', soft_window: 'this_week', asset: assetId, recurrence_mode: 'after_completion', interval_days: r.interval_days!, notes: sanitizeText(`From ${manualName}, page ${r.page}: ${r.text}`, { max: 1000 }) };
      await putTask(t);
      made.push(t);
    }
  } catch {
    ui.toast("Some items couldn't be saved. Try again.");
  }
  haptic();
  ui.render();
  if (made.length) ui.toast(made.length === 1 ? `Added to the checklist: repeats ${every(made[0]!.interval_days!)}.` : `Added ${made.length} repeating items to the checklist.`);
}

function body(m: ParsedManual, view: View, a: HomeAsset, ref: ManualRef, st: { shown: number; jump: number | null }, api: SheetApi): HTMLElement[] {
  const assetId = a.id;
  switch (view) {
    case 'maintenance': {
      const repeating = m.maintenance.filter((r) => r.interval_days !== null);
      const open = repeating.filter((r) => !tasks().some((t) => sameTask(t, assetId, r.title)));
      return keep([
        h('p', { class: 'muted' }, 'Routine care found in the manual. Items with a set interval can go on the checklist as repeating items.'),
        open.length > 1 ? button(`Add all ${open.length} with an interval`, () => void addRoutines(assetId, open, ref.name), { class: 'primary', 'data-k': 'add-all-routines' }) : null,
        m.maintenance.length === 0 ? h('p', { class: 'muted' }, 'No routine maintenance was found. Check Full text.') : null,
        h(
          'ul',
          {},
          ...m.maintenance.map((r) => {
            const added = tasks().some((t) => sameTask(t, assetId, r.title));
            return h(
              'li',
              { class: 'card inner' },
              h('p', {}, h('strong', {}, r.title)),
              h('p', { class: 'muted small' }, `${r.interval_days ? every(r.interval_days) : 'No set interval'} · page ${r.page}`),
              r.interval_days
                ? added
                  ? chip('On the checklist', '✓')
                  : button('Add to checklist', () => void addRoutines(assetId, [r], ref.name), { class: 'secondary', 'aria-label': `Add to checklist: ${r.title}` })
                : null,
            );
          }),
        ),
        ...sectionsOf(m, 'maintenance'),
      ]);
    }
    case 'parts':
      return keep([
        h('p', { class: 'muted' }, 'Spare parts with part numbers from the manual. Buy opens an Amazon search for the make and part number only.'),
        m.parts.length === 0 ? h('p', { class: 'muted' }, 'No part numbers were found. Check Full text.') : h(
          'ul',
          {},
          ...m.parts.map((p) => {
            const url = hasMethod('launcher.open') ? partBuyUrl(p, a) : null;
            return h('li', { class: 'card inner' }, h('p', {}, h('strong', {}, p.name || 'Part'), ' ', h('span', { class: 'mono' }, p.number)), h('p', { class: 'muted small' }, `Page ${p.page}`), url ? button('Buy on Amazon', () => void launch(url), { class: 'secondary', 'aria-label': `Buy on Amazon: ${p.name} ${p.number}` }) : null);
          }),
        ),
        ...sectionsOf(m, 'parts'),
      ]);
    case 'warranty':
      return keep([
        m.warranty.length ? h('div', { class: 'card inner' }, h('h3', {}, 'Highlights'), lines(m.warranty)) : h('p', { class: 'muted' }, 'No warranty or service details were found. Check Full text.'),
        ...sectionsOf(m, 'warranty'),
      ]);
    case 'troubleshooting': {
      const s = sectionsOf(m, 'troubleshooting');
      return s.length ? s : [h('p', { class: 'muted' }, 'No troubleshooting or FAQ section was found. Check Full text.')];
    }
    case 'contents':
      return m.toc.length
        ? [
            h(
              'ul',
              {},
              ...m.toc.map((t) =>
                h('li', {}, t.page
                  ? button(`${t.title} · page ${t.page}`, () => { st.jump = t.page; st.shown = Math.max(st.shown, t.page! + 1); setView('text'); }, { class: 'link' })
                  : h('p', {}, t.title)),
              ),
            ),
          ]
        : [h('p', { class: 'muted' }, 'No table of contents was found.')];
    case 'text': {
      const pages = m.pages.slice(0, st.shown);
      return keep([
        h('div', { class: 'manual-text' }, ...pages.map((p, i) => h('section', { 'aria-label': `Page ${i + 1}`, id: `pg-${i + 1}` }, h('h3', { tabindex: '-1' }, `Page ${i + 1}`), ...(p.length ? p.map((l) => h('p', {}, l)) : [h('p', { class: 'muted' }, 'No text on this page.')])))),
        st.shown < m.pages.length ? button(`Show more pages (${m.pages.length - st.shown} left)`, () => { st.shown += PAGE_STEP; api.redraw(); }, { class: 'secondary', 'data-k': 'more-pages' }) : null,
      ]);
    }
    default: {
      const s = summarize(m);
      const shop = hasMethod('launcher.open') && a.model_number ? amazonSearchUrl(a.make, a.model_number, 'replacement parts') : null;
      return keep([
        h('div', { class: 'card inner' }, summaryChips(s)),
        m.maintenance.length ? h('div', { class: 'stack' }, h('h3', {}, 'Routine maintenance'), h('ul', {}, ...m.maintenance.slice(0, 4).map((r) => h('li', {}, `${r.title}${r.interval_days ? ` (${every(r.interval_days)})` : ''}`)))) : null,
        m.warranty.length ? h('div', { class: 'stack' }, h('h3', {}, 'Warranty & service'), lines(m.warranty.slice(0, 3))) : null,
        m.parts.length ? h('p', {}, `${m.parts.length} spare part${m.parts.length === 1 ? '' : 's'} with part numbers. See Parts.`) : null,
        h(
          'div',
          { class: 'row' },
          hasMethod('files.getUrl') ? button('Open original PDF', () => void openOriginal(ref), { class: 'secondary' }) : null,
          shop ? button('Shop parts on Amazon', () => void launch(shop), { class: 'secondary' }) : null,
        ),
      ]);
    }
  }
  function setView(v: View): void {
    current.view = v;
    api.redraw();
  }
}

const current = { view: 'summary' as View };
let openPanel: SheetApi | null = null;

/** Redraws an open manual panel after a data change (a routine added to the checklist shows "On the checklist"). */
export function refreshManualPanel(): void {
  openPanel?.redraw();
}

export function openManualPanel(assetId: string, fileId: string): void {
  const a = assetById(assetId);
  const ref = a?.manual_files.find((m) => m.id === fileId);
  if (!a || !ref) return ui.toast("We couldn't find that manual.");
  current.view = 'summary';
  const st = { shown: PAGE_STEP, jump: null as number | null, state: 'loading' as 'loading' | 'ready' | 'error' };
  let parsed: ParsedManual | null = null;
  const api = openSheet(`Manual: ${ref.name}`, (sheet) => {
    const asset = assetById(assetId);
    if (!asset) return void sheet.close();
    if (st.state !== 'ready' || !parsed) {
      sheet.body.replaceChildren(
        st.state === 'loading'
          ? h('p', { role: 'status' }, 'Opening the manual…')
          : h('div', { class: 'stack' }, h('p', { role: 'alert' }, "Couldn't load this manual's summary. Check the connection."), button('Open original', () => void openOriginal(ref), { class: 'secondary' })),
      );
      sheet.footer.replaceChildren(button('Close', () => sheet.close(), { class: 'secondary' }));
      return;
    }
    sheet.body.replaceChildren(
      radios('Show', VIEWS, current.view, (v) => { current.view = v; sheet.redraw(); }, { key: 'mview' }),
      h('div', { class: 'stack', role: 'region', 'aria-label': VIEWS.find((v) => v.value === current.view)!.label }, ...body(parsed, current.view, asset, ref, st, sheet)),
    );
    sheet.footer.replaceChildren(button('Close', () => sheet.close(), { class: 'secondary' }));
    if (st.jump && current.view === 'text') {
      const target = document.getElementById(`pg-${st.jump}`)?.querySelector<HTMLElement>('h3');
      st.jump = null;
      target?.scrollIntoView({ block: 'start' });
      target?.focus({ preventScroll: true });
    }
  }, { side: true, onClose: () => { openPanel = null; } });
  openPanel = api;
  void loadParsed(ref).then(
    (p) => {
      parsed = p;
      st.state = p ? 'ready' : 'error';
      api.redraw();
    },
    () => {
      st.state = 'error';
      api.redraw();
    },
  );
}
