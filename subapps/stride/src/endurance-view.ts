// Endurance (ST-10): manual-first 2-tap Quick-Log, cardio detail form, metrics panel, secondary file import.

import { BridgeError } from '@superapp/sdk';
import { addDays, needsDisclaimer, weekStartOf } from './acwr.ts';
import { captureOnset, onsetChip } from './capture.ts';
import { field, h } from './dom.ts';
import {
  CADENCE_BAND, METERS_PER_MILE, QUICK_LOG_TEMPLATES, assessCadence, bestVdot, decoupling, formatPace, marathonOutlook, quickLogDraft, runFormCue, shoeAlerts, vdotFromRace, weeklySplit,
  type PastActivity, type RunType,
} from './endurance.ts';
import { ImportError, parseImportFile, reviewImport, toActivityPayload, MAX_FILE_BYTES } from './importer.ts';
import {
  S, createRec, existingForImport, goalTarget, haptic, logCount, markLogged, num, obj, sa, shoes, str, ui, updateRec, useKg, type CardioForm,
} from './store.ts';
import type { Onset } from './strength.ts';
import { barChart, disclaimerNote, errorText, progress, sectionCard, chip } from './widgets.ts';

const unitM = (): number => (useKg() ? 1000 : METERS_PER_MILE);
const unitWord = (): string => (useKg() ? 'km' : 'mi');
let formOnsets: Onset[] = [];

const history = (): PastActivity[] =>
  S.activities.map((a) => ({ sport: str(a.sport), start: str(a.start), duration_s: num(a.duration_s), distance_m: num(a.distance_m), shoe_id: typeof a.shoe_id === 'string' ? a.shoe_id : null, template: str(obj(a.class_meta).template) as RunType }));

const blank = (template: RunType | null): CardioForm => ({ template, duration: '', distance: '', hrAvg: '', hrMax: '', cadence: '', shoe: '', rpe: '', notes: '', race: false, hr1: '', hr2: '', pace1: '', pace2: '', details: false, error: '', sessionId: null });

/** Tap 1: pick a template. Pre-fills last-used distance, duration and shoe. */
export function pickTemplate(id: RunType): void {
  const d = quickLogDraft(id, history());
  const f = blank(id);
  if (d.duration_s) f.duration = String(Math.round(d.duration_s / 60));
  if (d.distance_m) f.distance = String(Math.round((d.distance_m / unitM()) * 100) / 100);
  f.shoe = d.shoe_id ?? '';
  formOnsets = [];
  S.cardio = f;
}

const parsePace = (t: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

function inRange(text: string, lo: number, hi: number): number | null | 'bad' {
  if (text.trim() === '') return null;
  const n = Number(text);
  return isFinite(n) && n >= lo && n <= hi ? n : 'bad';
}

async function saveRun(f: CardioForm): Promise<void> {
  const tpl = QUICK_LOG_TEMPLATES.find((t) => t.id === f.template) ?? QUICK_LOG_TEMPLATES[0]!;
  const dur = inRange(f.duration, 1, 10080);
  const dist = inRange(f.distance, 0.1, 500);
  const hrAvg = inRange(f.hrAvg, 30, 260);
  const hrMax = inRange(f.hrMax, 30, 260);
  const cad = inRange(f.cadence, 30, 300);
  const rpe = inRange(f.rpe, 0, 10);
  if ([dur, dist, hrAvg, hrMax, cad, rpe].includes('bad')) f.error = 'Check the highlighted numbers: duration, distance, heart rate, cadence and RPE must be sensible numbers.';
  else if (dur === null && dist === null) f.error = 'Add a duration or a distance.';
  else f.error = '';
  if (f.error) return ui.render('cardio-error');
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  const durS = dur === null || dur === 'bad' ? null : Math.round(dur * 60);
  const distM = dist === null || dist === 'bad' ? null : Math.round(dist * unitM());
  const data: Record<string, unknown> = {
    sport: tpl.sport,
    category: tpl.category,
    start: `${S.today}T${pad(now.getHours())}:${pad(now.getMinutes())}:00`,
    class_meta: { title: tpl.label, template: tpl.id },
    sources: ['manual'],
    ...(durS !== null ? { duration_s: durS } : {}),
    ...(distM !== null ? { distance_m: distM } : {}),
    ...(typeof hrAvg === 'number' ? { hr_avg: hrAvg } : {}),
    ...(typeof hrMax === 'number' ? { hr_max: hrMax } : {}),
    ...(typeof cad === 'number' ? { cadence_avg: cad } : {}),
    ...(typeof rpe === 'number' ? { rpe } : {}),
    ...(typeof rpe === 'number' && durS !== null ? { load: Math.round((durS / 60) * rpe) } : {}),
    ...(f.shoe ? { shoe_id: f.shoe } : {}),
    ...(f.notes.trim() ? { notes: f.notes.trim().slice(0, 200) } : {}),
    ...(formOnsets.length ? { onsets: formOnsets } : {}),
  };
  if (f.race && durS && distM) {
    const v = vdotFromRace(distM, durS);
    if (v !== null) data.vdot_est = v;
  }
  const p1 = parsePace(f.pace1);
  const p2 = parsePace(f.pace2);
  const h1 = inRange(f.hr1, 30, 260);
  const h2 = inRange(f.hr2, 30, 260);
  if (durS && p1 && p2 && typeof h1 === 'number' && typeof h2 === 'number') {
    const half = durS / 2;
    const d = decoupling({ distance_m: (half / p1) * unitM(), duration_s: half, hr_avg: h1 }, { distance_m: (half / p2) * unitM(), duration_s: half, hr_avg: h2 });
    if (d) data.decoupling_pct = d.pct;
  }
  try {
    await createRec('stride_activities', S.activities, data);
  } catch {
    ui.toast('The run could not be saved. Your numbers are kept. Try again.');
    return;
  }
  logCount('activity saved', { onsets: formOnsets.length });
  haptic();
  S.cardio = null;
  formOnsets = [];
  ui.render();
  ui.toast('Saved.');
  await markLogged('endurance', tpl.id);
  ui.render();
}

function formView(f: CardioForm): HTMLElement {
  const tpl = QUICK_LOG_TEMPLATES.find((t) => t.id === f.template)!;
  const aliveShoes = shoes().filter((s) => !s.retired);
  return sectionCard(
    'endurance',
    h('h2', {}, tpl.label),
    h('p', { class: 'small muted' }, runFormCue(tpl.id)),
    field('Duration (min)', f.duration, (v) => (f.duration = v), { inputmode: 'decimal' }),
    field(`Distance (${unitWord()})`, f.distance, (v) => (f.distance = v)),
    h(
      'div',
      { class: 'wrap' },
      h('button', { type: 'button', class: 'primary', onclick: () => void saveRun(f) }, 'Log it'),
      h('button', { type: 'button', 'aria-expanded': f.details ? 'true' : 'false', 'data-k': 'details', onclick: () => { f.details = !f.details; ui.render('details'); } }, 'Details'),
      h('button', { type: 'button', onclick: () => { S.cardio = null; ui.render(); } }, 'Cancel'),
    ),
    errorText('cardio-error', f.error),
    f.details
      ? h(
          'div',
          { class: 'stack' },
          field('Avg HR (bpm)', f.hrAvg, (v) => (f.hrAvg = v)),
          field('Max HR (bpm)', f.hrMax, (v) => (f.hrMax = v)),
          field('Cadence (spm)', f.cadence, (v) => (f.cadence = v)),
          field('RPE (0-10)', f.rpe, (v) => (f.rpe = v)),
          aliveShoes.length
            ? h('label', {}, 'Shoe', h('select', { onchange: (e: Event) => (f.shoe = (e.target as HTMLSelectElement).value) }, h('option', { value: '' }, 'No shoe'), ...aliveShoes.map((s) => h('option', { value: s.id, selected: s.id === f.shoe }, s.name))))
            : h('p', { class: 'small muted' }, 'Add shoes in Settings to track mileage.'),
          h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: f.race, onchange: (e: Event) => (f.race = (e.target as HTMLInputElement).checked) }), 'This was a race or time trial (estimates VDOT)'),
          h('h3', {}, 'Cardiac drift (runs of 60 min or more)'),
          field(`First-half pace (m:ss per ${unitWord()})`, f.pace1, (v) => (f.pace1 = v), { inputmode: 'numeric' }),
          field(`Second-half pace (m:ss per ${unitWord()})`, f.pace2, (v) => (f.pace2 = v), { inputmode: 'numeric' }),
          field('First-half avg HR', f.hr1, (v) => (f.hr1 = v)),
          field('Second-half avg HR', f.hr2, (v) => (f.hr2 = v)),
          h('label', {}, 'Notes (200 characters)', h('input', { type: 'text', maxlength: 200, value: f.notes, oninput: (e: Event) => (f.notes = (e.target as HTMLInputElement).value) })),
          ...formOnsets.map((o) => h('div', { class: 'stack' }, onsetChip(o), needsDisclaimer(o) ? disclaimerNote() : null)),
          h('button', { type: 'button', onclick: () => void (async () => { const o = await captureOnset('endurance', {}); if (o) { formOnsets.push(o); ui.render('details'); } })() }, 'Log onset'),
        )
      : null,
  );
}

// ---------------------------------------------------------------- metrics

function metricsPanel(): HTMLElement[] {
  const runs = S.activities.filter((a) => a.sport === 'run');
  const cards: HTMLElement[] = [];
  const cadRuns = runs.filter((a) => num(a.cadence_avg) !== null && str(a.start).slice(0, 10) >= addDays(S.today, -28));
  const weeks = [3, 2, 1, 0].map((w) => {
    const from = addDays(S.today, -7 * (w + 1));
    const to = addDays(S.today, -7 * w);
    const xs = cadRuns.filter((a) => str(a.start).slice(0, 10) > from && str(a.start).slice(0, 10) <= to).map((a) => num(a.cadence_avg)!);
    return xs.length ? Math.round(xs.reduce((t, x) => t + x, 0) / xs.length) : 0;
  });
  const cadAvg = cadRuns.length ? Math.round(cadRuns.reduce((t, a) => t + num(a.cadence_avg)!, 0) / cadRuns.length) : null;
  cards.push(
    sectionCard(
      'endurance',
      h('h3', {}, 'Cadence'),
      cadAvg === null ? h('p', { class: 'small muted' }, `Log your first run to see this. Guidance band ${CADENCE_BAND.min}-${CADENCE_BAND.max} spm.`) : h('p', {}, `${cadAvg} spm · ${assessCadence(cadAvg).note}`),
      cadAvg === null ? null : barChart(weeks, 'Average cadence by week, last 4 weeks', 'Cadence by week (spm)', ['3 weeks ago', '2 weeks ago', 'Last week', 'This week']),
    ),
  );
  const vdot = bestVdot(S.activities.map((a) => ({ distance_m: num(a.distance_m), duration_s: num(a.duration_s), vdot_est: num(a.vdot_est) })));
  const outlook = marathonOutlook(vdot, num(goalTarget().marathon_s));
  cards.push(sectionCard('endurance', h('h3', {}, 'VDOT and Boston 2028 gap'), h('p', {}, outlook ? outlook.summary : 'Log a timed run or race to estimate VDOT. Estimate only.'), outlook?.gap_s_per_mi ? progress(Math.max(0, 100 - Math.min(100, (outlook.gap_s_per_mi / Math.max(1, outlook.predicted_pace_s_per_mi)) * 100)), `Gap ${formatPace(outlook.gap_s_per_mi)} per mi`, 'Progress to Boston 2028 target pace') : null));
  const drift = [...S.activities].filter((a) => num(a.decoupling_pct) !== null && (num(a.duration_s) ?? 0) >= 3600).sort((a, b) => (str(a.start) < str(b.start) ? 1 : -1))[0];
  cards.push(sectionCard('endurance', h('h3', {}, 'Aerobic efficiency (Pa:Hr)'), drift ? h('p', {}, `Decoupling ${num(drift.decoupling_pct)}% · ${num(drift.decoupling_pct)! < 5 ? 'Strong aerobic base' : 'Building: pace per heartbeat faded in the second half.'}`) : h('p', { class: 'small muted' }, 'Shown for runs of 60 min or more with HR halves entered.')));
  const split = weeklySplit(S.activities.map((a) => ({ start: str(a.start), hr_zones: Array.isArray(a.hr_zones) ? (a.hr_zones as number[]) : null })), weekStartOf(S.today));
  const zones = h('div', { class: 'zones', role: 'img', 'aria-label': split ? `Zones this week, ${split.headline}` : 'No zone data' });
  if (split) split.zones_s.forEach((z, i) => { const s = h('span', { class: `z${i + 1}` }, `Z${i + 1}`); s.style.flex = String(Math.max(0.05, z)); zones.append(s); });
  cards.push(sectionCard('endurance', h('h3', {}, '80/20 split'), split ? h('p', {}, split.headline) : h('p', { class: 'small muted' }, 'Log runs with heart-rate zones to see this.'), split ? zones : null, split?.note ? h('p', { class: 'small muted' }, split.note) : null));
  const wear = shoeAlerts(shoes(), S.activities.map((a) => ({ shoe_id: typeof a.shoe_id === 'string' ? a.shoe_id : null, distance_m: num(a.distance_m) })));
  cards.push(sectionCard('endurance', h('h3', {}, 'Shoe mileage'), wear.length ? null : h('p', { class: 'small muted' }, 'Add shoes in Settings to track mileage.'), ...wear.map((w) => h('div', { class: 'stack' }, h('p', {}, `${w.name}: ${w.miles} / ${w.maxMiles} mi`), progress((w.miles / w.maxMiles) * 100, `${w.miles} of ${w.maxMiles} miles`, `${w.name} mileage`), w.note ? h('p', { class: 'small' }, h('span', { 'aria-hidden': 'true' }, 'ⓘ '), w.note) : null))));
  return cards;
}

// ---------------------------------------------------------------- import

const b64ToBytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function pickAndReview(): Promise<void> {
  try {
    const picked = await sa.files.pick({ accept: ['.csv', '.tcx', '.gpx', '.fit', 'text/csv'], multiple: true });
    const all = picked.files.flatMap((f) => {
      if (f.size > MAX_FILE_BYTES) throw new ImportError('TOO_LARGE', 'file too large');
      return parseImportFile(f.name, b64ToBytes(f.dataBase64), { distanceUnit: useKg() ? 'km' : 'mi', localOffsetMin: -new Date().getTimezoneOffset() });
    });
    if (!picked.files.length) return;
    if (!all.length) return ui.toast('No sessions found in this file.');
    const review = reviewImport(all, existingForImport());
    S.importing = { review, checked: new Set(review.fresh.map((s) => s.external_id)) };
    ui.render('import-title');
  } catch (e) {
    if (e instanceof BridgeError && (e.code === 'SCOPE_DENIED' || e.code === 'NOT_IMPLEMENTED')) {
      S.noFilesRead = true;
      ui.render();
    } else ui.toast("That file couldn't be read. It may be damaged or too large.");
  }
}

async function confirmImport(): Promise<void> {
  const imp = S.importing;
  if (!imp) return;
  const fresh = imp.review.fresh.filter((s) => imp.checked.has(s.external_id));
  try {
    for (const s of fresh) await createRec('stride_activities', S.activities, toActivityPayload(s));
    for (const m of imp.review.merged) await updateRec('stride_activities', S.activities, m.existingId, m.patch as Record<string, unknown>);
  } catch {
    ui.toast('The import stopped part way. Run it again; sessions already saved are skipped.');
    return;
  }
  logCount('import saved', { added: fresh.length, merged: imp.review.merged.length });
  S.importing = null;
  ui.render();
  ui.toast(`Imported ${fresh.length} new.`);
}

function importView(): HTMLElement {
  const imp = S.importing!;
  const r = imp.review;
  const k = r.fresh.filter((s) => imp.checked.has(s.external_id)).length;
  const can = k + r.merged.length > 0;
  return sectionCard(
    '',
    h('h2', { id: 'import-title', tabindex: '-1', 'data-k': 'import-title', 'aria-label': r.spoken }, r.summary),
    ...r.fresh.map((s) =>
      h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: imp.checked.has(s.external_id), onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) imp.checked.add(s.external_id); else imp.checked.delete(s.external_id); ui.render(); } }), `${s.sport} · ${s.start.slice(0, 10)} · ${s.distance_m ? `${Math.round((s.distance_m / unitM()) * 10) / 10} ${unitWord()}` : `${Math.round(s.duration_s / 60)} min`}`),
    ),
    ...r.merged.map((m) => h('p', { class: 'small' }, chip('Merged with an existing run', '⇄'), ` ${m.incoming.start.slice(0, 10)}`)),
    r.already.length ? h('p', { class: 'small muted' }, `${r.already.length} already in Stride`) : null,
    can ? null : h('p', { class: 'small muted' }, 'Nothing new to import.'),
    h('div', { class: 'wrap' }, h('button', { type: 'button', class: 'primary', disabled: !can, onclick: () => void confirmImport() }, `Import ${k} new`), h('button', { type: 'button', onclick: () => { S.importing = null; ui.render(); } }, 'Cancel')),
  );
}

export function enduranceView(): HTMLElement[] {
  const out: HTMLElement[] = [
    h('div', { class: 'wrap', role: 'group', 'aria-label': 'Quick-Log templates' }, ...QUICK_LOG_TEMPLATES.map((t) => h('button', { type: 'button', 'aria-pressed': S.cardio?.template === t.id ? 'true' : 'false', onclick: () => { pickTemplate(t.id); ui.render(); } }, t.label))),
  ];
  if (S.cardio) out.push(formView(S.cardio));
  if (S.importing) out.push(importView());
  else if (!S.noFilesRead) out.push(h('div', {}, h('button', { type: 'button', class: 'link', onclick: () => void pickAndReview() }, 'Import a file')));
  out.push(h('h2', {}, 'Endurance metrics'), ...metricsPanel());
  return out;
}
