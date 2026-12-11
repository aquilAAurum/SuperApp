// Check-in (/checkin): sleep 1-5, fatigue 1-5, 4-state onset capture via the shared sheet, proposal preview.

import { needsDisclaimer, proposeFromOnsets } from './acwr.ts';
import { captureOnset, onsetChip } from './capture.ts';
import { h } from './dom.ts';
import { radioGroup } from './onset-sheet.ts';
import { proposalCard } from './today.ts';
import { allOnsets, createRec, currentAcwr, haptic, logCount, num, parseOnset, S, todaySessions, ui, updateRec } from './store.ts';
import { arr } from './store.ts';
import type { Onset } from './strength.ts';
import { disclaimerNote, errorText, sectionCard } from './widgets.ts';

const MAX_ONSETS = 6;
const SCALE = [1, 2, 3, 4, 5];

/** Loads today's saved check-in into the draft (navigation only: never writes). */
export function initCheckin(): void {
  const rec = S.readiness.find((r) => r.date === S.today);
  S.checkin = {
    open: true,
    sleep: num(rec?.sleep_q),
    fatigue: num(rec?.fatigue),
    onsets: arr(rec?.regions).map(parseOnset).filter((o): o is Onset => o !== null),
    error: '',
  };
}

async function save(skip: boolean): Promise<void> {
  const c = S.checkin;
  const rec = S.readiness.find((r) => r.date === S.today);
  const data: Record<string, unknown> = { date: S.today, regions: skip ? [] : c.onsets };
  if (!skip && c.sleep !== null) data.sleep_q = c.sleep;
  if (!skip && c.fatigue !== null) data.fatigue = c.fatigue;
  try {
    if (rec) await updateRec('stride_readiness', S.readiness, rec.id, data);
    else await createRec('stride_readiness', S.readiness, data);
  } catch {
    c.error = '';
    ui.toast('The check-in could not be saved. Your answers are kept. Try again.');
    return;
  }
  haptic();
  logCount('checkin saved', { onsets: c.onsets.length });
  S.checkin.open = false;
  ui.go('today');
  ui.toast('Check-in saved.');
}

export function checkinView(): HTMLElement[] {
  const c = S.checkin;
  const addOnset = async (index?: number): Promise<void> => {
    const result = await captureOnset('checkin', index !== undefined && c.onsets[index] ? { initial: c.onsets[index] } : {});
    if (!result) return;
    if (index !== undefined) c.onsets[index] = result;
    else c.onsets.push(result);
    ui.render('add-onset');
  };
  const draftDated = c.onsets.map((o) => ({ ...o, date: S.today }));
  const others = allOnsets().filter((o) => o.date !== S.today);
  const world = todaySessions().find((s) => s.status !== 'skipped')?.world;
  const proposals = proposeFromOnsets([...others, ...draftDated], { today: S.today, acwr: currentAcwr().ratio, ...(world ? { world } : {}) });
  const opts = SCALE.map((n) => ({ value: n, text: String(n), aria: undefined as string | undefined }));
  return [
    h('h1', {}, 'Check-in'),
    sectionCard(
      '',
      h('h2', {}, 'Sleep'),
      radioGroup('Sleep quality 1 to 5', 'sleep', opts.map((o) => ({ ...o, aria: `Sleep ${o.value} of 5` })), c.sleep, (v) => { c.sleep = v; ui.render(`sleep:${v}`); }),
      h('div', { class: 'between small muted' }, h('span', {}, '1 Poor'), h('span', {}, '5 Great')),
    ),
    sectionCard(
      '',
      h('h2', {}, 'Fatigue'),
      radioGroup('Fatigue 1 to 5', 'fatigue', opts.map((o) => ({ ...o, aria: `Fatigue ${o.value} of 5` })), c.fatigue, (v) => { c.fatigue = v; ui.render(`fatigue:${v}`); }),
      h('div', { class: 'between small muted' }, h('span', {}, '1 Fresh'), h('span', {}, '5 Wrecked')),
    ),
    sectionCard(
      'attention',
      h('h2', {}, 'Anything off?'),
      c.onsets.length === 0 ? h('p', { class: 'small muted' }, 'Nothing added.') : null,
      ...c.onsets.map((o, i) =>
        h(
          'div',
          { class: 'stack' },
          h('div', { class: 'wrap' }, onsetChip(o), h('button', { type: 'button', onclick: () => void addOnset(i) }, 'Edit'), h('button', { type: 'button', onclick: () => { c.onsets.splice(i, 1); ui.render('add-onset'); } }, 'Remove')),
          needsDisclaimer(o) ? disclaimerNote() : null,
        ),
      ),
      c.onsets.length < MAX_ONSETS ? h('button', { type: 'button', 'data-k': 'add-onset', onclick: () => void addOnset() }, c.onsets.length ? 'Add another' : 'Add onset') : h('p', { class: 'small muted' }, `Up to ${MAX_ONSETS} per check-in.`),
    ),
    ...proposals.filter((p) => !S.decisions.has(p.id)).map(proposalCard),
    errorText('checkin-error', c.error),
    h('div', { class: 'wrap' }, h('button', { type: 'button', onclick: () => void save(true) }, 'Skip check-in'), h('button', { type: 'button', class: 'primary', onclick: () => void save(false) }, 'Save')),
  ].filter((x): x is HTMLElement => x !== null);
}
