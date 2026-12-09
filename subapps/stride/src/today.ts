// Today (/today): horizon header, readiness, planned sessions with Day-Flip + impact, proposals, weather, fueling.

import { addDays, readinessStatus, type Proposal } from './acwr.ts';
import { eatWellButton } from './capture.ts';
import { h } from './dom.ts';
import { bestVdot, marathonOutlook } from './endurance.ts';
import { moveSession, type PlannedSession } from './impact.ts';
import { prescription, sessionActions, sessionHeader, undoSkip } from './sessions.ts';
import { decide, goalTarget, horizonNow, insights, num, openProposals, S, savePlan, todaySessions, ui, weatherFor } from './store.ts';
import { SEED_TEMPLATES } from './strength.ts';
import { disclaimerNote, progress, sectionCard } from './widgets.ts';
import { startFromSession } from './log.ts';

async function applyProposal(p: Proposal): Promise<void> {
  const next = todaySessions().find((s) => s.status !== 'skipped');
  if (next && p.kind === 'flip') S.plan = moveSession(S.plan, next.id, addDays(S.today, 1));
  if (next && p.kind === 'swap-indoor') S.plan = S.plan.map((s) => (s.id === next.id ? { ...s, outdoor: false } : s));
  await decide(p.id, 'accepted');
  if (p.kind === 'flip' || p.kind === 'swap-indoor') await savePlan();
  ui.toast('Accepted. Nothing else changed.');
  ui.render();
}

export function proposalCard(p: Proposal): HTMLElement {
  return sectionCard(
    'attention',
    h('h2', {}, p.title),
    h('p', {}, p.body),
    h('p', { class: 'small muted' }, `Based on: ${p.basedOn}`),
    p.disclaimer ? disclaimerNote() : null,
    p.note ? h('p', { class: 'small muted' }, p.note) : null,
    h(
      'div',
      { class: 'wrap' },
      h('button', { type: 'button', class: 'primary', onclick: () => void applyProposal(p) }, 'Accept'),
      h('button', { type: 'button', onclick: () => void decide(p.id, 'kept').then(() => ui.render()) }, 'Keep plan'),
    ),
  );
}

function horizonCard(): HTMLElement {
  const hz = horizonNow();
  const date = new Date(`${hz.eventDate}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const vdot = bestVdot(S.activities.map((a) => ({ distance_m: num(a.distance_m), duration_s: num(a.duration_s), vdot_est: num(a.vdot_est) })));
  const outlook = marathonOutlook(vdot, num(goalTarget().marathon_s));
  const gap = outlook && outlook.gap_s_per_mi !== null ? outlook.summary.split('. ').find((x) => x.startsWith('Gap')) ?? outlook.summary : null;
  return h(
    'header',
    { class: 'card' },
    h('h1', {}, hz.eventName),
    h('p', { class: 'muted' }, `${date} · Week ${hz.weekN} of ${hz.totalWeeks} · ${hz.phase}`),
    progress(hz.pct, hz.valueText, `Progress to ${hz.eventName}`),
    gap ? h('button', { type: 'button', class: 'link', onclick: () => ui.go('trends') }, gap) : null,
  );
}

function readinessCard(): HTMLElement {
  const rec = S.readiness.find((r) => r.date === S.today);
  const checked = rec && (rec.sleep_q !== undefined || rec.fatigue !== undefined || Array.isArray(rec.regions));
  if (!checked) {
    return sectionCard('', h('div', { class: 'between' }, h('h2', {}, 'Readiness'), h('button', { type: 'button', class: 'primary', onclick: () => ui.go('checkin') }, 'Check in')), h('p', { class: 'small muted' }, '20 seconds. Sleep, fatigue, anything sore.'));
  }
  const status = readinessStatus(openProposals());
  const parts = [num(rec.sleep_q) !== null ? `Sleep ${rec.sleep_q}/5` : '', num(rec.fatigue) !== null ? `Fatigue ${rec.fatigue}/5` : ''].filter(Boolean);
  return sectionCard(
    'health',
    h('div', { class: 'between' }, h('h2', {}, 'Readiness'), h('button', { type: 'button', class: 'link', onclick: () => ui.go('checkin') }, 'Change')),
    h('p', {}, h('span', { 'aria-hidden': 'true' }, status === 'Good to go' ? '✓ ' : 'ⓘ '), `Checked in today · ${status}`),
    parts.length ? h('p', { class: 'small muted' }, parts.join(' · ')) : null,
  );
}

function sessionCard(s: PlannedSession): HTMLElement {
  const tpl = s.templateId ? SEED_TEMPLATES.find((t) => t.id === s.templateId) : undefined;
  const cue = tpl?.exercises[0]?.cue ?? '';
  const active = s.status === 'planned' || s.status === undefined;
  return h(
    'section',
    { class: `card ${s.world}` },
    sessionHeader(s),
    h('p', { class: 'small' }, prescription(s)),
    cue ? h('p', { class: 'small muted' }, cue) : null,
    active ? sessionActions(s, () => startFromSession(s)) : null,
    s.status === 'skipped' ? h('button', { type: 'button', onclick: () => void undoSkip(s) }, 'Undo') : null,
  );
}

export function todayView(): HTMLElement[] {
  const out: HTMLElement[] = [horizonCard(), readinessCard()];
  const sessions = todaySessions();
  const shown = S.showAllToday ? sessions : sessions.slice(0, 2);
  if (sessions.length === 0) {
    out.push(sectionCard('', h('h2', {}, 'Rest day'), h('p', {}, 'Rest day. Recovery is training.'), h('button', { type: 'button', onclick: () => ui.go('plan') }, 'Add a session')));
  }
  for (const s of shown) {
    out.push(sessionCard(s));
    const w = s.status === 'planned' ? weatherFor(s) : null;
    if (w) {
      out.push(
        sectionCard(
          'endurance',
          h('h2', {}, h('span', { 'aria-hidden': 'true' }, '☁ '), w.title),
          h('p', {}, w.body),
          h('p', { class: 'small muted' }, `Based on: ${w.basedOn}`),
          h('p', { class: 'small muted' }, w.impactText),
          h(
            'div',
            { class: 'wrap' },
            h('button', { type: 'button', class: 'primary', onclick: () => void applyWeather(s, w.replacement.label, w.replacement.template, w.impactText) }, 'Swap'),
            h('button', { type: 'button', onclick: () => { S.keptOutdoor.add(s.id); ui.render(); } }, 'Keep Outdoor'),
          ),
        ),
      );
    }
  }
  const proposals = openProposals();
  for (const p of proposals) out.push(proposalCard(p));
  const ins = insights();
  out.push(
    sectionCard('health', h('h2', {}, h('span', { 'aria-hidden': 'true' }, '🍴 '), 'Fueling'), h('p', {}, ins.empty ? ins.emptyText : ins.primary?.text ?? ins.protein.text), eatWellButton()),
  );
  if (sessions.length > shown.length) out.push(h('button', { type: 'button', onclick: () => { S.showAllToday = true; ui.render(); } }, `Show ${sessions.length - shown.length} more`));
  return out;
}

async function applyWeather(s: PlannedSession, label: string, template: NonNullable<PlannedSession['runType']>, impact: string): Promise<void> {
  const prev = S.plan;
  S.plan = S.plan.map((x) => (x.id === s.id ? { ...x, name: label, runType: template, outdoor: false } : x));
  ui.render();
  ui.toast(`Swapped. ${impact}`, { undo: () => { S.plan = prev; void savePlan(); ui.render(); } });
  await savePlan();
}
