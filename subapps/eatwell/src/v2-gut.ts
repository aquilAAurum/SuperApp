// EatWell v2 gut surfaces (SA-2026-019 EW-1, EW-2, EW-3, EW-9): the timestamped Gut timeline, the Quick-Log sheet,
// 3-window correlation insights, the Caffeine & Sleep card and the GI clinician export preview. DOM via
// createElement/textContent only. Nothing here logs symptom details to sys.log; exports only happen on Copy / Download.
import { btn, fmt12, fmtHHMM, h } from './dom.ts';
import type { Ecosystem } from './eco.ts';
import {
  BRISTOL,
  buildClinicianExport,
  findWindowedSuspects,
  GI_DISCLAIMER,
  GUT_CONTEXT_LABEL,
  GUT_CONTEXT_TAGS,
  GUT_MED_LABEL,
  GUT_MED_TAGS,
  LAG_WINDOWS,
  OPEN_METEO_ATTRIBUTION,
  SYMPTOM_KINDS,
  SYMPTOM_LABEL,
  type EnvSnapshot,
  type Symptom,
  type SymptomKind,
  type WindowResult,
  type WindowSuspect,
} from './gut.ts';
import { caffeineSleepInsight, parseYmd, type Raw, type TrainingDay } from './model.ts';

// ------------------------------------------------------------------ state + pure helpers

export interface GutSheetState {
  kind: 'symptom';
  entry?: Symptom;
  overall?: number;
  scores: Partial<Record<SymptomKind, number>>;
  bristol?: number;
  notes: string;
  more: boolean;
  /** Local HH:MM. */
  time: string;
  tags: string[];
  meds: string[];
}
export interface ExportSheetState {
  kind: 'export';
  days: 14 | 30;
  format: 'markdown' | 'csv';
}

const p2 = (n: number) => String(n).padStart(2, '0');
export const hhmmOf = (iso: string | Date): string => {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return Number.isNaN(d.getTime()) ? '' : `${p2(d.getHours())}:${p2(d.getMinutes())}`;
};

/** ISO instant for a local `date` + `HH:MM`. */
export function atFromTime(date: string, hhmm: string): string {
  const d = parseYmd(date);
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), m ? Number(m[1]) : 12, m ? Number(m[2]) : 0).toISOString();
}

export function newGutState(entry?: Symptom, now = new Date()): GutSheetState {
  return {
    kind: 'symptom',
    entry,
    overall: entry?.overall,
    scores: { ...(entry?.scores ?? {}) },
    bristol: entry?.bristol,
    notes: entry?.notes ?? '',
    more: Boolean(entry && Object.keys(entry.scores ?? {}).length),
    time: entry ? hhmmOf(entry.at) : hhmmOf(now),
    tags: [...(entry?.context?.tags ?? [])],
    meds: [...(entry?.context?.meds ?? [])],
  };
}

/** The eatwell_symptoms payload for a sheet: time alone is a valid event (overall defaults to 0). */
export function buildGutRecord(s: GutSheetState, viewedDate: string, env: EnvSnapshot): Record<string, unknown> {
  const date = s.entry?.date ?? viewedDate;
  const scores = Object.fromEntries(Object.entries(s.scores).filter(([, v]) => typeof v === 'number' && v > 0));
  const stamped = s.entry?.env && Object.keys(s.entry.env).length ? s.entry.env : env;
  return {
    date,
    at: atFromTime(date, s.time),
    overall: s.overall ?? 0,
    scores,
    bristol: s.bristol ? s.bristol : null,
    notes: s.notes.trim().slice(0, 500),
    context: { tags: s.tags, meds: s.meds },
    ...(Object.keys(stamped).length ? { env: stamped } : {}),
  };
}

const shortLabel = (k: SymptomKind) => SYMPTOM_LABEL[k].split(' / ')[0]!;

/** "3/10 · Bristol 4 · Bloating 3 · Gas 2": time is rendered separately. */
export function gutSummary(s: Symptom): string {
  const top = SYMPTOM_KINDS.filter((k) => (s.scores?.[k] ?? 0) > 0)
    .sort((a, b) => (s.scores![b] ?? 0) - (s.scores![a] ?? 0))
    .slice(0, 3)
    .map((k) => `${shortLabel(k)} ${s.scores![k]}`);
  return [`${s.overall}/10`, typeof s.bristol === 'number' ? `Bristol ${s.bristol}` : '', ...top].filter(Boolean).join(' · ');
}

const pollenLevel = (v: number) => (v >= 30 ? 'High' : v >= 10 ? 'Moderate' : 'Low');

/** The read-only "Auto-added" line; missing sources are omitted. Null when nothing is available. */
export function envPillText(env: EnvSnapshot, td?: Pick<TrainingDay, 'sleep_min'> | null): string | null {
  const parts: string[] = [];
  const pollen = [env.pollen_tree, env.pollen_grass, env.pollen_weed].filter((v): v is number => typeof v === 'number');
  if (pollen.length) parts.push(`Pollen ${pollenLevel(Math.max(...pollen))}`);
  if (typeof env.aqi === 'number') parts.push(`AQI ${env.aqi}`);
  if (typeof env.pressure_delta_24h === 'number') parts.push(`Pressure ${env.pressure_delta_24h < 0 ? '−' : '+'}${Math.abs(env.pressure_delta_24h)} hPa/24h`);
  if (typeof td?.sleep_min === 'number' && td.sleep_min > 0) parts.push(`Sleep ${Math.floor(td.sleep_min / 60)}h ${Math.round(td.sleep_min % 60)}m`);
  else if (typeof env.sleep_q === 'number') parts.push(`Sleep quality ${env.sleep_q}/5`);
  if (typeof env.after_run_min === 'number') parts.push(env.after_run_min < 60 ? `Run ${Math.round(env.after_run_min)} min ago` : `Run ${Math.round(env.after_run_min / 60)}h ago`);
  if (typeof env.meeting_hours === 'number') parts.push(`Meetings ${env.meeting_hours} h`);
  return parts.length ? `Auto-added: ${parts.join(' · ')}` : null;
}

// ------------------------------------------------------------------ Gut timeline (EW-1)

let confirmId = '';

export function gutTimelineCard(ctx: { date: string; raw: Raw; rerender: () => void }, a: { onNew: () => void; onEdit: (s: Symptom) => void; onDelete: (s: Symptom) => void }): HTMLElement {
  const today = ctx.raw.symptoms.filter((x) => !x.deleted && x.date === ctx.date).sort((x, y) => x.at.localeCompare(y.at));
  const row = (s: Symptom) => {
    const time = fmt12(s.at);
    if (confirmId === s.id) {
      return h(
        'li',
        { class: 'gut-row confirm' },
        h('p', { role: 'alert' }, `Delete ${time} entry?`),
        h('div', { class: 'row gap' }, btn('Delete', () => ((confirmId = ''), a.onDelete(s)), 'danger', { 'aria-label': `Delete ${time} entry` }), btn('Keep', () => ((confirmId = ''), ctx.rerender()), 'ghost')),
      );
    }
    return h(
      'li',
      { class: 'gut-row' },
      h('button', { type: 'button', class: 'entry gut-open', 'data-testid': 'gut-event', onclick: () => a.onEdit(s) }, h('span', { class: 'gut-time' }, time), h('span', { class: 'muted' }, gutSummary(s))),
      btn('Delete', () => ((confirmId = s.id), ctx.rerender()), 'ghost', { 'aria-label': `Delete ${time} entry`, 'data-testid': 'gut-delete' }),
    );
  };
  return h(
    'section',
    { class: 'card', 'aria-labelledby': 'gut-h', 'data-testid': 'tile-gut' },
    h('div', { class: 'card-head' }, h('h2', { id: 'gut-h' }, 'Gut timeline'), btn('+ Log gut event', a.onNew, 'primary', { 'aria-label': '+ Log gut event, new gut check-in', id: 'gut-new' })),
    today.length ? h('ul', { class: 'plain gut-list' }, ...today.map(row)) : h('p', { class: 'muted small' }, 'No gut events yet today. Log one any time.'),
  );
}

// ------------------------------------------------------------------ Quick-Log sheet (EW-1)

const MILD = (v: number) => (v === 0 ? 'none' : v <= 3 ? 'mild' : v <= 6 ? 'moderate' : 'strong');

function overallScale(value: number | undefined, onPick: (v: number) => void): HTMLElement {
  const label = 'Overall right now (0 = great, 10 = worst)';
  return h(
    'div',
    { class: 'field' },
    h('span', { class: 'scale-label', id: 'sym-overall-l' }, label),
    h('div', { class: 'scale', role: 'group', 'aria-labelledby': 'sym-overall-l' }, ...Array.from({ length: 11 }, (_, i) => h('button', { type: 'button', id: `sym-overall-${i}`, class: `scale-btn${value === i ? ' on' : ''}`, 'aria-pressed': String(value === i), 'aria-label': `${label} ${i}`, onclick: () => onPick(i) }, String(i)))),
  );
}

function symptomSlider(k: SymptomKind, value: number, onChange: (v: number) => void, rerender: () => void): HTMLElement {
  const label = SYMPTOM_LABEL[k];
  const set = (v: number) => {
    onChange(Math.max(0, Math.min(10, v)));
    rerender();
  };
  return h(
    'div',
    { class: 'field slider-row' },
    h('label', { for: `sym-${k}` }, label, h('span', { class: 'muted' }, ` ${value}`)),
    h(
      'div',
      { class: 'stepper' },
      btn('−', () => set(value - 1), 'icon', { 'aria-label': `Less ${label}`, id: `sym-${k}-minus` }),
      h('input', { id: `sym-${k}`, type: 'range', min: '0', max: '10', step: '1', value: String(value), 'aria-valuetext': `${value} of 10, ${MILD(value)}`, oninput: (ev: Event) => onChange(Number((ev.currentTarget as HTMLInputElement).value)), onchange: () => rerender() }),
      btn('+', () => set(value + 1), 'icon', { 'aria-label': `More ${label}`, id: `sym-${k}-plus` }),
    ),
  );
}

function chipGroup(title: string, id: string, items: readonly string[], labels: Record<string, string>, chosen: string[], onToggle: (v: string) => void): HTMLElement {
  return h(
    'div',
    { class: 'field' },
    h('span', { class: 'scale-label', id: `${id}-l` }, title),
    h('div', { class: 'chips', role: 'group', 'aria-labelledby': `${id}-l` }, ...items.map((v) => h('button', { type: 'button', id: `${id}-${v}`, class: 'chip-btn', 'aria-pressed': String(chosen.includes(v)), onclick: () => onToggle(v) }, labels[v] ?? v))),
  );
}

export function gutSheet(
  s: GutSheetState,
  a: { header: HTMLElement; env: EnvSnapshot; trainingDay?: TrainingDay; onSave: () => void; onCancel: () => void; onDelete?: () => void; rerender: () => void },
): HTMLElement {
  const toggle = (list: string[], v: string) => {
    const i = list.indexOf(v);
    if (i >= 0) list.splice(i, 1);
    else list.push(v);
    a.rerender();
  };
  const env = s.entry?.env && Object.keys(s.entry.env).length ? s.entry.env : a.env;
  const pill = envPillText(env, a.trainingDay);
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    a.header,
    h('div', { class: 'field' }, h('label', { for: 'gut-time' }, 'Time'), h('input', { id: 'gut-time', type: 'time', value: s.time, oninput: (ev: Event) => (s.time = (ev.currentTarget as HTMLInputElement).value) })),
    overallScale(s.overall, (v) => ((s.overall = v), a.rerender())),
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'scale-label', id: 'bristol-l' }, 'Stool (Bristol scale, optional)'),
      h(
        'div',
        { class: 'chips', role: 'group', 'aria-labelledby': 'bristol-l' },
        h('button', { type: 'button', id: 'gut-bristol-0', class: 'chip-btn', 'aria-pressed': String(!s.bristol), onclick: () => ((s.bristol = undefined), a.rerender()) }, 'Skip / none'),
        ...BRISTOL.map((b, i) => h('button', { type: 'button', id: `gut-bristol-${i + 1}`, class: 'chip-btn', 'aria-pressed': String(s.bristol === i + 1), onclick: () => ((s.bristol = s.bristol === i + 1 ? undefined : i + 1), a.rerender()) }, `Type ${i + 1}: ${b}`)),
      ),
    ),
    s.more ? h('div', { class: 'form' }, ...SYMPTOM_KINDS.map((k) => symptomSlider(k, s.scores[k] ?? 0, (v) => (s.scores[k] = v), a.rerender))) : btn('+ Rate individual symptoms', () => ((s.more = true), a.rerender()), 'ghost', { id: 'gut-more' }),
    chipGroup('Context', 'gut-ctx', GUT_CONTEXT_TAGS, GUT_CONTEXT_LABEL, s.tags, (v) => toggle(s.tags, v)),
    chipGroup('Meds & supplements', 'gut-med', GUT_MED_TAGS, GUT_MED_LABEL, s.meds, (v) => toggle(s.meds, v)),
    h('div', { class: 'field' }, h('label', { for: 'symptom-notes' }, 'Notes'), h('input', { id: 'symptom-notes', maxLength: 500, placeholder: 'Stress, medication, poor sleep…', value: s.notes, oninput: (ev: Event) => (s.notes = (ev.currentTarget as HTMLInputElement).value) })),
    pill ? h('p', { class: 'muted small', role: 'note', 'data-testid': 'gut-env' }, pill) : null,
    h('p', { class: 'muted small' }, 'Log as many events as you like. After about a week, Trends compares how you felt with what you ate in three time windows.'),
    h('div', { class: 'sticky-actions row gap' }, btn('Cancel', a.onCancel, 'ghost', { id: 'gut-cancel' }), btn('Save check-in', a.onSave, 'primary', { 'data-testid': 'symptom-save' })),
    a.onDelete ? btn('Delete check-in', a.onDelete, 'danger wide') : null,
  );
}

// ------------------------------------------------------------------ 3-window insights (EW-2, EW-3, T-116)

const foodList = (items: WindowSuspect[], total: number): HTMLElement =>
  items.length
    ? h('ul', { class: 'plain suspects' }, ...items.map((x) => h('li', null, h('strong', null, x.label), h('span', { class: 'muted small block' }, `Rough check-in after ${x.exposedBad} of ${x.exposed} times (${x.lift}× usual) · n = ${total}`))))
    : h('p', { class: 'muted small' }, 'Nothing stands out yet.');

function windowCard(w: WindowResult, a: { enough: boolean }): HTMLElement {
  const id = `win-${w.id}-h`;
  return h(
    'section',
    { class: 'card win', 'aria-labelledby': id, 'data-testid': `insights-${w.id}` },
    h('h3', { id }, `${w.label} (${w.fromH}–${w.toH} h)`),
    h('p', { class: 'muted small', 'data-testid': `insights-${w.id}-n` }, `n = ${w.checkins} ${w.checkins === 1 ? 'event' : 'events'}`),
    a.enough
      ? h('div', { class: 'win-grid' }, h('div', null, h('h4', null, 'Suspect foods / FODMAPs'), foodList(w.suspects, w.checkins)), h('div', null, h('h4', null, 'Other factors'), foodList(w.factors, w.checkins)))
      : h('p', { class: 'muted' }, 'Too few events to see a pattern yet'),
  );
}

export function triggersSection(raw: Raw, eco: Ecosystem, a: { onExport: () => void }): HTMLElement {
  const r = findWindowedSuspects(raw.entries, raw.symptoms, raw.recipes);
  const enough = r.checkins >= 5;
  return h(
    'div',
    { class: 'stack', 'data-testid': 'insights' },
    h('h2', { id: 'tsx-h' }, 'Possible triggers'),
    r.checkins === 0 ? h('p', { class: 'muted' }, 'Log a few gut events and meals to see patterns here') : null,
    eco.airQuality.length === 0 ? h('p', { class: 'muted small', role: 'status' }, 'Air & pollen data unavailable — showing foods only') : null,
    ...LAG_WINDOWS.map((w) => windowCard(r.windows[w.id], { enough })),
    h(
      'section',
      { class: 'card', 'aria-label': 'About these patterns' },
      h('p', { class: 'muted small' }, 'Observational patterns from your own logs — not a diagnosis.'),
      h('p', { class: 'muted small', 'data-testid': 'gi-disclaimer' }, GI_DISCLAIMER),
      h('p', { class: 'muted small', 'data-testid': 'open-meteo' }, OPEN_METEO_ATTRIBUTION),
      btn('Export for clinician', a.onExport, 'ghost wide', { id: 'export-open', 'data-testid': 'export-open' }),
    ),
  );
}

export function caffeineSleepCard(raw: Raw, eco: Ecosystem, cutoffHHMM: string): HTMLElement | null {
  const ins = caffeineSleepInsight(raw.entries, eco.trainingDays, cutoffHHMM || '14:00');
  if (!ins) return null;
  return h('section', { class: 'card', 'aria-labelledby': 'cs-h', 'data-testid': 'caffeine-sleep' }, h('h2', { id: 'cs-h' }, 'Caffeine & Sleep'), h('p', null, ins.summary), h('p', { class: 'muted small' }, `Cutoff ${fmtHHMM(cutoffHHMM || '14:00')}. Sleep quality comes from Stride.`));
}

// ------------------------------------------------------------------ clinician export (EW-9, T-115)

const fmtRange = (from: string, to: string) => `${parseYmd(from).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${parseYmd(to).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;

/** Clipboard with a textarea fallback for WebViews that block the async API. */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const ta = h('textarea', { 'aria-hidden': 'true', tabIndex: -1, style: 'position:fixed;opacity:0;top:0;left:0' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) throw new Error('Copy is not available here. Try Download.');
  }
}

export function downloadText(filename: string, mime: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const link = h('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function exportSheet(s: ExportSheetState, a: { header: HTMLElement; raw: Raw; eco: Ecosystem; today: string; rerender: () => void; toast: (text: string, kind?: 'ok' | 'error') => void }): HTMLElement {
  const ex = buildClinicianExport({ days: s.days, today: a.today, entries: a.raw.entries, symptoms: a.raw.symptoms, recipes: a.raw.recipes, airQuality: a.eco.airQuality, trainingDays: a.eco.trainingDays, format: s.format });
  const p = ex.preview;
  const empty = p.gutCount === 0 && p.mealCount === 0;
  const radio = (id: string, label: string, on: boolean, pick: () => void) => h('button', { type: 'button', id, role: 'radio', class: `seg${on ? ' on' : ''}`, 'aria-checked': String(on), onclick: pick }, label);
  const copy = () => {
    copyText(ex.content).then(
      () => a.toast(`Copied ${s.days}-day summary`),
      (err: Error) => a.toast(`${err.message} Tap Copy to try again.`, 'error'),
    );
  };
  const download = () => {
    try {
      downloadText(ex.filename, ex.mime, ex.content);
      a.toast(`Downloaded ${s.days}-day summary`);
    } catch {
      a.toast("Couldn't download that. Tap Download to try again.", 'error');
    }
  };
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title', 'data-testid': 'export-dialog' },
    a.header,
    h('div', { class: 'field' }, h('span', { class: 'scale-label', id: 'ex-range-l' }, 'Range'), h('div', { class: 'segs', role: 'radiogroup', 'aria-labelledby': 'ex-range-l' }, radio('export-range-14', '14 days', s.days === 14, () => ((s.days = 14), a.rerender())), radio('export-range-30', '30 days', s.days === 30, () => ((s.days = 30), a.rerender())))),
    h(
      'div',
      { class: 'card', 'data-testid': 'export-preview' },
      h('p', null, h('strong', null, fmtRange(p.from, p.to))),
      h('p', null, `${p.gutCount} gut events · ${p.mealCount} meals · Bristol logged ${p.bristolCount}×`),
      h('p', { class: 'muted small' }, `Included: ${p.sections.join(', ')}`),
      empty ? h('p', { role: 'status' }, 'No entries in this range') : null,
    ),
    h('div', { class: 'field' }, h('span', { class: 'scale-label', id: 'ex-format-l' }, 'Format'), h('div', { class: 'segs', role: 'radiogroup', 'aria-labelledby': 'ex-format-l' }, radio('export-format-md', 'Markdown', s.format === 'markdown', () => ((s.format = 'markdown'), a.rerender())), radio('export-format-csv', 'CSV', s.format === 'csv', () => ((s.format = 'csv'), a.rerender())))),
    h('p', { class: 'muted small' }, 'Stays on this device until you copy or share it.'),
    h('div', { class: 'row gap' }, btn('Copy', copy, 'primary', { disabled: empty, 'data-testid': 'export-copy' }), btn('Download', download, 'ghost', { disabled: empty, 'data-testid': 'export-download' })),
    empty ? h('p', { class: 'muted small' }, 'Copy and Download turn on once there is something in this range.') : null,
  );
}
