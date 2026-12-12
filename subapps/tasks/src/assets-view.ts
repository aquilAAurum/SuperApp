// Home Assets (/assets, HD-4): category filter, equipment cards with icon + word health badges, and the equipment
// detail sheet (identity, warranty, consumables, manual/photo, preferred contractor, issues, Service Log, PM).
// The Service Log is deliberately light: date, DIY/Contractor, short note. No cost, receipt or root-cause fields.
import { plainNotes } from './family.ts';
import { openPreUseWarnings, needsSafetyDisclaimer, priorIssueCount } from './engine.ts';
import { button, glyph, h } from './dom.ts';
import { fmtDay, fmtFullDay } from './fmt.ts';
import { openFlagIssue, openResolve, safetyPanel } from './flag.ts';
import { openStarterKit } from './kit.ts';
import { diffDays, parseYmd, sanitizeText, type AssetCategory, type AssetStatus, type HomeAsset, type HomeTask, type Impact } from './model.ts';
import { openOutsource } from './outsource.ts';
import { cadenceText } from './plan.ts';
import { openSheet, type SheetApi } from './sheet.ts';
import { consumableSearchUrl } from './starter-kit.ts';
import {
  S,
  addLog,
  arr,
  assetById,
  assets,
  deleteRec,
  hasMethod,
  haptic,
  healthOf,
  issuesFor,
  launch,
  logsFor,
  newId,
  people,
  personById,
  putAsset,
  sa,
  str,
  tasks,
  ui,
  type ManualRef,
} from './store.ts';
import { combobox, empty, errorLine, labelled, radios, selectOf, textArea, textInput, twoStep, type Opt } from './widgets.ts';

export const CAT_ORDER: readonly AssetCategory[] = ['hvac', 'plumbing', 'appliances', 'electrical', 'exterior', 'lawn', 'vehicles', 'safety'];
export const CAT_LABEL: Record<AssetCategory, string> = { hvac: 'HVAC', plumbing: 'Plumbing & Water', appliances: 'Appliances', electrical: 'Electrical & Power', exterior: 'Exterior & Roof', lawn: 'Lawn & Yard', vehicles: 'Vehicles', safety: 'Safety' };
const HEALTH: Record<AssetStatus, [string, string]> = { running: ['✔', 'Running'], issue_open: ['⚠', 'Issue open'], out_of_service: ['⛔', 'Out of service'] };
const IMPACT_WORD: Record<Impact, string> = { usable: 'Usable', check_before_next_use: 'Check before next use', out_of_service: 'Out of service' };
const MANUAL_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

const healthBadge = (s: AssetStatus | undefined): HTMLElement => {
  const k = s ?? 'running';
  return h('span', { class: `health ${k}` }, glyph(HEALTH[k][0]), HEALTH[k][1]);
};

// ---------------------------------------------------------------- health horizon

/** A compact, calm summary: plain counts and icon + word chips, no alarm colors. */
function healthHorizon(all: readonly HomeAsset[]): HTMLElement {
  const tk = tasks();
  let running = 0;
  let issue = 0;
  let oos = 0;
  const repeat: HomeAsset[] = [];
  const warranty: HomeAsset[] = [];
  const aging: HomeAsset[] = [];
  for (const a of all) {
    const s = healthOf(a.id);
    if (s === 'out_of_service') oos++;
    else if (s === 'issue_open') issue++;
    else running++;
    if (tk.some((t) => t.kind === 'issue' && t.asset === a.id && t.issue_pattern === 'repetitive' && (t.status === 'open' || t.status === 'scheduled'))) repeat.push(a);
    if (a.warranty_until && parseYmd(a.warranty_until) && a.warranty_until >= S.today && diffDays(S.today, a.warranty_until) <= 60) warranty.push(a);
    if (a.installed_on && parseYmd(a.installed_on) && a.expected_life_years && diffDays(a.installed_on, S.today) / 365.25 >= a.expected_life_years * 0.8) aging.push(a);
  }
  const quick = (list: readonly HomeAsset[]): HTMLElement =>
    h('div', { class: 'row' }, ...list.map((a) => h('button', { type: 'button', class: 'link', 'data-k': `hz:${a.id}`, 'aria-label': `Open ${a.name}`, onclick: () => openAssetDetail(a.id) }, a.name)));
  const group = (label: string, icon: string, list: readonly HomeAsset[]): HTMLElement | null =>
    list.length === 0 ? null : h('div', { class: 'stack' }, h('p', {}, glyph(icon), ` ${label}: ${list.length}`), quick(list));
  return h(
    'section',
    { class: 'card', 'aria-label': 'Health horizon' },
    h('h2', {}, 'Health horizon'),
    h(
      'div',
      { class: 'row' },
      h('span', { class: 'chip ok' }, glyph('✔'), `${running} running`),
      issue > 0 ? h('span', { class: 'chip' }, glyph('⚠'), `${issue} issue open`) : null,
      oos > 0 ? h('span', { class: 'chip' }, glyph('⛔'), `${oos} out of service`) : null,
    ),
    h('p', {}, glyph('↻'), ` Repetitive issues: ${repeat.length}`),
    repeat.length > 0 ? quick(repeat) : null,
    group('Warranty ending soon', '🛡', warranty),
    group('Nearing typical lifespan', '⏳', aging),
  );
}

// ---------------------------------------------------------------- list

export function assetsView(): HTMLElement[] {
  const all = assets();
  const out: HTMLElement[] = [
    h('h1', {}, 'Home Assets'),
    h('div', { class: 'row' }, button('Starter Kit', () => openStarterKit(), { class: 'secondary', 'data-k': 'kit' }), button('+ Add equipment', () => openEquipmentForm(), { class: 'primary', 'data-k': 'add-equip' })),
  ];
  if (all.length === 0) {
    out.push(empty('No equipment yet. Add your furnace, water heater or any appliance.', button('Add equipment', () => openEquipmentForm(), { class: 'primary' }), button('Browse Starter Kit', () => openStarterKit(), { class: 'secondary' })));
    return out;
  }
  out.push(healthHorizon(all));
  const opts: Opt<'all' | AssetCategory>[] = [{ value: 'all', label: 'All' }, ...CAT_ORDER.map((c) => ({ value: c, label: CAT_LABEL[c] }))];
  out.push(radios('Category', opts, S.catFilter, (v) => { S.catFilter = v; ui.render(`cat:${v}`); }, { key: 'cat' }));
  const tk = tasks();
  let shown = 0;
  for (const cat of CAT_ORDER) {
    if (S.catFilter !== 'all' && S.catFilter !== cat) continue;
    const list = all.filter((a) => a.category === cat).sort((a, b) => a.name.localeCompare(b.name));
    if (list.length === 0) continue;
    shown += list.length;
    out.push(
      h(
        'section',
        { class: 'stack', 'aria-label': CAT_LABEL[cat] },
        h('h2', {}, CAT_LABEL[cat]),
        h(
          'ul',
          {},
          ...list.map((a) => {
            const status = healthOf(a.id);
            const issues = tk.filter((t) => t.kind === 'issue' && t.asset === a.id && (t.status === 'open' || t.status === 'scheduled'));
            const repeats = issues.some((t) => t.issue_pattern === 'repetitive') ? priorIssueCount(a.id, tk.filter((t) => t.kind === 'issue'), S.today) : 0;
            const warn = openPreUseWarnings(a.id, tk)[0];
            const warranty = a.warranty_until && parseYmd(a.warranty_until) && a.warranty_until >= S.today && diffDays(S.today, a.warranty_until) <= 60 ? `Warranty ends ${fmtDay(a.warranty_until)}` : '';
            return h(
              'li',
              {},
              h(
                'button',
                { type: 'button', class: `asset-card${status === 'out_of_service' ? ' oos' : status === 'issue_open' ? ' issue' : ''}`, 'data-k': `asset:${a.id}`, onclick: () => openAssetDetail(a.id) },
                h('strong', {}, a.name),
                a.location ? h('span', { class: 'muted' }, a.location) : null,
                healthBadge(status),
                repeats > 0 ? h('span', { class: 'chip warn' }, glyph('↻'), `Repetitive · ${repeats} in 12 months`) : null,
                warn ? h('span', {}, glyph('⚠'), ` ${warn.text.replace('⚠ ', '')}`) : null,
                warranty ? h('span', { class: 'chip' }, glyph('🛡'), warranty) : null,
              ),
            );
          }),
        ),
      ),
    );
  }
  if (shown === 0) out.push(empty('No equipment in this category yet.', button('+ Add equipment', () => openEquipmentForm(), { class: 'secondary' })));
  return out;
}

// ---------------------------------------------------------------- detail

let current: SheetApi | null = null;

/** Re-draws the open equipment detail (called after any data change). */
export function refreshDetail(): void {
  current?.redraw();
}

const kv = (label: string, value: string | HTMLElement | null, mono = false): HTMLElement[] => [h('dt', {}, label), value ? h('dd', mono ? { class: 'mono' } : {}, value) : h('dd', { class: 'muted' }, 'Not recorded')];

export function openAssetDetail(assetId: string): void {
  if (!assetById(assetId)) return ui.toast("We couldn't find that item.");
  const api = openSheet(assetById(assetId)!.name, (sheet) => {
    const a = assetById(assetId);
    if (!a) return void sheet.close();
    const issues = issuesFor(a.id).filter((t) => t.status === 'open' || t.status === 'scheduled');
    const status = healthOf(a.id);
    const safety = issues.length > 0 && needsSafetyDisclaimer({ category: a.category, status, title: a.name });
    const body: Array<HTMLElement | null> = [
      h('div', { class: 'between' }, healthBadge(status), button('Edit', () => openEquipmentForm(a), { class: 'secondary', 'data-k': 'edit' })),
      h('p', { class: 'muted' }, `${CAT_LABEL[a.category] ?? ''}${a.location ? ` · ${a.location}` : ''}`),
      identity(a),
      lifespan(a),
      consumables(a),
      manuals(a),
      contractor(a),
      safety ? safetyPanel() : null,
      openIssues(a, issues),
      serviceLog(a),
      pmSchedule(a),
      notes(a, sheet),
    ];
    sheet.body.replaceChildren(...body.filter((x): x is HTMLElement => x !== null));
    sheet.footer.replaceChildren();
  }, { onClose: () => { current = null; } });
  current = api;
}

const section = (title: string, ...kids: Array<HTMLElement | null>): HTMLElement => h('section', { class: 'stack', 'aria-label': title }, h('h2', {}, title), ...kids);

function identity(a: HomeAsset): HTMLElement {
  const serial = a.serial_number ?? '';
  return section(
    'Identity',
    h(
      'dl',
      { class: 'brief' },
      ...kv('Make', a.make ?? ''),
      ...kv('Model #', a.model_number ?? ''),
      ...kv('Serial #', serial, true),
      ...kv('Installed', a.installed_on && parseYmd(a.installed_on) ? fmtFullDay(a.installed_on) : ''),
    ),
    serial && navigator.clipboard
      ? button('Copy serial', () => {
          navigator.clipboard.writeText(serial).then(() => ui.toast('Serial copied.'), () => ui.toast("Couldn't copy. Select the text instead."));
        }, { class: 'secondary' })
      : null,
  );
}

function lifespan(a: HomeAsset): HTMLElement {
  const lines: HTMLElement[] = [];
  if (a.warranty_until && parseYmd(a.warranty_until)) lines.push(h('p', {}, `Warranty until ${fmtFullDay(a.warranty_until)}`));
  else lines.push(h('p', { class: 'muted' }, 'Warranty: not recorded'));
  if (a.expected_life_years) lines.push(h('p', {}, `Expected life ${a.expected_life_years} years`));
  if (a.installed_on && parseYmd(a.installed_on)) {
    const age = Math.max(0, Math.floor(diffDays(a.installed_on, S.today) / 365.25));
    lines.push(h('p', {}, `Age: ${age} year${age === 1 ? '' : 's'}`));
    if (a.expected_life_years && age >= a.expected_life_years * 0.8) lines.push(h('p', {}, glyph('⚠'), ' Getting toward typical lifespan.'));
  }
  return section('Warranty and lifespan', ...lines);
}

function consumables(a: HomeAsset): HTMLElement {
  const parts = a.consumables ?? [];
  const canSearch = hasMethod('launcher.open');
  return section(
    'Consumables',
    ...(parts.length === 0 ? [h('p', { class: 'muted' }, 'No parts recorded.')] : []),
    ...parts.map((p, i) => {
      const url = consumableSearchUrl(p);
      const hintId = `part-hint-${a.id}-${i}`;
      return h(
        'div',
        { class: 'card inner' },
        h('p', {}, sanitizeText(p, { max: 80 })),
        h('div', { class: 'row' },
          canSearch && url
            ? h('span', {}, button('Search part', () => void launch(url), { class: 'link', 'aria-describedby': hintId, 'aria-label': `Search part: ${sanitizeText(p, { max: 80 })}` }), h('span', { id: hintId, class: 'sr' }, 'Opens a web search for this part name only.'))
            : null,
          twoStep('Remove', 'Tap again to remove', () => void savePart(a, parts.filter((_, j) => j !== i)), (m) => ui.toast(m, { ms: 4000 })),
        ),
      );
    }),
    button('+ Add part', () => openAddPart(a), { class: 'secondary', 'data-k': 'add-part' }),
  );
}

async function savePart(a: HomeAsset, list: string[]): Promise<void> {
  try {
    const cur = assetById(a.id);
    if (!cur) return;
    await putAsset({ ...cur, consumables: list });
  } catch {
    ui.toast("That couldn't be saved. Try again.");
  }
  ui.render();
}

function openAddPart(a: HomeAsset): void {
  let part = '';
  const err = h('div', {});
  openSheet('Add part', (api) => {
    api.body.replaceChildren(labelled('Part name', textInput(part, (v) => (part = v), { maxlength: '80', autocomplete: 'off', placeholder: '20x25x1 MERV-11 filter', 'data-k': 'part' }), 'A generic name. Searches use only this text.'), err);
    api.footer.replaceChildren(
      button('Save', () => {
        const name = sanitizeText(part, { max: 80 });
        if (!name) return void err.replaceChildren(errorLine('Add the part name.'));
        const cur = assetById(a.id);
        if (!cur) return;
        if ((cur.consumables ?? []).length >= 20) return void err.replaceChildren(errorLine('That is plenty of parts for one item. Remove one first.'));
        void savePart(cur, [...(cur.consumables ?? []), name]).then(() => api.close());
      }, { class: 'primary' }),
    );
  });
}

function manuals(a: HomeAsset & { manual_files?: ManualRef[] }): HTMLElement | null {
  const files = assetById(a.id)?.manual_files ?? [];
  const canUpload = hasMethod('files.upload') && hasMethod('files.pick');
  if (!canUpload && files.length === 0) return null;
  return section(
    'Manual or nameplate photo',
    ...files.map((f) =>
      h(
        'div',
        { class: 'card inner' },
        h('p', {}, f.name),
        h('div', { class: 'row' },
          hasMethod('files.getUrl') ? button('Open', () => void openManual(f), { class: 'secondary', 'aria-label': `Open ${f.name}` }) : null,
          twoStep('Remove', 'Tap again to remove', () => void removeManual(a.id, f.id), (m) => ui.toast(m, { ms: 4000 })),
        ),
      ),
    ),
    canUpload ? button('Add manual or photo', () => void addManual(a.id), { class: 'secondary', 'data-k': 'add-manual' }) : null,
  );
}

async function openManual(f: ManualRef): Promise<void> {
  try {
    const r = await sa.files.getUrl(f.id);
    await launch(r.url);
  } catch {
    ui.toast("Couldn't open that file.");
  }
}

async function removeManual(assetId: string, fileId: string): Promise<void> {
  const cur = assetById(assetId);
  if (!cur) return;
  try {
    await putAsset({ ...cur, manual_files: cur.manual_files.filter((m) => m.id !== fileId) });
  } catch {
    ui.toast("That couldn't be saved. Try again.");
  }
  ui.render();
}

async function addManual(assetId: string): Promise<void> {
  const bad = (): void => ui.toast("That file can't be added. It may be the wrong type or too large.");
  try {
    const picked = await sa.files.pick({ accept: MANUAL_TYPES, multiple: false });
    const f = picked.files[0];
    if (!f) return (picked.skipped ?? 0) > 0 ? bad() : undefined;
    if (!MANUAL_TYPES.includes(f.mime)) return bad();
    const up = await sa.files.upload({ name: sanitizeText(f.name, { max: 120 }) || 'File', mime: f.mime, dataBase64: f.dataBase64, tags: ['tasks-manual'] });
    const cur = assetById(assetId);
    if (!cur) return;
    await putAsset({ ...cur, manual_files: [...cur.manual_files, { id: up.id, name: sanitizeText(up.name, { max: 120 }) || 'File' }] });
    haptic();
    ui.render();
    ui.toast('Added.');
  } catch {
    bad();
  }
}

function contractor(a: HomeAsset): HTMLElement {
  const p = personById(a.preferred_contractor_id);
  const name = p?.name ?? a.preferred_contractor_name ?? '';
  const canLaunch = hasMethod('launcher.open');
  const reach = [p?.call ? ['Call', p.call] : null, p?.text ? ['Text', p.text] : null, p?.email ? ['Email', p.email] : null].filter((x): x is string[] => x !== null);
  return section(
    'Preferred contractor',
    name ? h('p', {}, name) : h('p', { class: 'muted' }, 'None chosen yet.'),
    ...(name && canLaunch && reach.length > 0 ? [h('div', { class: 'row' }, ...reach.map(([l, u]) => button(l!, () => void launch(u!), { class: 'secondary', 'aria-label': `${l} ${name}` })))] : []),
    button(S.peopleOk ? 'Choose from Contacts' : 'Enter contractor name', () => openContractorPicker(a), { class: 'secondary', 'data-k': 'pick-contractor' }),
  );
}

/** The picker shared by the equipment form and the detail: combobox over core_people, typed name as the fallback. */
function contractorCombo(a: Pick<HomeAsset, 'preferred_contractor_id' | 'preferred_contractor_name'>): { el: HTMLElement; read: () => { id: string; name: string } } {
  const combo = combobox(S.peopleOk ? 'Contractor (from Contacts, or type a name)' : 'Contractor name', () => people().map((p) => ({ id: p.id, label: p.name })), { id: a.preferred_contractor_id ?? null, text: personById(a.preferred_contractor_id)?.name ?? a.preferred_contractor_name ?? '' }, () => undefined, { key: 'contractor' });
  return {
    el: combo.el,
    read: () => {
      const id = combo.picked();
      const typed = sanitizeText(combo.text(), { max: 120 });
      return { id: id ?? '', name: (id ? personById(id)?.name : undefined) ?? typed };
    },
  };
}

function openContractorPicker(a: HomeAsset): void {
  openSheet('Preferred contractor', (api) => {
    const c = contractorCombo(a);
    api.body.replaceChildren(c.el);
    api.footer.replaceChildren(
      button('Save', () => {
        const cur = assetById(a.id);
        if (!cur) return;
        const r = c.read();
        const next: HomeAsset = { ...cur };
        delete next.preferred_contractor_id;
        delete next.preferred_contractor_name;
        if (r.name) next.preferred_contractor_name = r.name;
        if (r.name && r.id) next.preferred_contractor_id = r.id;
        void putAsset(next).then(
          () => { api.close(); ui.render(); },
          () => ui.toast("That couldn't be saved. Try again."),
        );
      }, { class: 'primary' }),
    );
  });
}

function openIssues(a: HomeAsset, issues: HomeTask[]): HTMLElement {
  return section(
    'Open issues',
    button('+ Flag issue', () => openFlagIssue({ assetId: a.id }), { class: 'secondary', 'data-k': 'flag-here' }),
    ...(issues.length === 0 ? [h('p', { class: 'muted' }, 'No open issues.')] : []),
    ...issues.map((i) =>
      h(
        'div',
        { class: `card inner${i.impact === 'out_of_service' ? ' oos' : ' attn'}` },
        h('p', {}, sanitizeText(plainNotes(i.notes) || i.title, { max: 200 })),
        h('div', { class: 'row' },
          h('span', { class: 'chip' }, glyph(i.issue_pattern === 'repetitive' ? '↻' : '•'), i.issue_pattern === 'repetitive' ? 'Repetitive' : 'Specific'),
          i.impact ? h('span', { class: `chip${i.impact === 'out_of_service' ? ' danger' : i.impact === 'check_before_next_use' ? ' warn' : ''}` }, glyph(i.impact === 'out_of_service' ? '⛔' : i.impact === 'check_before_next_use' ? '⚠' : '✓'), IMPACT_WORD[i.impact]) : null,
          i.created ? h('span', { class: 'muted small' }, fmtDay(i.created.slice(0, 10))) : null,
        ),
        h('div', { class: 'row' }, button('Resolve', () => openResolve(i), { class: 'secondary' }), button('Outsource', () => openOutsource(i), { class: 'secondary' })),
      ),
    ),
  );
}

function serviceLog(a: HomeAsset): HTMLElement {
  const logs = logsFor(a.id);
  return section(
    'Service Log',
    button('+ Log service', () => openLogService(a), { class: 'secondary', 'data-k': 'log-service' }),
    ...(logs.length === 0 ? [h('p', { class: 'muted' }, 'No service logged yet.')] : []),
    ...logs.map((l) =>
      h(
        'div',
        { class: 'card inner' },
        h('p', {}, `${parseYmd(l.occurred_on) ? fmtFullDay(l.occurred_on) : ''} · ${l.actor === 'contractor' ? 'Contractor' : 'DIY'} · ${sanitizeText(l.summary, { max: 200 })}`, l.issue_pattern ? ` · ${l.issue_pattern === 'repetitive' ? 'Repetitive' : 'Specific'}` : ''),
        twoStep('Remove', 'Tap again to remove', () => void deleteRec('tasks_service_logs', l.id).catch(() => ui.toast("That couldn't be removed. Try again.")).finally(() => ui.render()), (m) => ui.toast(m, { ms: 4000 })),
      ),
    ),
  );
}

function openLogService(a: HomeAsset): void {
  const f = { day: S.today as string, who: 'diy' as 'diy' | 'contractor', note: '' };
  const err = h('div', {});
  openSheet('Log service', (api) => {
    api.body.replaceChildren(
      labelled('Date', textInput(f.day, (v) => (f.day = v), { inputmode: 'numeric', placeholder: 'YYYY-MM-DD', maxlength: '10', 'data-k': 'day' })),
      radios('Who', [{ value: 'diy', label: 'DIY' }, { value: 'contractor', label: 'Contractor' }] as const, f.who, (v) => (f.who = v)),
      labelled('Short note', textArea(f.note, (v) => (f.note = v), { maxlength: '200', rows: '2' }), 'Up to 200 characters.'),
      err,
    );
    api.footer.replaceChildren(
      button('Save', () => {
        const day = f.day.trim();
        const note = sanitizeText(f.note, { max: 200 });
        if (!parseYmd(day)) return void err.replaceChildren(errorLine('Use the date format YYYY-MM-DD.'));
        if (!note) return void err.replaceChildren(errorLine('Add a short note.'));
        const cur = assetById(a.id);
        void addLog({ asset: a.id, task: '', occurred_on: day, summary: note, actor: f.who, ...(f.who === 'contractor' && cur?.preferred_contractor_name ? { contractor_name: cur.preferred_contractor_name } : {}) }).then(
          () => { haptic(); api.close(); ui.render(); ui.toast('Added to the Service Log.'); },
          () => ui.toast("That couldn't be saved. Try again."),
        );
      }, { class: 'primary' }),
    );
  });
}

function pmSchedule(a: HomeAsset): HTMLElement | null {
  const rules = S.rules.filter((r) => r.deleted !== true && r.asset === a.id);
  if (rules.length === 0) return null;
  return section(
    'PM schedule',
    h('ul', {}, ...rules.map((r) => h('li', { class: 'card inner' }, h('p', {}, sanitizeText(str(r.title), { max: 120 })), h('p', { class: 'muted small' }, cadenceText({ recurrence_mode: r.recurrence_mode === 'fixed' ? 'fixed' : 'after_completion', season_months: arr(r.season_months).filter((m): m is number => typeof m === 'number'), interval_days: typeof r.interval_days === 'number' ? r.interval_days : 90 }))))),
  );
}

function notes(a: HomeAsset, sheet: SheetApi): HTMLElement {
  return section(
    'Notes',
    a.notes ? h('p', {}, sanitizeText(a.notes, { max: 500, multiline: true })) : h('p', { class: 'muted' }, 'No notes.'),
    twoStep('Remove equipment', 'Tap again to remove equipment', () => {
      void deleteRec('tasks_assets', a.id).then(
        () => { sheet.close(); ui.render(); ui.toast('Equipment removed.'); },
        () => ui.toast("That couldn't be removed. Try again."),
      );
    }, (m) => ui.toast(m, { ms: 4000 })),
  );
}

// ---------------------------------------------------------------- add / edit equipment

export function openEquipmentForm(existing?: HomeAsset): void {
  const a = existing;
  const f = {
    name: a?.name ?? '',
    category: (a?.category ?? 'appliances') as AssetCategory,
    location: a?.location ?? '',
    make: a?.make ?? '',
    model: a?.model_number ?? '',
    serial: a?.serial_number ?? '',
    installed: a?.installed_on ?? '',
    warranty: a?.warranty_until ?? '',
    life: a?.expected_life_years ? String(a.expected_life_years) : '',
    notes: a?.notes ?? '',
  };
  const err = h('div', {});
  openSheet(a ? 'Edit equipment' : 'Add equipment', (api) => {
    const cats: Opt<AssetCategory>[] = CAT_ORDER.map((c) => ({ value: c, label: CAT_LABEL[c] }));
    const cc = contractorCombo(a ?? {});
    api.body.replaceChildren(
      labelled('Name (required)', textInput(f.name, (v) => (f.name = v), { maxlength: '120', autocomplete: 'off', 'data-k': 'name' })),
      labelled('Category', selectOf(cats, f.category, (v) => (f.category = v))),
      labelled('Location', textInput(f.location, (v) => (f.location = v), { maxlength: '80', autocomplete: 'off' })),
      labelled('Make', textInput(f.make, (v) => (f.make = v), { maxlength: '80', autocomplete: 'off' })),
      labelled('Model #', textInput(f.model, (v) => (f.model = v), { maxlength: '80', autocomplete: 'off' })),
      labelled('Serial #', textInput(f.serial, (v) => (f.serial = v), { maxlength: '80', autocomplete: 'off' })),
      labelled('Installed', textInput(f.installed, (v) => (f.installed = v), { inputmode: 'numeric', placeholder: 'YYYY-MM-DD', maxlength: '10' })),
      labelled('Warranty until', textInput(f.warranty, (v) => (f.warranty = v), { inputmode: 'numeric', placeholder: 'YYYY-MM-DD', maxlength: '10' })),
      labelled('Expected life (years)', textInput(f.life, (v) => (f.life = v), { inputmode: 'numeric', maxlength: '3' })),
      cc.el,
      labelled('Notes', textArea(f.notes, (v) => (f.notes = v), { maxlength: '500', rows: '3' })),
      err,
    );
    api.footer.replaceChildren(
      button('Save', () => {
        const name = sanitizeText(f.name, { max: 120 });
        const life = f.life.trim() === '' ? null : Number(f.life);
        let msg = '';
        if (!name) msg = 'Add a name for this equipment.';
        else if (f.installed.trim() !== '' && !parseYmd(f.installed.trim())) msg = 'Use the date format YYYY-MM-DD for Installed, or leave it empty.';
        else if (f.warranty.trim() !== '' && !parseYmd(f.warranty.trim())) msg = 'Use the date format YYYY-MM-DD for Warranty until, or leave it empty.';
        else if (life !== null && (!Number.isInteger(life) || life < 1 || life > 100)) msg = 'Expected life should be whole years, 1 to 100.';
        if (msg) return void err.replaceChildren(errorLine(msg));
        const next: HomeAsset = { ...(a ?? { id: newId() }), id: a?.id ?? newId(), name, category: f.category };
        const set = (k: 'location' | 'make' | 'model_number' | 'serial_number' | 'notes', v: string, max: number, multiline = false): void => {
          const s = sanitizeText(v, { max, multiline });
          if (s) next[k] = s;
          else delete next[k];
        };
        set('location', f.location, 80);
        set('make', f.make, 80);
        set('model_number', f.model, 80);
        set('serial_number', f.serial, 80);
        set('notes', f.notes, 500, true);
        if (f.installed.trim()) next.installed_on = f.installed.trim();
        else delete next.installed_on;
        if (f.warranty.trim()) next.warranty_until = f.warranty.trim();
        else delete next.warranty_until;
        if (life !== null) next.expected_life_years = life;
        else delete next.expected_life_years;
        const r = cc.read();
        delete next.preferred_contractor_id;
        delete next.preferred_contractor_name;
        if (r.name) next.preferred_contractor_name = r.name;
        if (r.name && r.id) next.preferred_contractor_id = r.id;
        const manual = a ? (assetById(a.id)?.manual_files ?? []) : [];
        void putAsset({ ...next, manual_files: manual }).then(
          () => {
            haptic();
            api.close();
            ui.render();
            ui.toast(a ? 'Saved.' : 'Added.', a ? {} : { ms: 10_000, undo: async () => { await deleteRec('tasks_assets', next.id).catch(() => undefined); ui.render(); } });
          },
          () => ui.toast("That couldn't be saved. Nothing was lost; try again."),
        );
      }, { class: 'primary' }),
    );
  });
}
