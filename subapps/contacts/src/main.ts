// Supra Contacts subapp (SA-2026-007, P2): Today (reach-out queue + dates), People (search), contact
// cards with edit and touch logging, and the network graph (Supra---Contacts viewer). Reads and
// writes only contacts_* through @superapp/sdk; everything works offline from the shell's mirror.
// DOM is built with createElement/textContent only (HB-SEC-04).
import { applyTheme } from './theme.ts';
import { connect, BridgeError } from '@superapp/sdk';
import { watchAll, type LoadState, type Watch } from './data.ts';
import {
  COLLECTIONS,
  TOUCH_KINDS,
  buildModel,
  dueList,
  graphData,
  newRecordId,
  cardView,
  ALL_LENS,
  NETWORK_LABEL,
  LIFE_CONTEXTS,
  LIFE_CONTEXT_LABEL,
  lifeContextsOf,
  toggleLifeContext,
  withLifeContexts,
  type LifeContext,
  SEED_CONTEXTS,
  contextLabel,
  primaryContext,
  suggestContext,
  inLens,
  matchPhoneContact,
  toE164,
  exportCsv,
  exportMarkdown,
  type Lens,
  type Context,
  type PhoneContact,
  type PhoneMatch,
  emptyRaw,
  reachTargets,
  launchUrl,
  identityFor,
  parseNewRoute,
  parsePersonRoute,
  similarPeople,
  addEmailWrite,
  entityWithEmail,
  newContactWrites,
  type NewContactPrefill,
  openerApp,
  fromReminder,
  TOUCH_FOR,
  type ReachTarget,
  type Identity,
  CADENCE_PRESETS,
  cadenceLabel,
  localToday,
  nextScheduled,
  search,
  sharedBackground,
  departmentOf,
  withDepartment,
  seniorityOf,
  vaultAttributes,
  frontmatterOf,
  profileRows,
  editableYamlFields,
  planQuickEdit,
  type QuickEdit,
  type QuickEditPlan,
  type Person,
  planWikilinkSync,
  sanitizeNoteText,
  CIRCLES,
  SENIORITY_OPTIONS,
  ADD_KINDS,
  type AddKind,
  linkRelations,
  planLinkedAdd,
  RELATION_LABEL,
  bulkCadencePatches,
  consolidatedLinks,
  subtitle,
  touchWrites,
  upcomingDates,
  validatePersonEdit,
  healthModel,
  cadenceNote,
  circleOf,
  CIRCLE_LABEL,
  formatRecency,
  executiveBadge,
  findDuplicatePairs,
  findUnreadableNames,
  planNameFix,
  planNotSame,
  planSkipName,
  type UnreadableName,
  findMissingDetails,
  findOrphanedOrgs,
  planMerge,
  defaultSurvivor,
  proposedFactsFor,
  orgNewsFor,
  orgNewsSinceTouch,
  type OrgNewsItem,
  type EnrichmentProposal,
  type Circle,
  type HealthModel,
  type MergeOverrides,
  type MergeWrite,
  type Entity,
  type Health,
  type Model,
  type PersonEdit,
  type Raw,
  type CardSection,
  type ReachOut,
  interestsRoster,
  interestConnections,
  normalizeInterest,
  enrichmentAchievements,
  nextTrailSuggestion,
  parseLinkedInShare,
  matchLinkedInShare,
  planOrgMentionAssociation,
  quietLine,
  dismissedToday,
  planDismissToday,
  quickUpdates,
  planAcceptSuggestion,
  planDismissSuggestion,
  currentOrgIds,
  planAddCurrentOrg,
  planRemoveCurrentOrg,
  QUICK_LOG_KINDS,
  quickLogPlan,
  quickLogNote,
  type QuietRow,
  type Suggestion,
  type PlanWrite,
} from './model.ts';
import { readableName } from './names.ts';
import viewerCss from './viewer/graph-viewer.css?raw';
import './viewer/graph-viewer.js';

const sa = connect({ appId: 'contacts' });

type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> | null = null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'text') el.textContent = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k in el && k !== 'list' && !k.startsWith('aria-') && !k.startsWith('data-')) (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, String(v));
    }
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/**
 * An opaque in-app combobox (0.9.1). The native <datalist> renders as a broken transparent popup inside the Android
 * WebView srcdoc frame, so every suggestion list is this one. The input must already sit in a parent; it is wrapped in place.
 * Prefix matches first, then substring matches, top 8; nothing is shown for an empty query.
 */
function attachCombobox(input: HTMLInputElement, getOptions: () => string[], opts: { onPick?: (value: string) => void } = {}): HTMLElement {
  const wrap = h('div', { class: 'c-cb' });
  const listId = `cb-${++comboSeq}`;
  const ul = h('ul', { id: listId, class: 'c-cb-list', role: 'listbox', 'aria-label': `${input.getAttribute('aria-label') ?? 'Suggestions'} suggestions`, hidden: true });
  input.replaceWith(wrap);
  wrap.append(input, ul);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', listId);
  input.setAttribute('aria-expanded', 'false');
  let shown: string[] = [];
  let active = -1;
  const close = () => {
    ul.hidden = true;
    shown = [];
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };
  const paintActive = () => {
    [...ul.querySelectorAll('[role="option"]')].forEach((o, i) => o.setAttribute('aria-selected', String(i === active)));
    if (active >= 0) {
      input.setAttribute('aria-activedescendant', `${listId}-${active}`);
      ul.children[active]?.scrollIntoView?.({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const pick = (value: string) => {
    input.value = value;
    close();
    opts.onPick?.(value);
  };
  const refresh = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) return close();
    const all = [...new Set(getOptions())];
    const starts = all.filter((o) => o.toLowerCase().startsWith(q));
    const has = all.filter((o) => !o.toLowerCase().startsWith(q) && o.toLowerCase().includes(q));
    const found = [...starts, ...has].slice(0, 8);
    if (!found.length || (found.length === 1 && found[0]!.toLowerCase() === q)) return close();
    shown = found;
    active = -1;
    ul.replaceChildren(
      ...found.map((o, i) =>
        h('li', { role: 'presentation' },
          h('button', {
            type: 'button', id: `${listId}-${i}`, role: 'option', class: 'c-cb-opt', tabindex: '-1', 'aria-selected': 'false', text: o,
            onpointerdown: (ev: Event) => ev.preventDefault(),
            onmousedown: (ev: Event) => ev.preventDefault(),
            onclick: () => pick(o),
          }))),
    );
    ul.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  input.addEventListener('input', refresh);
  input.addEventListener('focus', refresh);
  input.addEventListener('blur', () => window.setTimeout(close, 0));
  input.addEventListener('keydown', (ev) => {
    if (ul.hidden || !shown.length) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      active = (active + (ev.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      paintActive();
    } else if (ev.key === 'Enter' && active >= 0) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      pick(shown[active]!);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close();
    }
  });
  return wrap;
}
let comboSeq = 0;
const orgTitles = (m: Model): string[] => [...m.entities.values()].filter((x) => x.kind === 'organization' && !x.is_ghost).map((x) => x.title).sort((a, b) => a.localeCompare(b));

/** Mobile keyboard breathing room: while an editable field in #main has focus, the tab bar steps aside (CSS: body.c-editing). */
const isEditableInMain = (el: EventTarget | null): el is HTMLElement => el instanceof HTMLElement && !!el.closest('#main') && (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(el.type)));
/** Re-derive body.c-editing from the real focus: a re-render detaches the focused input without firing focusout. */
function syncEditing(): void {
  document.body.classList.toggle('c-editing', isEditableInMain(document.activeElement));
}
{
  document.addEventListener('focusin', (ev) => {
    if (!isEditableInMain(ev.target)) return;
    document.body.classList.add('c-editing');
    if (ev.target instanceof HTMLInputElement) ev.target.scrollIntoView?.({ block: 'nearest' });
  });
  document.addEventListener('focusout', () => {
    window.setTimeout(syncEditing, 150);
  });
}

// ------------------------------------------------------------------ state
type CardMode = 'edit' | 'log' | 'departments' | 'contexts' | 'phone';
type SharedProfile = Extract<ReturnType<typeof parseLinkedInShare>, { ok: true }>;
type View = { name: 'today' } | { name: 'people' } | { name: 'settings' } | { name: 'share'; parsed: SharedProfile; match: string | null } | { name: 'new'; prefill: NewContactPrefill } | { name: 'card'; id: string; mode?: CardMode } | { name: 'link'; from: string | null; back: 'graph' | 'app' };
/** Touch kind to preselect in the log form (set after launching a call, message or email). */
let logKind: string | null = null;
let model: Model | null = null;
let view: View = { name: 'today' };
const history: View[] = [];
let query = '';
type Segment = 'person' | 'organization' | 'projects' | 'interests' | 'other';
let kindFilter: Segment = 'person';
/** C21-6: "Enrichment milestones" (opt-in, on by default). In memory, with best-effort storage (a sandboxed srcdoc frame may refuse it). */
const MILESTONES_KEY = 'contacts.milestones';
let milestonesOn = ((): boolean => {
  try {
    return localStorage.getItem(MILESTONES_KEY) !== 'false';
  } catch {
    return true;
  }
})();
function setMilestones(on: boolean): void {
  milestonesOn = on;
  try {
    localStorage.setItem(MILESTONES_KEY, String(on));
  } catch {
    /* in-memory only */
  }
}
/** The "Follow the trail" hop shown once after a link, prior organization or interest was added. */
let trailFor: string | null = null;
/** People › Select (0.7.0): entity ids picked for a bulk cadence change; null when not selecting. */
let selecting: Set<string> | null = null;
let cadenceFilter = 'any';
let loadState: LoadState = { phase: 'loading', done: 0, total: 0 };
let watch: Watch | null = null;
/** Last records from the mirror: local writes are applied here at once so the card updates instantly. */
let lastRaw: Raw | null = null;
let backWanted = false;
/** Network lens (PRD §2.2): All · Work · Professional · Personal, or one context. In memory for the session. */
let lens: Lens = ALL_LENS;

/** A toast; with an action (Undo) it stays 8 s and does not dismiss while it has focus or the pointer (D03 E.2). */
function toast(text: string, kind: 'ok' | 'error' = 'ok', action?: { label: string; run: () => void }): void {
  const t = $('toast');
  const timer = toast as unknown as { timer?: number; wired?: boolean; ms?: number };
  timer.ms = action ? 8000 : 4000;
  const arm = () => {
    clearTimeout(timer.timer);
    timer.timer = window.setTimeout(() => (t.hidden = true), timer.ms);
  };
  if (!timer.wired) {
    timer.wired = true;
    for (const ev of ['focusin', 'mouseenter']) t.addEventListener(ev, () => clearTimeout(timer.timer));
    for (const ev of ['focusout', 'mouseleave']) t.addEventListener(ev, arm);
  }
  if (action) {
    t.replaceChildren(document.createTextNode(text), h('button', { type: 'button', class: 'c-toast-btn', onclick: () => ((t.hidden = true), action.run()) }, action.label));
  } else t.textContent = text;
  t.dataset.kind = kind;
  t.hidden = false;
  arm();
}
/** Polite announcement through the shared status region. */
function say(text: string): void {
  $('status').textContent = text;
}

function go(next: View, push = true): void {
  if (push && !(view.name === next.name && view.name !== 'card')) history.push(view);
  if (!(next.name === 'card' && view.name === 'card' && next.id === view.id)) graphReturn = null;
  if (!(next.name === 'card' && next.id === trailFor)) trailFor = null;
  view = next;
  render(true);
}
function back(): void {
  const ret = view.name === 'card' ? graphReturn : null;
  graphReturn = null;
  view = history.pop() ?? { name: 'today' };
  render(true);
  if (ret && model) openGraph(ret); // "Open card" from the graph: Back returns to the same selection
}

/*
 * Deep links from Supra's Today screen (`superapp://contacts/person/<id>` → route `/person/<id>`):
 * open that person's card. The id may be the person record's id or its entity id. A route that
 * arrives before the vault has loaded waits until it can be resolved.
 */
let pendingRoute: string | null = null;
/** Calendar attendee matched by name (0.7.0): the card offers to add this address. */
let pendingAddEmail: { id: string; email: string } | null = null;
function entityForRoute(route: string): string | null {
  const r = parsePersonRoute(route);
  if (!r || !model) return null;
  const id = r.id;
  if (model.entities.has(id)) return id;
  for (const p of model.personByEntity.values()) if (p.id === id) return p.entity;
  return null;
}
function openRoute(route: string): boolean {
  // 0.4.3: `/new?name=…&email=…` from Supra's calendar event sheet; an existing email opens that card.
  const prefill = parseNewRoute(route);
  if (prefill && model) {
    history.length = 0;
    history.push({ name: 'today' });
    const existing = entityWithEmail(model, prefill.email);
    view = existing ? { name: 'card', id: existing } : { name: 'new', prefill };
    render(true);
    if (existing) toast(`${model.entities.get(existing)?.title ?? 'This person'} is already in Contacts.`);
    return true;
  }
  const id = entityForRoute(route);
  if (!id) return false;
  const addEmail = parsePersonRoute(route)?.addEmail ?? '';
  pendingAddEmail = addEmail && addEmailWrite(model!, id, addEmail) ? { id, email: addEmail } : null;
  history.length = 0;
  history.push({ name: 'today' });
  view = { name: 'card', id };
  render(true);
  return true;
}

// ------------------------------------------------------------------ pieces
const HEALTH: Record<Health, { icon: string; label: (r: ReachOut) => string }> = {
  overdue: { icon: '●', label: (r) => `Overdue ${-r.days!}d` },
  due: { icon: '●', label: () => 'Due today' },
  soon: { icon: '◐', label: (r) => `Due in ${r.days}d` },
  ok: { icon: '○', label: (r) => `Due ${r.due}` },
  none: { icon: '–', label: () => 'No schedule' },
};
const healthChip = (r: ReachOut) => h('span', { class: `c-health c-${r.health}`, 'data-health': r.health }, h('span', { 'aria-hidden': 'true', text: HEALTH[r.health].icon }), ` ${HEALTH[r.health].label(r)}`);

// ------------------------------------------------------------------ health flag, circle and seniority badges (P2-5 S1, D03 A.1)
type Shape = ['circle' | 'path', Record<string, string>];
const SVG_NS = 'http://www.w3.org/2000/svg';
/** 16 px inline SVG glyph: the shape carries the meaning, so it is hidden from assistive tech (the word is the name). */
function glyph(shapes: Shape[], extra: Record<string, string> = {}): SVGSVGElement {
  const s = document.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 16 16', width: '16', height: '16', 'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', ...extra })) s.setAttribute(k, v);
  for (const [tag, attrs] of shapes) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    s.append(n);
  }
  return s;
}
const SOLID = { fill: 'currentColor' };
const GLYPH: Record<string, () => SVGSVGElement> = {
  strong: () => glyph([['circle', { cx: '8', cy: '8', r: '5.5', ...SOLID }]]),
  cooling: () => glyph([['circle', { cx: '8', cy: '8', r: '5.5' }], ['path', { d: 'M8 2.5a5.5 5.5 0 0 1 0 11z', ...SOLID }]]),
  'at-risk': () => glyph([['path', { d: 'M8 2 14.5 13.5h-13z' }], ['path', { d: 'M8 6.5v3.2' }], ['circle', { cx: '8', cy: '11.6', r: '.7', ...SOLID }]]),
  unscheduled: () => glyph([['circle', { cx: '8', cy: '8', r: '5.5', 'stroke-dasharray': '2 2' }]]),
  inner: () => glyph([['circle', { cx: '8', cy: '8', r: '6' }], ['circle', { cx: '8', cy: '8', r: '3', ...SOLID }]]),
  acolyte: () => glyph([['path', { d: 'M8 1.5 9.8 6.2 14.5 8 9.8 9.8 8 14.5 6.2 9.8 1.5 8 6.2 6.2z', ...SOLID }]]),
  active: () => glyph([['circle', { cx: '8', cy: '8', r: '6' }], ['path', { d: 'M5 8h6M8.5 5.5 11 8l-2.5 2.5' }]]),
  warm: () => glyph([['circle', { cx: '8', cy: '8', r: '5' }]]),
  network: () => glyph([['circle', { cx: '3.5', cy: '8', r: '1.4', ...SOLID }], ['circle', { cx: '8', cy: '8', r: '1.4', ...SOLID }], ['circle', { cx: '12.5', cy: '8', r: '1.4', ...SOLID }]]),
  dormant: () => glyph([['path', { d: 'M11 2.5a6 6 0 1 0 2.5 8A5 5 0 0 1 11 2.5z' }]]),
  executive: () => glyph([['path', { d: 'M3 11.5 8 5l5 6.5z', ...SOLID }]]),
  check: () => glyph([['path', { d: 'M3 8.5 6.5 12 13 4.5', 'stroke-width': '2' }]]),
  sparkle: () => glyph([['path', { d: 'M8 1.5 9.8 6.2 14.5 8 9.8 9.8 8 14.5 6.2 9.8 1.5 8 6.2 6.2z', ...SOLID }]]),
  external: () => glyph([['path', { d: 'M9 2.5h4.5V7M13.5 2.5 7.5 8.5M12 9.5v3.5H3V4h3.5' }]]),
};
const CIRCLE_NAME: Record<Circle, string> = {
  inner: 'Circle: Inner, close contact',
  acolyte: 'Circle: Acolyte, trusted contact, six month rhythm',
  active: 'Circle: Active',
  warm: 'Circle: Warm',
  network: 'Circle: Network',
  dormant: 'Circle: Dormant',
};

/** Health flag: glyph + word, never colour alone. Dormant people show none (exempt from decay pressure). */
function healthFlag(hm: HealthModel, full = false): HTMLElement | null {
  if (hm.state === 'dormant') return null;
  return h('span', { class: `c-hflag c-hflag-${hm.state}`, 'data-state': hm.state }, h('span', { class: `c-g-${hm.state}` }, GLYPH[hm.state]!()), hm.label + (full ? ` · ${hm.detail}` : ''));
}
function circlePill(c: Circle, labelled: boolean): HTMLElement {
  return h('span', { class: `c-pill c-pill-${c}`, role: labelled ? 'img' : null, 'aria-label': labelled ? CIRCLE_NAME[c] : null }, GLYPH[c]!(), CIRCLE_LABEL[c]);
}
function execPill(level: string): HTMLElement {
  return h('span', { class: 'c-pill c-pill-exec', 'data-testid': 'exec-badge' }, GLYPH.executive!(), level);
}

/** A person's row: one button, three lines (name + health, role · org, badges + recency), one full accessible name. */
function personRow(m: Model, e: Entity, sub: string, extra?: string): HTMLLIElement {
  const r = m.reach.get(e.id);
  const hm = r ? healthModel(r, m.today) : null;
  const circle = circleOf(e);
  const level = executiveBadge(e);
  const rec = formatRecency(r?.lastTouch ?? null, m.today);
  // The row's accessible name is its visible text (name, health word, role, badges, recency): WCAG 2.5.3
  // (label in name) fails when an aria-label rewords what is on screen, so none is set.
  const flag = hm ? healthFlag(hm) : null;
  const badges = h('span', { class: 'c-badges' }, circle && (circle === 'inner' || circle === 'acolyte' || circle === 'dormant') ? circlePill(circle, false) : null, level ? execPill(level) : null);
  return h(
    'li',
    null,
    h(
      'button',
      { type: 'button', class: 'c-row c-prow', 'data-entity': e.id, onclick: () => go({ name: 'card', id: e.id }) },
      h('span', { class: 'c-line1' }, h('span', { class: 'c-row-title', text: e.title }), flag),
      sub ? h('span', { class: 'c-row-sub', text: sub }) : null,
      extra ? h('span', { class: 'c-row-sub', text: extra }) : null,
      h('span', { class: 'c-line3' }, badges, h('span', { class: 'c-when', text: rec.text })),
    ),
  );
}

function cardButton(e: Entity, sub: string, extra?: Node | null): HTMLLIElement {
  return h(
    'li',
    null,
    h('button', { type: 'button', class: 'c-row', 'data-entity': e.id, onclick: () => go({ name: 'card', id: e.id }) }, h('span', { class: 'c-row-title', text: e.title }), sub ? h('span', { class: 'c-row-sub', text: sub }) : null, extra ?? null),
  );
}

function heading(text: string): HTMLHeadingElement {
  return h('h2', { id: 'view-heading', tabindex: '-1', text });
}

function banner(m: Model): HTMLElement | null {
  if (m.cutover || m.entities.size === 0) return null;
  return h('p', { class: 'c-banner', role: 'note', 'data-testid': 'precutover' }, 'The vault has not been cut over yet. The next push from the vault replaces edits made here (runbook: Supra---Contacts docs/runbook-migration.md).');
}

// ------------------------------------------------------------------ screens
function renderToday(m: Model): Node[] {
  const due = dueList(m).filter((r) => inLens(m, r.entity, lens));
  const overdue = due.filter((r) => r.health === 'overdue').length;
  const out: Node[] = [heading('Today')];
  const lc = lensControl(m);
  if (lc) out.push(lc);
  const b = banner(m);
  if (b) out.push(b);
  if (loadState.phase === 'error' && m.entities.size === 0) {
    out.push(
      h('p', { class: 'c-error', role: 'alert', 'data-testid': 'load-error', text: `Couldn't load your contacts from this phone (${loadState.message}).` }),
      h('button', { type: 'button', class: 'c-primary', onclick: () => watch?.reloadAll() }, 'Retry'),
    );
    return out;
  }
  if (loadState.phase === 'loading' && m.entities.size === 0) {
    const n = loadState.total ? ` (${loadState.done} of ${loadState.total})` : '';
    out.push(h('p', { class: 'c-empty', role: 'status', 'data-testid': 'loading', text: `Loading your contacts${n}…` }));
    return out;
  }
  if (m.entities.size === 0) {
    out.push(
      h('p', { class: 'c-empty', 'data-testid': 'empty-import', text: 'No contacts on this phone yet.' }),
      h('p', { class: 'c-sub', text: 'Right after a vault push, the first download from your server can take a few minutes; this screen fills in by itself. Keep Supra open, and check the sync status on the launcher.' }),
    );
    return out;
  }
  out.push(h('p', { class: 'c-summary', 'data-testid': 'today-summary', text: `${due.length} due this week (${overdue} overdue)` }));
  if (due.length === 0) {
    const n = nextScheduled(m);
    out.push(h('p', { class: 'c-empty', text: n ? `Nobody is due. Next: ${n.person.display_name} on ${n.due}.` : 'Nobody is due. Set a cadence on a card to start a schedule.' }));
  } else {
    out.push(
      h(
        'ul',
        { class: 'c-list', 'data-testid': 'due-list' },
        ...due.map((r) => cardButton(r.entity, [r.org, r.lastTouch ? `last touch ${r.lastTouch}` : 'never touched'].filter(Boolean).join(' · '), healthChip(r))),
      ),
    );
  }
  const quiet = quietLine(m, { dismissed: dismissedToday(m), include: (e) => inLens(m, e, lens) });
  out.push(...quietSection(m, quiet));
  out.push(...quickUpdatesSection(m, [...quiet.map((r) => r.entity.id), ...due.map((r) => r.entity.id)]));
  const dates = upcomingDates(m, 30).filter((d) => { const e = m.entities.get(d.entityId); return !!e && (e.kind !== 'person' || inLens(m, e, lens)); });
  out.push(h('h3', { text: 'Dates (next 30 days)' }));
  if (dates.length === 0) out.push(h('p', { class: 'c-empty', text: 'No birthdays or anniversaries in the next 30 days.' }));
  else
    out.push(
      h(
        'ul',
        { class: 'c-list', 'data-testid': 'dates-list' },
        ...dates.map((d) => {
          const e = m.entities.get(d.entityId)!;
          const when = d.days === 0 ? 'today' : d.days === 1 ? 'tomorrow' : `in ${d.days}d (${d.on})`;
          return cardButton(e, `${d.label}${d.years ? ` (${d.years})` : ''} · ${when}`);
        }),
      ),
    );
  out.push(...milestonesCard(m));
  return out;
}

const CADENCE_FILTERS: [string, string][] = [['any', 'Every cadence'], ['unset', 'No cadence set'], ...CADENCE_PRESETS.map(([d, l]): [string, string] => [String(d), d ? l : 'Off']), ['custom', 'Custom']];
/** Which cadence filter a person falls under: Off, a preset's days, custom or unset. */
function cadenceKey(m: Model, eid: string): string {
  const p = m.personByEntity.get(eid);
  if (p?.no_reach_out) return '0';
  const d = p?.cadence_days ?? 0;
  if (!d) return 'unset';
  return CADENCE_PRESETS.some(([x]) => x === d) ? String(d) : 'custom';
}
function selectRow(m: Model, e: Entity, sub: string, onChange: () => void): HTMLLIElement {
  const sel = selecting!;
  const box = h('input', { type: 'checkbox', checked: sel.has(e.id), 'data-entity': e.id });
  box.addEventListener('change', () => {
    if (box.checked) sel.add(e.id);
    else sel.delete(e.id);
    onChange();
  });
  const p = m.personByEntity.get(e.id);
  const cad = p?.no_reach_out ? 'Off' : p?.cadence_days ? cadenceLabel(p.cadence_days) : 'no cadence';
  return h('li', null, h('label', { class: 'c-row c-check-row' }, box, h('span', { class: 'c-row-title', text: e.title }), h('span', { class: 'c-row-sub', text: [sub, cad].filter(Boolean).join(' · ') })));
}
/** Write one cadence to many people with progress on the button. One write at a time: shells before 2026-12-04 lost writes made side by side. */
async function bulkCadence(m: Model, ids: string[], days: number, btn: HTMLButtonElement | null): Promise<boolean> {
  const patches = bulkCadencePatches(m, ids, days);
  const label = days ? cadenceLabel(days) : 'Off';
  if (!patches.length) {
    toast(`Everyone selected is already ${label}.`);
    return true;
  }
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.c-bulk button, [data-testid="all-off"]')];
  buttons.forEach((b) => (b.disabled = true));
  const done: { id: string; patch: Record<string, unknown> }[] = [];
  let failed = 0;
  const queue = patches.slice();
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        await sa.data.update(COLLECTIONS.people, next.id, next.patch);
        done.push(next);
      } catch {
        failed++;
      }
      if (btn) btn.textContent = `${done.length + failed} / ${patches.length}…`;
    }
  };
  await worker();
  applyLocal({ people: done });
  if (selecting) selecting.clear();
  toast(failed ? `${done.length} set to ${label}; ${failed} couldn't be saved. Try again for the rest.` : `${done.length} ${done.length === 1 ? 'person' : 'people'} set to ${label}.`, failed ? 'error' : 'ok');
  render(false);
  return !failed;
}

// ------------------------------------------------------------------ Rolodex A–Z rail (C21-5)
let railCleanup: (() => void) | null = null;
function releaseRail(): void {
  railCleanup?.();
  railCleanup = null;
}

/**
 * Sticky right-edge index rail. Tap or slide a finger down it: the page follows at once (instant, so
 * `prefers-reduced-motion` needs no special case) and a preview pill names the letter. Lifting the
 * finger leaves the list where it is. Plain scrolling moves the highlighted letter (IntersectionObserver).
 * Each letter is also a real button, so the keyboard works without the pointer code.
 */
function mountRail(rail: HTMLElement, order: string[]): void {
  releaseRail();
  const headingOf = (l: string) => document.getElementById(`letter-${l}`);
  const pill = h('div', { class: 'c-rail-pill', 'aria-hidden': 'true', hidden: true, 'data-testid': 'rail-pill' });
  let current = '';
  const paint = (l: string) => {
    if (l === current) return;
    current = l;
    for (const b of buttons) b.setAttribute('aria-current', String(b.dataset.letter === l));
  };
  const jump = (l: string, focus: boolean) => {
    const t = headingOf(l);
    if (!t) return;
    t.scrollIntoView({ block: 'start' });
    paint(l);
    if (focus) t.focus({ preventScroll: true });
  };
  const buttons = order.map((l) =>
    h('button', { type: 'button', class: 'c-rail-btn', 'data-letter': l, 'aria-label': `Jump to ${l === '#' ? 'other' : l}`, 'aria-current': 'false', onclick: (ev: Event) => { if ((ev as MouseEvent).detail === 0) jump(l, true); } }, l),
  );
  rail.replaceChildren(...buttons, pill);

  const letterAt = (y: number): string => {
    const r = rail.getBoundingClientRect();
    const i = Math.floor(((y - r.top) / Math.max(1, r.height)) * order.length);
    return order[Math.min(order.length - 1, Math.max(0, i))]!;
  };
  let scrubbing = false;
  let shown = '';
  const scrub = (y: number) => {
    const l = letterAt(y);
    if (l === shown) return;
    shown = l;
    pill.textContent = l === '#' ? '#' : l;
    pill.hidden = false;
    jump(l, false);
  };
  const end = (ev: PointerEvent) => {
    if (!scrubbing) return;
    scrubbing = false;
    pill.hidden = true;
    try {
      rail.releasePointerCapture(ev.pointerId);
    } catch {
      /* capture already gone */
    }
    if (shown) headingOf(shown)?.focus({ preventScroll: true }); // lift = stay put: no scroll, just keyboard position
    shown = '';
  };
  rail.onpointerdown = (ev: PointerEvent) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    ev.preventDefault();
    scrubbing = true;
    shown = '';
    try {
      rail.setPointerCapture(ev.pointerId);
    } catch {
      /* synthetic pointers cannot be captured */
    }
    scrub(ev.clientY);
  };
  rail.onpointermove = (ev: PointerEvent) => {
    if (scrubbing) scrub(ev.clientY);
  };
  rail.onpointerup = end;
  rail.onpointercancel = end;

  let io: IntersectionObserver | null = null;
  const sync = () => {
    if (scrubbing) return;
    let cur = order[0]!;
    for (const l of order) {
      const t = headingOf(l);
      if (t && t.getBoundingClientRect().top <= 150) cur = l;
      else break;
    }
    paint(cur);
  };
  const raf = requestAnimationFrame(() => {
    if (!rail.isConnected || typeof IntersectionObserver === 'undefined') return;
    io = new IntersectionObserver(sync, { rootMargin: '-140px 0px 0px 0px', threshold: [0, 1] });
    for (const l of order) {
      const t = headingOf(l);
      if (t) io.observe(t);
    }
    sync();
  });
  railCleanup = () => {
    cancelAnimationFrame(raf);
    io?.disconnect();
  };
}

// ------------------------------------------------------------------ Interests section (C21-4)
/** Roster of each interest plus "Interesting / Potential Connections". */
function interestsView(m: Model, q: string): Node[] {
  const needle = normalizeInterest(q);
  const roster = interestsRoster(m).filter((r) => !needle || r.interest.includes(needle));
  const out: Node[] = [h('h3', { text: 'Roster' })];
  if (!roster.length) {
    out.push(h('p', { class: 'c-empty', 'data-testid': 'interests-empty', text: needle ? `No interest matches “${q.trim()}”.` : 'No interests yet. Add some on a person’s card.' }));
    return out;
  }
  out.push(
    h('ul', { class: 'c-list', 'data-testid': 'interest-roster' },
      ...roster.map((r) =>
        h('li', null,
          h('details', { class: 'c-more', 'data-interest': r.interest },
            h('summary', { text: `${r.interest} · ${r.people.length}` }),
            h('ul', { class: 'c-list' }, ...r.people.map((e) => cardButton(e, subtitle(m, e)))))))),
  );
  out.push(h('h3', { text: 'Interesting / Potential Connections' }));
  const seen = new Set<string>();
  const pairs: { a: Entity; b: Entity; reason: string; interest: string }[] = [];
  for (const r of roster) {
    if (r.people.length < 2) continue;
    for (const c of interestConnections(m, r.interest, 5)) {
      const key = [c.a.id, c.b.id].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ ...c, interest: r.interest });
    }
  }
  if (!pairs.length) {
    out.push(h('p', { class: 'c-empty', 'data-testid': 'connections-empty', text: 'No potential connections yet. They appear when two people who share an interest are not linked.' }));
    return out;
  }
  out.push(
    h('ul', { class: 'c-list', 'data-testid': 'interest-connections' },
      ...pairs.slice(0, 20).map((c) =>
        h('li', null,
          h('div', { class: 'c-pair-card', 'data-testid': 'connection' },
            h('strong', { text: `${c.a.title} ↔ ${c.b.title}` }),
            h('span', { class: 'c-row-sub', text: c.reason }),
            h('div', { class: 'c-actions' },
              h('button', { type: 'button', 'aria-label': `Open card: ${c.a.title}`, onclick: () => go({ name: 'card', id: c.a.id }) }, 'Open card'),
              h('button', { type: 'button', 'aria-label': `Open card: ${c.b.title}`, onclick: () => go({ name: 'card', id: c.b.id }) }, 'Open card'),
              h('button', { type: 'button', class: 'c-primary', 'aria-label': `Log intro: ${c.a.title} and ${c.b.title}`, onclick: (ev: Event) => void logIntro(c.a, c.b, c.interest, ev.currentTarget as HTMLButtonElement) }, 'Log intro')))))),
  );
  return out;
}

/** An introduction between two people: one timeline entry on each and a `knows` link, so the pair leaves the list. Undo reverses it. */
async function logIntro(a: Entity, b: Entity, interest: string, btn: HTMLButtonElement): Promise<void> {
  btn.disabled = true;
  const made: MergeWrite[] = [];
  try {
    const today = localToday();
    const summary = `Intro: ${a.title} and ${b.title} (both into ${interest})`.slice(0, 5000);
    for (const e of [a, b]) {
      const rec = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.interactions, { entity: e.id, occurred_on: today, kind: 'Intro', summary, source: 'contacts-app' })).record;
      applyLocal({ interaction: rec });
      made.push({ op: 'delete', collection: COLLECTIONS.interactions, id: String(rec.id) });
    }
    const edge = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.edges, { source: a.id, target: b.id, relation: 'knows', origin: 'body', field: 'supra-app' })).record;
    applyLocal({ newEdge: edge });
    made.push({ op: 'delete', collection: COLLECTIONS.edges, id: String(edge.id) });
    trailFor = a.id;
    toast(`Intro logged for ${a.title} and ${b.title}.`, 'ok', { label: 'Undo', run: () => void runWrites(made.slice().reverse()).then(() => render(false)).catch(() => toast("Couldn't undo.", 'error')) });
    render(false);
  } catch (err) {
    btn.disabled = false;
    toast(`Couldn't log the intro (${err instanceof BridgeError ? err.code : 'UNKNOWN'}).`, 'error');
  }
}

// ------------------------------------------------------------------ prior organizations, interests, trail (C21-2, C21-4, C21-6)
const idList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Save `prior_orgs` and keep the person's `worked_at` links in step. Undo restores both. */
async function changePriorOrgs(id: string, next: string[], change: { add?: string; remove?: string }): Promise<void> {
  const live = model;
  const p = live?.personByEntity.get(id);
  if (!live || !p) return;
  const was = idList(p.prior_orgs);
  const undo: MergeWrite[] = [{ op: 'update', collection: COLLECTIONS.people, id: p.id, data: { prior_orgs: was } }];
  try {
    await sa.data.update(COLLECTIONS.people, p.id, { prior_orgs: next });
    applyLocal({ person: { id: p.id, patch: { prior_orgs: next } } });
    const edges = (live.out.get(id) ?? []).filter((x) => x.relation === 'worked_at');
    if (change.add && !edges.some((x) => x.target === change.add)) {
      const rec = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.edges, { source: id, target: change.add, relation: 'worked_at', origin: 'body', field: 'supra-app' })).record;
      applyLocal({ newEdge: rec });
      undo.unshift({ op: 'delete', collection: COLLECTIONS.edges, id: String(rec.id) });
    }
    const gone = change.remove ? edges.find((x) => x.target === change.remove && x.field === 'supra-app') : undefined;
    if (gone) {
      await runWrites([{ op: 'delete', collection: COLLECTIONS.edges, id: gone.id }]);
      undo.unshift({ op: 'create', collection: COLLECTIONS.edges, id: gone.id, data: recData(gone) });
    }
    if (change.add) trailFor = id;
    toast(change.add ? 'Prior organization added.' : 'Prior organization removed.', 'ok', { label: 'Undo', run: () => void runWrites(undo).then(() => render(false)).catch(() => toast("Couldn't undo.", 'error')) });
    render(false);
  } catch (err) {
    toast(`Couldn't save (${err instanceof BridgeError ? err.code : 'UNKNOWN'}). Try again.`, 'error');
  }
}

async function changeInterests(id: string, next: string[], added: boolean): Promise<void> {
  const p = model?.personByEntity.get(id);
  if (!p) return;
  const was = idList(p.interests);
  try {
    await sa.data.update(COLLECTIONS.people, p.id, { interests: next });
    applyLocal({ person: { id: p.id, patch: { interests: next } } });
    if (added) trailFor = id;
    toast(added ? 'Interest added.' : 'Interest removed.', 'ok', { label: 'Undo', run: () => void runWrites([{ op: 'update', collection: COLLECTIONS.people, id: p.id, data: { interests: was } }]).then(() => render(false)).catch(() => toast("Couldn't undo.", 'error')) });
    render(false);
  } catch (err) {
    toast(`Couldn't save (${err instanceof BridgeError ? err.code : 'UNKNOWN'}). Try again.`, 'error');
  }
}

/** A chip row (each chip removable) plus an input with autocomplete and an Add button. */
function chipEditor(opts: { label: string; testid: string; items: { key: string; text: string }[]; options: () => string[]; placeholder: string; removeLabel: (t: string) => string; onAdd: (typed: string) => boolean | Promise<boolean>; onRemove: (key: string) => void }): HTMLElement {
  const chips = h('div', { class: 'c-ichips', role: 'group', 'aria-label': opts.label, 'data-testid': `${opts.testid}-chips` },
    ...opts.items.map((it) => h('span', { class: 'c-ichip', 'data-key': it.key }, it.text, h('button', { type: 'button', 'aria-label': opts.removeLabel(it.text), onclick: () => opts.onRemove(it.key) }, '×'))));
  const input = h('input', { class: 'c-dc', 'aria-label': `Add: ${opts.label}`, maxLength: 200, autocomplete: 'off', placeholder: opts.placeholder, 'data-testid': `${opts.testid}-input` });
  const add = async () => {
    const t = input.value.trim();
    if (!t) return;
    if (await opts.onAdd(t)) input.value = '';
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !input.hasAttribute('aria-activedescendant')) {
      ev.preventDefault();
      void add();
    }
  });
  const out = h('div', { class: 'c-sf c-sf-wide', 'data-testid': opts.testid },
    h('span', { class: 'c-sf-pre', text: opts.label }),
    chips,
    h('div', { class: 'c-phone-search' }, input, h('button', { type: 'button', 'data-testid': `${opts.testid}-add`, 'aria-label': `Add to ${opts.label}`, onclick: () => void add() }, 'Add')));
  attachCombobox(input, opts.options);
  return out;
}

/** Editable prior organizations: right under Current organization on a Person card (C21-2). */
function priorOrgsPicker(m: Model, id: string): HTMLElement {
  const p = m.personByEntity.get(id)!;
  const cur = idList(p.prior_orgs).filter((o) => m.entities.get(o)?.kind === 'organization');
  return chipEditor({
    label: 'Prior organizations',
    testid: 'prior-org',
    items: cur.map((o) => ({ key: o, text: m.entities.get(o)!.title })),
    options: () => orgTitles(model ?? m),
    placeholder: 'Add a former organization',
    removeLabel: (t) => `Remove ${t} from prior organizations`,
    onAdd: async (typed) => {
      const live = model ?? m;
      const want = typed.toLowerCase();
      const org = [...live.entities.values()].find((x) => x.kind === 'organization' && !x.is_ghost && x.title.trim().toLowerCase() === want);
      const now = idList(live.personByEntity.get(id)?.prior_orgs);
      if (!org) {
        toast('Pick an organization that is already in Contacts. Add new ones with “+ Add” on People.', 'error');
        return false;
      }
      if (now.includes(org.id)) {
        toast(`${org.title} is already a prior organization.`, 'error');
        return false;
      }
      await changePriorOrgs(id, [...now, org.id], { add: org.id });
      return true;
    },
    onRemove: (key) => void changePriorOrgs(id, idList(model?.personByEntity.get(id)?.prior_orgs).filter((o) => o !== key), { remove: key }),
  });
}

/** Interest chips with autocomplete from every interest already in use. */
function interestsEditor(m: Model, id: string): HTMLElement {
  const p = m.personByEntity.get(id)!;
  const cur = [...new Set(idList(p.interests).map(normalizeInterest).filter(Boolean))];
  const known = interestsRoster(m).map((r) => r.interest);
  return h('div', { class: 'c-sf c-sf-wide' },
    chipEditor({
      label: 'Interests',
      testid: 'interest',
      items: cur.map((t) => ({ key: t, text: t })),
      options: () => known,
      placeholder: 'e.g. trail running',
      removeLabel: (t) => `Remove interest ${t}`,
      onAdd: async (typed) => {
        const t = normalizeInterest(typed);
        if (!t) return false;
        const now = [...new Set(idList(model?.personByEntity.get(id)?.interests).map(normalizeInterest).filter(Boolean))];
        if (now.includes(t)) {
          toast(`${t} is already listed.`, 'error');
          return false;
        }
        await changeInterests(id, [...now, t], true);
        return true;
      },
      onRemove: (key) => void changeInterests(id, idList(model?.personByEntity.get(id)?.interests).map(normalizeInterest).filter((t) => t && t !== key), false),
    }));
}

/** "Follow the trail": one calm next hop, shown only while Enrichment milestones is on. */
function trailNotice(m: Model, id: string): HTMLElement | null {
  if (!milestonesOn || trailFor !== id) return null;
  const s = nextTrailSuggestion(m, id);
  if (!s) return null;
  const act = () => {
    const focus = (sel: string) => document.querySelector<HTMLElement>(sel)?.focus();
    if (/add 1 interest/.test(s)) focus('[data-testid="interest-input"]');
    else if (/prior organization/.test(s)) focus('[data-testid="prior-org-input"]');
    else if (/current organization/.test(s)) focus('.c-strip input[aria-label="Organization"]');
    else go({ name: 'link', from: id, back: 'app' });
  };
  return h('div', { class: 'c-trail', 'data-testid': 'trail' }, h('span', { text: s }), h('button', { type: 'button', 'data-testid': 'trail-follow', onclick: act }, 'Follow the trail'));
}

/** Calm progress card for Today and Settings (null when the setting is off). */
function milestonesCard(m: Model): Node[] {
  if (!milestonesOn) return [];
  const list = enrichmentAchievements(m);
  return [
    h('h3', { text: 'Milestones' }),
    h('div', { class: 'c-ms', 'data-testid': 'milestones' },
      h('ul', null, ...list.map((a) => h('li', { 'data-key': a.key, title: a.hint },
        h('span', { text: a.label }),
        h('span', { class: a.done ? 'c-done' : 'c-ms-n', text: a.done ? 'Done' : `${a.count} / ${a.target}` }))))),
  ];
}

// ------------------------------------------------------------------ Contacts 0.10.0 (SA-2026-007 §16)
/** Run a model plan through the bridge, in order; local records follow. Returns the writes that undo it (newest first). A failure undoes what was done and rethrows. */
async function runPlan(ws: PlanWrite[]): Promise<MergeWrite[]> {
  const undo: MergeWrite[] = [];
  const done: MergeWrite[] = [];
  try {
    for (const w of ws) {
      if (w.op === 'create') {
        const rec = (await sa.data.create<Record<string, unknown>>(w.collection, w.data)).record;
        const rid = String(rec.id);
        done.push({ op: 'create', collection: w.collection, id: rid, data: { ...w.data, ...recData(rec) } });
        undo.unshift({ op: 'delete', collection: w.collection, id: rid });
      } else if (w.op === 'update') {
        await sa.data.update(w.collection, w.id, w.data);
        done.push({ op: 'update', collection: w.collection, id: w.id, data: w.data });
        undo.unshift({ op: 'update', collection: w.collection, id: w.id, data: w.undo });
      } else {
        await sa.data.delete(w.collection, w.id);
        done.push({ op: 'delete', collection: w.collection, id: w.id });
        // A fresh id: once the delete has reached the server, re-creating the old id is refused (409).
        undo.unshift({ op: 'create', collection: w.collection, id: newRecordId(), data: w.restore });
      }
    }
  } catch (err) {
    applyWritesLocal(done);
    await runWrites(undo, true, true);
    throw err;
  }
  applyWritesLocal(done);
  return undo;
}
const codeOf = (err: unknown) => (err instanceof BridgeError ? err.code : 'UNKNOWN');
const undoAction = (undo: MergeWrite[]) => ({ label: 'Undo', run: () => void runWrites(undo).then(() => render(false)).catch(() => toast("Couldn't undo.", 'error')) });
/** After a re-render, put focus on the first of `selectors` that exists (the next row, else the section heading). */
function refocus(...selectors: string[]): void {
  for (const sel of selectors) {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) {
      el.focus();
      return;
    }
  }
}

// ---- Today: stale and at risk (§16.1). A daily seeded pick; swipe or "Not today" hides one until tomorrow.
const swiped = new WeakSet<HTMLElement>();
/**
 * Horizontal swipe on a row (touch, pen or mouse drag). Vertical movement scrolls as usual (touch-action: pan-y).
 * Past a third of the row (or 120 px) it calls `onSwipe`; a shorter drag springs back. The "Not today" button
 * and Delete on the row do the same, so nothing needs a gesture (WCAG 2.5.1).
 */
function attachSwipe(row: HTMLElement, onSwipe: () => void): void {
  let x0 = 0;
  let y0 = 0;
  let dx = 0;
  let pid: number | null = null;
  let dragging = false;
  const reset = () => {
    row.style.transform = '';
    row.style.opacity = '';
    row.classList.remove('c-dragging');
  };
  row.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    pid = ev.pointerId;
    x0 = ev.clientX;
    y0 = ev.clientY;
    dx = 0;
    dragging = false;
  });
  row.addEventListener('pointermove', (ev) => {
    if (pid !== ev.pointerId) return;
    const mx = ev.clientX - x0;
    const my = ev.clientY - y0;
    if (!dragging) {
      if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) {
        pid = null; // a scroll, not a swipe
        return;
      }
      if (Math.abs(mx) < 12) return;
      dragging = true;
      row.classList.add('c-dragging');
      try {
        row.setPointerCapture(ev.pointerId);
      } catch {
        /* not capturable: the drag still works while the pointer stays on the row */
      }
    }
    dx = mx;
    row.style.transform = `translateX(${dx}px)`;
    row.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / Math.max(1, row.offsetWidth)));
  });
  const end = (ev: PointerEvent, cancelled: boolean) => {
    if (pid !== ev.pointerId) return;
    pid = null;
    if (!dragging) return;
    dragging = false;
    swiped.add(row); // the click that ends a drag must not open the card
    window.setTimeout(() => swiped.delete(row), 0);
    if (!cancelled && Math.abs(dx) >= Math.min(120, row.offsetWidth / 3)) onSwipe();
    else reset();
  };
  row.addEventListener('pointerup', (ev) => end(ev, false));
  row.addEventListener('pointercancel', (ev) => end(ev, true));
}

function quietSection(m: Model, rows: QuietRow[]): Node[] {
  if (!rows.length) return [];
  return [
    h('h3', { id: 'quiet-h', tabindex: '-1', text: 'Stale and at risk' }),
    h('p', { class: 'c-sub', id: 'quiet-help', text: 'A few people to check on, picked for today. Swipe one aside or tap Not today to hide it until tomorrow.' }),
    h('ul', { class: 'c-list', 'data-testid': 'quiet-list', 'aria-labelledby': 'quiet-h' }, ...rows.map((r, i) => quietRow(m, r, i))),
  ];
}

function quietRow(m: Model, r: QuietRow, index: number): HTMLLIElement {
  const e = r.entity;
  const sub = [r.reach.person.job_title, r.reach.org].filter(Boolean).join(' · ');
  const hide = () => void dismissQuiet(e, index);
  const open = h(
    'button',
    {
      type: 'button', class: 'c-row c-prow c-swipe-row', 'data-entity': e.id, 'aria-describedby': 'quiet-help',
      onclick: () => {
        if (!swiped.has(open)) go({ name: 'card', id: e.id });
      },
      onkeydown: (ev: KeyboardEvent) => {
        if (ev.key === 'Delete') {
          ev.preventDefault();
          hide();
        }
      },
    },
    h('span', { class: 'c-line1' }, h('span', { class: 'c-row-title', text: e.title }), h('span', { class: `c-hflag c-hflag-${r.kind === 'at-risk' ? 'at-risk' : 'unscheduled'}` }, h('span', { class: `c-g-${r.kind === 'at-risk' ? 'at-risk' : 'unscheduled'}` }, GLYPH[r.kind === 'at-risk' ? 'at-risk' : 'unscheduled']!()), r.kind === 'at-risk' ? 'At risk' : 'Stale')),
    h('span', { class: 'c-row-sub', text: r.reason.replace(/^(At risk|Stale) · /, '') }),
    sub ? h('span', { class: 'c-row-sub', text: sub }) : null,
  );
  attachSwipe(open, hide);
  return h('li', { class: 'c-swipe', 'data-entity': e.id }, open, h('button', { type: 'button', class: 'c-swipe-hide', 'data-testid': 'quiet-hide', 'aria-label': `Not today: ${e.title}`, onclick: hide }, 'Not today'));
}

async function dismissQuiet(e: Entity, index: number): Promise<void> {
  const m = model;
  if (!m) return;
  try {
    const undo = await runPlan(planDismissToday(m, e.id, new Date().toISOString()));
    render(false);
    refocus(`[data-testid="quiet-list"] li:nth-child(${index + 1}) .c-swipe-row`, `[data-testid="quiet-list"] li:last-child .c-swipe-row`, '#quiet-h', '#view-heading');
    toast(`${e.title} is hidden until tomorrow.`, 'ok', undo.length ? undoAction(undo) : undefined);
  } catch (err) {
    render(false);
    toast(`Couldn't hide ${e.title} (${codeOf(err)}).`, 'error');
  }
}

// ---- Today: quick updates (§16.2). One tap adds a suggestion; Dismiss hides it for good.
function quickUpdatesSection(m: Model, first: string[]): Node[] {
  const list = quickUpdates(m, { first, people: 3, perPerson: 3, include: (e) => inLens(m, e, lens) });
  if (!list.length) return [];
  return [
    h('h3', { id: 'qu-h', tabindex: '-1', text: 'Quick updates' }),
    h('p', { class: 'c-sub', text: 'Organizations and people suggested from their notes, touches and organizations. Add takes one tap.' }),
    h('div', { 'data-testid': 'quick-updates' }, ...list.map(({ entity, suggestions }) => {
      const hid = `qu-${entity.id}`;
      return h('section', { class: 'c-qu', 'aria-labelledby': hid, 'data-entity': entity.id },
        h('h4', { class: 'c-qu-h', id: hid }, h('button', { type: 'button', class: 'c-link', onclick: () => go({ name: 'card', id: entity.id }) }, entity.title)),
        h('ul', { class: 'c-qu-list' }, ...suggestions.map((s) => h('li', { class: 'c-qu-item', 'data-key': s.key },
          h('span', { class: 'c-qu-label', text: s.label }),
          h('span', { class: 'c-row-sub', text: s.why }),
          h('span', { class: 'c-qu-acts' },
            h('button', { type: 'button', class: 'c-primary', 'data-testid': 'qu-add', 'aria-label': `Add: ${s.label}, for ${entity.title}`, onclick: (ev: Event) => void decideSuggestion(s, true, ev.currentTarget as HTMLButtonElement) }, 'Add'),
            h('button', { type: 'button', 'data-testid': 'qu-dismiss', 'aria-label': `Dismiss: ${s.label}, for ${entity.title}`, onclick: (ev: Event) => void decideSuggestion(s, false, ev.currentTarget as HTMLButtonElement) }, 'Dismiss'))))));
    })),
  ];
}

async function decideSuggestion(s: Suggestion, accept: boolean, btn: HTMLButtonElement): Promise<void> {
  const m = model;
  if (!m || btn.disabled) return;
  const now = new Date().toISOString();
  let writes: PlanWrite[];
  let done = 'Suggestion dismissed.';
  if (accept) {
    const plan = planAcceptSuggestion(m, s, now);
    if (!plan.ok) {
      toast(plan.error, 'error');
      return;
    }
    writes = plan.writes;
    done = plan.done;
  } else writes = planDismissSuggestion(m, s, now);
  const adds = [...document.querySelectorAll<HTMLElement>('[data-testid="quick-updates"] .c-qu-item')];
  const at = Math.max(0, adds.findIndex((x) => x.contains(btn)));
  btn.disabled = true;
  try {
    const undo = await runPlan(writes);
    if (accept && s.kind !== 'org-fact' && s.kind !== 'connect') trailFor = s.personId;
    render(false);
    const next = document.querySelectorAll<HTMLElement>('[data-testid="quick-updates"] [data-testid="qu-add"]');
    (next[Math.min(at, next.length - 1)] ?? document.getElementById('qu-h') ?? document.getElementById('view-heading'))?.focus();
    toast(done, 'ok', undo.length ? undoAction(undo) : undefined);
  } catch (err) {
    btn.disabled = false;
    toast(`Couldn't save (${codeOf(err)}). Nothing changed.`, 'error');
  }
}

// ---- Card: more than one current organization (§16.3)
/** Other current organizations (works_at links), under the main Org field. The main one stays `current_org`. */
function otherOrgsPicker(m: Model, id: string): HTMLElement {
  const p = m.personByEntity.get(id)!;
  const others = currentOrgIds(m, id).filter((o) => o !== p.current_org);
  const change = async (plan: ReturnType<typeof planAddCurrentOrg>, focusSel: string): Promise<boolean> => {
    if (!plan.ok) {
      toast(plan.error, 'error');
      return false;
    }
    try {
      const undo = await runPlan(plan.writes);
      render(false);
      refocus(focusSel); // a button, never the input: focusing it would reopen the keyboard and hide the tabs (0.9.1)
      toast(plan.done, 'ok', undo.length ? undoAction(undo) : undefined);
      return true;
    } catch (err) {
      toast(`Couldn't save (${codeOf(err)}). Try again.`, 'error');
      return false;
    }
  };
  return chipEditor({
    label: 'Also works at',
    testid: 'other-org',
    items: others.map((o) => ({ key: o, text: m.entities.get(o)!.title })),
    options: () => orgTitles(model ?? m),
    placeholder: 'Add another current organization',
    removeLabel: (t) => `Remove ${t} from current organizations`,
    onAdd: async (typed) => {
      const live = model ?? m;
      const org = findOrgByName(live, typed);
      if (!org) {
        toast('Pick an organization that is already in Contacts. Add new ones with “+ Add” on People.', 'error');
        return false;
      }
      return change(planAddCurrentOrg(live, id, org), '[data-testid="other-org-add"]');
    },
    onRemove: (key) => void change(planRemoveCurrentOrg(model ?? m, id, key), '[data-testid="other-org-add"]'),
  });
}
const findOrgByName = (m: Model, typed: string): string | null => {
  const want = typed.trim().toLowerCase();
  return [...m.entities.values()].find((x) => (x.kind === 'organization' || x.kind === 'group') && !x.is_ghost && x.title.trim().toLowerCase() === want)?.id ?? null;
};

// ---- Card: one-tap logging (§16.4)
/** The touch just logged with one tap, so its optional note box shows under the Log buttons. */
let quickNote: { entityId: string; interactionId: string; kind: string } | null = null;

function quickLogSection(m: Model, id: string): HTMLElement {
  const name = m.personByEntity.get(id)?.display_name ?? m.entities.get(id)?.title ?? 'this person';
  const section = h('section', { class: 'c-qlog', 'aria-labelledby': 'qlog-h', 'data-testid': 'quick-log' },
    h('h3', { id: 'qlog-h', text: 'Log' }),
    h('div', { class: 'c-chips', role: 'group', 'aria-label': `Log a touch with ${name} now` },
      ...QUICK_LOG_KINDS.map((k) => h('button', { type: 'button', class: 'c-chip', 'data-kind': k, onclick: (ev: Event) => void quickLog(id, k, ev.currentTarget as HTMLButtonElement) }, h('span', { class: 'c-sr', text: 'Log ' }), k))));
  if (quickNote?.entityId === id) {
    const qn = quickNote;
    const ta = h('textarea', { id: 'qlog-note', class: 'c-dc', rows: 2, maxLength: 5000, 'data-testid': 'quick-note' });
    const save = async () => {
      const note = quickLogNote(ta.value);
      if (!note) {
        quickNote = null;
        render(false);
        refocus(`[data-testid="quick-log"] [data-kind="${qn.kind}"]`);
        return;
      }
      try {
        await runWrites([{ op: 'update', collection: COLLECTIONS.interactions, id: qn.interactionId, data: note }]);
        quickNote = null;
        render(false);
        refocus(`[data-testid="quick-log"] [data-kind="${qn.kind}"]`);
        toast('Note added.');
      } catch (err) {
        toast(`Couldn't save the note (${codeOf(err)}). Your text is kept.`, 'error');
      }
    };
    section.append(h('div', { class: 'c-field c-qlog-note' },
      h('label', { for: 'qlog-note', class: 'c-label', text: `Add a note to this ${qn.kind.toLowerCase()} (optional)` }),
      ta,
      h('div', { class: 'c-actions' },
        h('button', { type: 'button', 'data-testid': 'quick-note-save', onclick: () => void save() }, 'Save note'),
        h('button', { type: 'button', onclick: () => ((quickNote = null), render(false), refocus(`[data-testid="quick-log"] [data-kind="${qn.kind}"]`)) }, 'No note'))));
  }
  return section;
}

async function quickLog(id: string, kind: string, btn: HTMLButtonElement): Promise<void> {
  const m = model;
  if (!m || btn.disabled) return;
  const p = m.personByEntity.get(id);
  const plan = quickLogPlan(id, p, m.today, kind);
  if (!plan.ok) {
    toast(plan.error, 'error');
    return;
  }
  const writes: PlanWrite[] = [{ op: 'create', collection: COLLECTIONS.interactions, data: plan.interaction }];
  if (p && plan.personPatch && plan.personUndo) writes.push({ op: 'update', collection: COLLECTIONS.people, id: p.id, data: plan.personPatch, undo: plan.personUndo });
  btn.disabled = true;
  try {
    const undo = await runPlan(writes);
    const created = undo.find((w) => w.op === 'delete' && w.collection === COLLECTIONS.interactions);
    quickNote = created ? { entityId: id, interactionId: created.id, kind } : null;
    render(false);
    refocus(`[data-testid="quick-log"] [data-kind="${kind}"]`);
    toast(`${kind} logged for today.`, 'ok', {
      label: 'Undo',
      run: () => void runWrites(undo).then(() => {
        if (quickNote?.interactionId === created?.id) quickNote = null;
        render(false);
      }).catch(() => toast("Couldn't undo.", 'error')),
    });
  } catch (err) {
    btn.disabled = false;
    toast(`Couldn't log it (${codeOf(err)}). Nothing changed.`, 'error');
  }
}

// ------------------------------------------------------------------ LinkedIn share-in (C21-7, T-95b)
let pendingShare: string | null = null;

/** Shared text arrives from Android's share sheet: validate it, then open the confirmation or the creation card. */
function openShare(text: string): boolean {
  const parsed = parseLinkedInShare(text);
  if (!parsed.ok) {
    toast(`${parsed.reason}. Share a linkedin.com/in/… or /company/… link to add it.`, 'error');
    return false;
  }
  const match = model ? matchLinkedInShare(model, parsed)?.entityId ?? null : null;
  history.length = 0;
  history.push({ name: 'today' });
  view = { name: 'share', parsed, match };
  render(true);
  return true;
}
function drainShare(): void {
  if (!pendingShare || loadState.phase !== 'ready' || graph) return;
  const t = pendingShare;
  pendingShare = null;
  openShare(t);
}

function linkedInPoint(entityId: string, url: string): Record<string, unknown> {
  return { entity: entityId, channel: 'linkedin', value: url, value_norm: url, is_primary: false, is_valid: true, source: 'contacts-app' };
}

function renderShare(m: Model, parsed: SharedProfile, matchId: string | null): Node[] {
  const isPerson = parsed.kind === 'person';
  const existing = matchId ? m.entities.get(matchId) : undefined;
  const cancel = h('button', { type: 'button', onclick: () => back() }, 'Cancel');
  const urlLine = h('p', { class: 'c-sub', 'data-testid': 'share-url', text: parsed.url });
  if (existing) {
    const has = (m.points.get(existing.id) ?? []).some((c) => c.channel === 'linkedin' && parseLinkedInShare(c.value_norm || c.value).ok && (parseLinkedInShare(c.value_norm || c.value) as SharedProfile).slug.toLowerCase() === parsed.slug.toLowerCase());
    const form = h('form', { class: 'c-form', 'data-testid': 'share-form', 'aria-label': `Add LinkedIn to ${existing.title}` },
      h('p', { class: 'c-label', text: has ? `${existing.title} already has this LinkedIn.` : `Add this LinkedIn to ${existing.title}?` }), urlLine,
      h('div', { class: 'c-actions' }, has ? null : h('button', { type: 'submit', class: 'c-primary' }, 'Add LinkedIn'), h('button', { type: 'button', onclick: () => go({ name: 'card', id: existing.id }, false) }, 'Open card'), cancel));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      void write(form, async () => {
        applyLocal({ newPoint: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.points, linkedInPoint(existing.id, parsed.url))).record });
      }, 'LinkedIn added.').then((ok) => {
        if (!ok) return;
        go({ name: 'card', id: existing.id }, false);
        trailFor = existing.id;
        render(false);
      });
    });
    return [h('button', { type: 'button', class: 'c-back', onclick: () => back() }, '← Back'), heading(`Add LinkedIn to ${existing.title}`), form];
  }
  // Unmatched: a pre-filled creation card; org / prior org / interest are optional extras.
  const name = h('input', { name: 'name', maxLength: 200, autocomplete: 'off', value: parsed.inferredName });
  const org = isPerson ? h('input', { name: 'org', maxLength: 200, autocomplete: 'off', placeholder: 'Optional' }) : null;
  const prior = isPerson ? h('input', { name: 'prior', maxLength: 200, autocomplete: 'off', placeholder: 'Optional' }) : null;
  const interest = isPerson ? h('input', { name: 'interest', maxLength: 60, autocomplete: 'off', placeholder: 'Optional' }) : null;
  const form = h('form', { class: 'c-form', 'data-testid': 'share-new-form', 'aria-label': isPerson ? 'New contact from LinkedIn' : 'New organization from LinkedIn' },
    field('s-name', 'Name', name), urlLine,
    org ? field('s-org', 'Current organization (optional)', org) : null,
    prior ? field('s-prior', 'Prior organization (optional)', prior) : null,
    interest ? field('s-interest', 'Interest (optional)', interest) : null,
    h('div', { class: 'c-actions' }, h('button', { type: 'submit', class: 'c-primary' }, 'Save'), cancel));
  for (const inp of [org, prior]) if (inp) attachCombobox(inp, () => orgTitles(model ?? m));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const title = name.value.trim().replace(/\s+/g, ' ').slice(0, 200);
    if (!title) return toast('Enter a name.', 'error');
    const live = model ?? m;
    const find = (v: string) => {
      const k = v.trim().toLowerCase();
      return k ? [...live.entities.values()].find((x) => x.kind === 'organization' && !x.is_ghost && x.title.trim().toLowerCase() === k) : undefined;
    };
    const curOrg = org ? find(org.value) : undefined;
    const priorOrg = prior ? find(prior.value) : undefined;
    const tag = interest ? normalizeInterest(interest.value) : '';
    let entityId = '';
    void write(form, async () => {
      const ent = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.entities, { kind: parsed.kind, kind_source: 'default', title, title_key: title.toLowerCase() })).record;
      entityId = String(ent.id);
      applyLocal({ newEntity: ent });
      if (isPerson) {
        const person = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.people, { entity: entityId, display_name: title, ...(curOrg ? { current_org: curOrg.id } : {}), ...(priorOrg ? { prior_orgs: [priorOrg.id] } : {}), ...(tag ? { interests: [tag] } : {}) })).record;
        applyLocal({ newPerson: person });
        if (priorOrg) applyLocal({ newEdge: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.edges, { source: entityId, target: priorOrg.id, relation: 'worked_at', origin: 'body', field: 'supra-app' })).record });
      } else {
        applyLocal({ newOrg: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.organizations, { entity: entityId, name: title })).record });
      }
      applyLocal({ newPoint: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.points, linkedInPoint(entityId, parsed.url))).record });
    }, isPerson ? 'Contact added.' : 'Organization added.').then((ok) => {
      if (!ok) return;
      go({ name: 'card', id: entityId }, false);
      trailFor = entityId;
      render(false);
    });
  });
  queueMicrotask(() => name.focus());
  return [h('button', { type: 'button', class: 'c-back', onclick: () => back() }, '← Back'), heading(isPerson ? 'New Contact from LinkedIn' : 'New Organization from LinkedIn'), form];
}

function renderPeople(m: Model, focusSearch: boolean): Node[] {
  const KINDS: Record<Segment, string[] | undefined> = { person: ['person'], organization: ['organization'], projects: ['project', 'event'], interests: [], other: ['role', 'group', 'note'] };
  const kinds = KINDS[kindFilter];
  releaseRail();
  const input = h('input', { id: 'search', type: 'search', value: query, placeholder: 'Name, org, title, email…', autocomplete: 'off', 'aria-describedby': 'result-count' });
  const results = h('div', { 'data-testid': 'search-results' });
  const count = h('p', { id: 'result-count', class: 'c-summary', 'aria-live': 'polite' });
  const letters = h('nav', { class: 'c-rail', 'aria-label': 'Jump to letter', 'data-testid': 'letters' });
  const letterOf = (t: string) => {
    const c = t.normalize('NFKD').replace(/[̀-ͯ]/g, '').charAt(0).toUpperCase();
    return /[A-Z]/.test(c) ? c : '#';
  };
  const cleanupData = selecting ? null : { dup: findDuplicatePairs(m), names: findUnreadableNames(m), missing: findMissingDetails(m), orphan: findOrphanedOrgs(m) };
  const fill = () => {
    if (cleanupData && cleanup) {
      results.replaceChildren(cleanupList(m, cleanup, cleanupData, count));
      letters.replaceChildren();
      letters.hidden = true;
      return;
    }
    const t0 = performance.now();
    if (kindFilter === 'interests' && !selecting) {
      shownIds = [];
      results.replaceChildren(...interestsView(m, query));
      letters.replaceChildren();
      letters.hidden = true;
      count.textContent = '';
      return;
    }
    // No cap: browsing shows everyone (with an A–Z rail); a search shows every match, best first.
    const hits = search(m, query, { kinds: selecting ? ['person'] : kinds, limit: Number.MAX_SAFE_INTEGER }).filter((x) => inLens(m, x.entity, lens) && (!selecting || cadenceFilter === 'any' || cadenceKey(m, x.entity.id) === cadenceFilter));
    shownIds = hits.map((x) => x.entity.id);
    const row = (x: (typeof hits)[number]) => (selecting ? selectRow(m, x.entity, x.subtitle, paintBar) : x.entity.kind === 'person' ? personRow(m, x.entity, x.subtitle) : cardButton(x.entity, x.subtitle));
    if (query.trim()) {
      results.replaceChildren(h('ul', { class: 'c-list' }, ...hits.map(row)));
      letters.replaceChildren();
      letters.hidden = true;
    } else if (kindFilter === 'projects' && !selecting) {
      // C21-3: Projects & Events, grouped cleanly into Projects and Events.
      const sections: [string, string][] = [['project', 'Projects'], ['event', 'Events']];
      results.replaceChildren(
        ...sections.flatMap(([k, label]) => {
          const part = hits.filter((x) => x.entity.kind === k);
          return part.length ? [h('h3', { class: 'c-group-h', text: `${label} (${part.length})`, 'data-testid': `group-${k}` }), h('ul', { class: 'c-list' }, ...part.map(row))] : [];
        }),
      );
      letters.replaceChildren();
      letters.hidden = true;
    } else {
      const groups = new Map<string, typeof hits>();
      for (const x of hits) {
        const l = letterOf(x.entity.title);
        groups.set(l, [...(groups.get(l) ?? []), x]);
      }
      const order = [...groups.keys()].sort((a, b) => (a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b)));
      results.replaceChildren(
        ...order.flatMap((l) => [
          h('h3', { class: 'c-letter', id: `letter-${l}`, tabindex: '-1', text: l }),
          h('ul', { class: 'c-list' }, ...groups.get(l)!.map(row)),
        ]),
      );
      mountRail(letters, order);
      letters.hidden = order.length < 2;
    }
    count.textContent = hits.length ? `${hits.length} ${hits.length === 1 ? 'result' : 'results'}` : query ? `No one matches “${query}”.` : 'Nothing here yet.';
    count.dataset.ms = String(Math.round(performance.now() - t0));
  };
  input.addEventListener('input', () => {
    query = input.value;
    fill();
    syncRailPadding();
  });
  let shownIds: string[] = [];
  const bar = h('div', { class: 'c-bulk', 'data-testid': 'bulk-bar', role: 'region', 'aria-label': 'Change cadence' });
  const paintBar = () => {
    if (!selecting) return bar.replaceChildren();
    const sel = selecting;
    const n = sel.size;
    const chips = h('div', { class: 'c-chips', role: 'group', 'aria-label': 'Set cadence for the selected people' },
      ...CADENCE_PRESETS.map(([days, label]) => h('button', { type: 'button', class: 'c-chip', disabled: !n, onclick: (ev: Event) => void bulkCadence(m, [...sel], days, ev.currentTarget as HTMLButtonElement) }, label)));
    bar.replaceChildren(
      h('div', { class: 'c-bulk-top' },
        h('strong', { text: `${n} selected` }),
        h('button', { type: 'button', class: 'c-link', onclick: () => { shownIds.forEach((id) => sel.add(id)); fill(); paintBar(); } }, `Select all ${shownIds.length}`),
        n ? h('button', { type: 'button', class: 'c-link', onclick: () => { sel.clear(); fill(); paintBar(); } }, 'Clear') : null),
      chips,
    );
  };
  const n = (k: Segment) => {
    if (k === 'interests') return interestsRoster(m).length;
    const ks = KINDS[k];
    let c = 0;
    for (const e of m.entities.values()) if (!ks || ks.includes(e.kind)) c++;
    return c;
  };
  const seg = (k: Segment, label: string) =>
    h('button', { type: 'button', class: 'c-seg-btn', 'aria-pressed': String(kindFilter === k), onclick: () => ((kindFilter = k), render(false)) }, h('span', { text: label }), h('span', { class: 'c-seg-n', text: String(n(k)) }));
  fill();
  if (focusSearch) queueMicrotask(() => input.focus());
  return [
    heading('People'),
    ...[lensControl(m)].filter((x): x is HTMLElement => !!x),
    h('div', { class: 'c-people-top' },
      h('label', { for: 'search', class: 'c-label c-sr', text: 'Search' }),
      input,
      selecting
        ? h('div', { class: 'c-select-top' },
            h('label', { for: 'cad-filter', class: 'c-label', text: 'Showing' }),
            h('select', { id: 'cad-filter', class: 'c-inline-select', 'data-testid': 'cadence-filter', onchange: (ev: Event) => { cadenceFilter = (ev.target as HTMLSelectElement).value; fill(); paintBar(); } },
              ...CADENCE_FILTERS.map(([v, l]) => h('option', { value: v, text: l, selected: v === cadenceFilter }))),
            h('button', { type: 'button', class: 'c-link', onclick: () => { selecting = null; render(false); } }, 'Done'))
        : h('div', { class: 'c-seg', role: 'group', 'aria-label': 'Show' }, seg('person', 'People'), seg('organization', 'Orgs'), seg('projects', 'Projects & Events'), seg('interests', 'Interests'), seg('other', 'Other')),
      cleanupData ? cleanupDisclosure(cleanupData) : null,
    ),
    letters,
    selecting ? null : h('div', { class: 'c-actions c-people-actions' },
      h('button', { type: 'button', 'data-testid': 'people-add', onclick: () => go({ name: 'link', from: null, back: 'app' }) }, '+ Add'),
      h('button', { type: 'button', 'data-testid': 'people-select', onclick: () => { selecting = new Set(); cadenceFilter = 'any'; render(false); } }, 'Select to change cadence')),
    count,
    results,
    (paintBar(), bar),
  ].filter((x): x is HTMLElement => !!x);
}

function dl(rows: [string, string | null | undefined][], testid?: string): HTMLElement | null {
  const items = rows.filter(([, v]) => v);
  if (!items.length) return null;
  return h('dl', { class: 'c-dl', 'data-testid': testid }, ...items.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v! })]));
}

function renderCard(m: Model, id: string, mode?: CardMode): Node[] {
  const e = m.entities.get(id);
  const backBtn = h('button', { type: 'button', class: 'c-back', 'aria-label': '← Back', onclick: back }, '←');
  if (!e) return [backBtn, heading('Not found'), h('p', { class: 'c-empty', text: 'This record is no longer in Contacts.' })];
  const p = m.personByEntity.get(id);
  const o = m.orgByEntity.get(id);
  const n = m.nodeByEntity.get(id);
  const r = m.reach.get(id);
  // P2-5 S2: people and organizations open as one editable document; the modes (log, edit…) keep their forms.
  const doc = !mode && (e.kind === 'person' || e.kind === 'organization') ? docCard(m, id) : null;
  const crm: Node[] = [];
  const out: Node[] = [h('div', { class: 'c-cardhead' }, backBtn, doc ? doc.title : heading(e.title)), ...(doc ? [doc.strip] : [])];
  if (doc && !mode) {
    const trail = trailNotice(m, id);
    if (trail) out.push(trail);
  }
  const level = e.kind === 'person' ? seniorityOf(e) : null;
  if (level && !executiveBadge(e)) out.push(h('span', { class: 'c-badge', 'data-testid': 'seniority', text: level }));
  const sub = subtitle(m, e);
  if (sub) out.push(h('p', { class: 'c-sub', text: sub }));
  const cv = cardView(m, id);
  if (cv.knownFrom.length && e.kind !== 'role') {
    out.push(
      h(
        'p',
        { class: 'c-fyi', 'data-testid': 'known-from' },
        'Known from: ',
        ...cv.knownFrom.flatMap((k, i) => [i ? ', ' : null, h('button', { type: 'button', class: 'c-link', onclick: () => go({ name: 'card', id: k.entity.id }) }, k.entity.title), k.when ? ` (${k.when})` : null]),
      ),
    );
  }
  if (r) {
    const hm = healthModel(r, m.today);
    const circle = circleOf(e);
    const exec = executiveBadge(e);
    const rec = formatRecency(r.lastTouch, m.today);
    out.push(
      h('div', { class: 'c-card-head', 'data-testid': 'card-health' },
        healthFlag(hm, true),
        circle ? circlePill(circle, true) : null,
        exec ? execPill(exec) : null,
        h('span', { class: 'c-when', 'aria-label': rec.sr, text: rec.text })),
      h('p', { class: 'c-sub', text: [cadenceNote(hm, r), HEALTH[r.health].label(r), r.lastTouch ? `Last touch ${r.lastTouch}` : 'Never touched'].filter(Boolean).join(' · ') }),
    );
  }
  if (doc) out.push(...doc.note);
  if (doc && e.kind === 'organization' && o) out.push(orgExtras(id));
  if (doc && e.kind === 'person') out.push(...(newsSinceTouchSection(m, id) ?? []));
  if (pendingAddEmail?.id === id && !mode) out.push(addEmailNotice(m, id, pendingAddEmail.email));
  if (e.kind === 'person' && !mode) out.push(...contextNotice(m, id));
  if (e.kind === 'person' && !mode) out.push(lifeContextChips(m, id));
  if (e.kind === 'person' && mode === 'contexts') out.push(contextsForm(m, id));
  if (e.kind === 'person' && mode === 'phone') out.push(phonePanel(m, e.title, id));

  const isPerson = e.kind === 'person';
  if (!mode) out.push(...reachBar(m, id));
  if (isPerson && !mode) {
    out.push(
      h(
        'div',
        { class: 'c-actions' },
        h('button', { type: 'button', class: 'c-primary', onclick: () => go({ name: 'card', id, mode: 'log' }, false) }, 'Log a touch'),
        p ? h('button', { type: 'button', onclick: () => go({ name: 'card', id, mode: 'edit' }, false) }, 'Edit') : null,
      ),
      quickLogSection(m, id),
    );
  }
  if (!mode && (isPerson || e.kind === 'organization')) out.push(h('div', { class: 'c-actions' }, h('button', { type: 'button', 'data-testid': 'merge-with', onclick: () => openMergePicker(m, id, null) }, 'Merge with…')));
  if (isPerson && !mode) out.push(cadenceControl(m, id));
  if (isPerson && mode === 'log') out.push(logForm(m, id));
  if (p && mode === 'edit') out.push(editForm(m, id));
  if (e.kind === 'organization' && mode === 'departments') out.push(departmentsForm(m, id));

  const points = (m.points.get(id) ?? []).slice().sort((a, b) => Number(!!b.is_primary) - Number(!!a.is_primary));
  const pointsOut: Node[] = doc ? crm : out;
  if (points.length) {
    pointsOut.push(h('h3', { text: 'Reach' }));
    pointsOut.push(
      h(
        'dl',
        { class: 'c-dl', 'data-testid': 'card-points' },
        ...points.flatMap((c) => [
          h('dt', { text: [c.channel.replace(/_/g, ' '), c.label, c.is_primary ? 'primary' : null].filter(Boolean).join(' · ') }),
          h('dd', { class: c.is_valid === false ? 'c-invalid' : undefined }, h('span', { class: 'c-select', text: c.value_norm || c.value }), c.is_valid === false ? ' (check this)' : null),
        ]),
      ),
    );
  } else if (p) out.push(h('p', { class: 'c-empty', text: 'No email or phone yet.' }));

  const details = dl(
    p
      ? [
          ['Location', p.location],
          ['Preferred channel', p.preferred_channel],
          ['Cadence', p.cadence_days ? `${cadenceLabel(p.cadence_days)} (every ${p.cadence_days} days)` : null],
          ['Next touch', p.next_touch],
          ['Met', [p.met_on, p.how_met].filter(Boolean).join(' · ')],
          ['Seniority', e.seniority],
          ['Relationship', e.relationship],
          ['Status', e.status],
        ]
      : o
        ? [
            ['Industry', o.industry],
            ['HQ', o.hq_location],
            ['Website', o.website],
            ['Domain', o.domain],
            ['Relationship', o.relationship_tier],
          ]
        : n
          ? [
              ['Type', n.node_type],
              ['Organization', n.org ? m.entities.get(n.org)?.title : null],
              ['From', n.start_date],
              ['To', n.end_date],
              ['On', n.occurred_on],
              ['About', n.description],
            ]
          : [],
    'card-details',
  );
  // Profile (0.7.0): the migrated YAML, field by field in its order, with live values.
  const profile = isPerson ? profileRows(m, id) : [];
  if (profile.length && !mode) out.push(h('h3', { text: 'Profile' }), dl(profile, 'card-profile')!);
  const shown = new Set(profile.map(([k]) => k));
  if (details) for (const dt of [...details.querySelectorAll('dt')]) if (shown.has(dt.textContent ?? '')) {
      dt.nextElementSibling?.remove();
      dt.remove();
    }
  out.push(h('h3', { text: 'Details' }), typeControl(m, id));
  if (details?.childElementCount) out.push(details);
  const extras = isPerson && Object.keys(frontmatterOf(e)).length ? [] : vaultAttributes(e);
  if (extras.length) out.push(h('h3', { text: 'More from the vault' }), dl(extras, 'vault-extras')!);
  if (!mode) out.push(h('div', { class: 'c-actions' }, h('button', { type: 'button', 'data-testid': 'add-linked', onclick: () => go({ name: 'link', from: id, back: 'app' }) }, '+ Add linked\u2026'), h('button', { type: 'button', onclick: () => openGraph(id) }, 'Show in graph')));

  out.push(...relationshipSections(m, id, !!p));
  const listed = m.mentions.filter((x) => x.entity === id || x.parent === id);
  if (listed.length) out.push(h('h3', { text: `Unlinked names (${listed.length})` }), h('p', { class: 'c-sub', text: listed.map((x) => x.text + (x.section ? ` (${x.section})` : '')).join(', ') }));

  const timeline = m.interactions.get(id) ?? [];
  if (timeline.length) {
    out.push(h('h3', { text: 'Timeline' }), h('ul', { class: 'c-timeline', 'data-testid': 'card-timeline' }, ...timeline.slice(0, 50).map((i) => h('li', null, h('strong', { text: i.occurred_on }), ` ${i.kind ?? ''}${i.summary ? `: ${i.summary}` : ''}`))));
  }
  if (doc) {
    const fm = Object.entries(frontmatterOf(e)).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n');
    const imp = lastRaw?.imports?.length ? lastRaw.imports[lastRaw.imports.length - 1] : null;
    if (fm) crm.push(h('h3', { text: 'Front matter' }), h('pre', { class: 'c-yaml', 'data-testid': 'card-yaml', text: fm }));
    if (imp) crm.push(h('h3', { text: 'Import' }), h('p', { class: 'c-sub', text: `Last import: ${imp.status}${imp.newest_note ? `, newest note ${imp.newest_note}` : ''}.` }));
    out.push(h('details', { class: 'c-more', 'data-testid': 'crm-details' }, h('summary', { text: 'CRM details' }), ...(crm.length ? crm : [h('p', { class: 'c-sub', text: 'Nothing else is stored for this record.' })])));
  }
  if (!doc && e.body && e.body.trim()) {
    const body = e.body.trim();
    const short = body.length > 1200;
    const pre = h('div', { class: 'c-notes', text: short ? `${body.slice(0, 1200)}…` : body });
    out.push(h('h3', { text: 'Notes' }), pre);
    if (short) {
      const more = h('button', { type: 'button', class: 'c-link' }, 'Show all');
      more.addEventListener('click', () => {
        pre.textContent = body;
        more.remove();
      });
      out.push(more);
    }
  }
  return out;
}

// ------------------------------------------------------------------ document-first card (P2-5 S2, P25-C5, T-94)
/** Flushes the open card's unsaved edits (set while a document card is on screen). */
let activeFlush: (() => Promise<void>) | null = null;
let docDirty = false;
/** True while a document card has unsaved text or the cursor is in one of its fields: a data refresh must not replace it. */
const docBusy = (): boolean => view.name === 'card' && !view.mode && (docDirty || !!document.activeElement?.classList.contains('c-dc'));

interface Draft {
  name: string; role: string; org: string; circle: string; level: string; every: string; industry: string; website: string; body: string;
}
const DRAFT_KEYS: (keyof Draft)[] = ['name', 'role', 'org', 'circle', 'level', 'every', 'industry', 'website', 'body'];

/** Write what changed in the document: structured fields, the note, and the `[[links]]` it now holds. Undo reverses it. */
async function saveDoc(id: string, d: Draft, was: Draft): Promise<{ structured: boolean; undo: (() => Promise<void>) | null; error?: string }> {
  const m = model!;
  const e = m.entities.get(id);
  if (!e) return { structured: false, undo: null, error: 'This record is no longer in Contacts.' };
  const p = m.personByEntity.get(id);
  const o = m.orgByEntity.get(id);
  const isPerson = e.kind === 'person';
  const changed = (k: keyof Draft) => d[k] !== was[k];
  const undoStack: MergeWrite[] = [];
  const prior = (rec: object, key: string, fallback: unknown) => ((rec as Record<string, unknown>)[key] ?? fallback);

  const levelKnown = isPerson && SENIORITY_OPTIONS.some(([v]) => v === d.level);
  const qr = planQuickEdit(m, id, { name: d.name, job_title: p ? d.role : '', organization: p ? d.org : '', seniority: levelKnown ? d.level : '', email: '', phone: '', location: p?.location ?? '', yaml: {}, newKey: '', newValue: '' });
  if (!qr.ok) return { structured: false, undo: null, error: Object.values(qr.errors)[0] ?? 'Check the highlighted field.' };
  const plan = qr.plan;
  const entityPatch: Record<string, unknown> = { ...(plan.entityPatch ?? {}) };
  if (!levelKnown) delete entityPatch.seniority; // an unlisted legacy level stays as it was
  if (isPerson && changed('circle')) entityPatch.relationship = (CIRCLES as readonly string[]).includes(d.circle) ? CIRCLE_LABEL[d.circle as Circle] : d.circle;
  const clean = sanitizeNoteText(d.body);
  if (changed('body')) entityPatch.body = clean;
  plan.entityPatch = Object.keys(entityPatch).length ? entityPatch : null;
  let structured = Object.keys(entityPatch).some((k) => k !== 'body');
  if (plan.entityPatch) undoStack.push({ op: 'update', collection: COLLECTIONS.entities, id, data: Object.fromEntries(Object.keys(entityPatch).map((k) => [k, prior(e, k, '')])) });

  const personPatch: Record<string, unknown> = { ...(plan.personPatch ?? {}) };
  if (p && changed('every') && d.every !== '') {
    const days = Number(d.every);
    Object.assign(personPatch, days === 0 ? { no_reach_out: true, cadence_days: 0, next_touch: '' } : { no_reach_out: false, cadence_days: days });
  }
  if (p && (Object.keys(personPatch).length || plan.newOrg)) {
    structured = true;
    const keys = [...new Set([...Object.keys(personPatch), ...(plan.newOrg ? ['current_org'] : [])])];
    undoStack.push({ op: 'update', collection: COLLECTIONS.people, id: p.id, data: Object.fromEntries(keys.map((k) => [k, prior(p, k, k === 'no_reach_out' ? false : k === 'cadence_days' ? 0 : '')])) });
  }
  if (p) await applyQuickPlan(m, id, p, plan, personPatch);
  else if (plan.entityPatch) {
    await sa.data.update(COLLECTIONS.entities, id, plan.entityPatch);
    applyLocal({ entity: { id, patch: plan.entityPatch } });
  }

  if (o && (changed('industry') || changed('website'))) {
    const patch: Record<string, unknown> = {};
    if (changed('industry')) patch.industry = d.industry.trim().slice(0, 200);
    if (changed('website')) patch.website = d.website.trim().slice(0, 300);
    await sa.data.update(COLLECTIONS.organizations, o.id, patch);
    applyLocal({ org: { id: o.id, patch } });
    undoStack.push({ op: 'update', collection: COLLECTIONS.organizations, id: o.id, data: Object.fromEntries(Object.keys(patch).map((k) => [k, prior(o, k, '')])) });
    structured = true;
  }

  if (changed('body')) {
    const wp = planWikilinkSync(m, id, clean);
    for (const s of wp.createStubs) {
      const ent = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.entities, { kind: s.kind, kind_source: 'default', title: s.title, title_key: s.title_key, is_ghost: s.is_ghost, ...(s.aliases ? { aliases: s.aliases } : {}) })).record;
      applyLocal({ newEntity: ent });
      undoStack.push({ op: 'delete', collection: COLLECTIONS.entities, id: String(ent.id) });
      const edge = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.edges, { source: id, target: String(ent.id), relation: 'mentions', origin: 'body', field: 'supra-app' })).record;
      applyLocal({ newEdge: edge });
      undoStack.push({ op: 'delete', collection: COLLECTIONS.edges, id: String(edge.id) });
      structured = true;
    }
    for (const a of wp.addEdges) {
      const edge = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.edges, { ...a, field: 'supra-app' })).record;
      applyLocal({ newEdge: edge });
      undoStack.push({ op: 'delete', collection: COLLECTIONS.edges, id: String(edge.id) });
      structured = true;
    }
    // C21-1: [[Person]] in an organization's note sets that person's organization when they have none (Undo reverses it).
    if (e.kind === 'organization') {
      for (const a of wp.addEdges) {
        const plan = planOrgMentionAssociation(model!, id, a.target);
        if (!plan.ok) continue;
        await sa.data.update(COLLECTIONS.people, plan.personId, plan.patch);
        applyLocal({ person: { id: plan.personId, patch: plan.patch } });
        undoStack.push({ op: 'update', collection: COLLECTIONS.people, id: plan.personId, data: plan.undo });
        structured = true;
      }
    }
    for (const edgeId of wp.removeEdgeIds) {
      const edge = (m.out.get(id) ?? []).find((x) => x.id === edgeId);
      if (!edge) continue;
      await runWrites([{ op: 'delete', collection: COLLECTIONS.edges, id: edgeId }]);
      undoStack.push({ op: 'create', collection: COLLECTIONS.edges, id: edgeId, data: recData(edge) });
      structured = true;
    }
  }
  const undo = undoStack.length ? async () => runWrites(undoStack.slice().reverse()) : null;
  return { structured, undo };
}

/** The open document: inline title, property strip, Markdown note with `[[` autocomplete, link chips, autosave. */
function docCard(m: Model, id: string): { title: HTMLElement; strip: HTMLElement; note: Node[] } {
  const e = m.entities.get(id)!;
  const p = m.personByEntity.get(id);
  const o = m.orgByEntity.get(id);
  const isPerson = e.kind === 'person';
  const sen0 = e.seniority ? e.seniority.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  const circle0 = circleOf(e) ?? (e.relationship ?? '');
  const every0 = p ? (p.no_reach_out ? '0' : p.cadence_days ? String(p.cadence_days) : '') : '';
  const ctl = <T extends HTMLElement>(c: T): T => (c.classList.add('c-dc'), c);
  const field2 = (prefix: string, c: HTMLElement) => h('div', { class: 'c-sf' }, h('span', { class: 'c-sf-pre', 'aria-hidden': 'true', text: prefix }), c);
  const select = (label: string, value: string, options: [string, string][]) => {
    const list = options.some(([v]) => v === value) ? options : [...options, [value, value] as [string, string]];
    return ctl(h('select', { class: 'c-inline-select', 'aria-label': label }, ...list.map(([v, l]) => h('option', { value: v, text: l, selected: v === value }))));
  };

  const nameIn = ctl(h('input', { class: 'c-title', 'aria-label': 'Name', value: e.title, maxLength: 200, autocomplete: 'off' }));
  const title = h('h2', { id: 'view-heading', tabindex: '-1', class: 'c-title-h' }, nameIn);
  const roleIn = p ? ctl(h('input', { 'aria-label': 'Role', value: p.job_title ?? '', maxLength: 200, autocomplete: 'off', placeholder: 'Role' })) : null;
  const orgIn = p ? ctl(h('input', { 'aria-label': 'Organization', value: p.current_org ? m.entities.get(p.current_org)?.title ?? '' : '', maxLength: 200, autocomplete: 'off', placeholder: 'Organization' })) : null;
  const circleSel = isPerson ? select('Circle', circle0, [['', '—'], ...CIRCLES.map((c): [string, string] => [c, CIRCLE_LABEL[c]])]) : null;
  const levelSel = isPerson ? select('Level', sen0, SENIORITY_OPTIONS.map(([v, l]): [string, string] => [v, l])) : null;
  const everySel = p ? select('Every', every0, [['', 'Not set'], ...CADENCE_PRESETS.map(([d, l]): [string, string] => [String(d), d ? l : 'Off'])]) : null;
  const industryIn = o ? ctl(h('input', { 'aria-label': 'Kind', value: o.industry ?? '', maxLength: 200, autocomplete: 'off', placeholder: 'Industry' })) : null;
  const websiteIn = o ? ctl(h('input', { 'aria-label': 'Website', value: o.website ?? '', maxLength: 300, autocomplete: 'off', inputMode: 'url', placeholder: 'Website' })) : null;
  const strip = h(
    'div',
    { class: 'c-strip', role: 'group', 'aria-label': 'Properties', 'data-testid': 'doc-strip' },
    roleIn ? field2('Role', roleIn) : null,
    orgIn ? field2('Org', orgIn) : null,
    p ? otherOrgsPicker(m, id) : null,
    p ? priorOrgsPicker(m, id) : null,
    circleSel || levelSel || everySel
      ? h('div', { class: 'c-sf-row3' },
          circleSel ? field2('Circle', circleSel) : null,
          levelSel ? field2('Level', levelSel) : null,
          everySel ? field2('Every', everySel) : null)
      : null,
    industryIn ? field2('Kind', industryIn) : null,
    websiteIn ? field2('Site', websiteIn) : null,
    p ? interestsEditor(m, id) : null,
  );

  const ta = ctl(h('textarea', {
    class: 'c-note', value: e.body ?? '', rows: 6, maxLength: 50000, spellcheck: true, role: 'combobox', 'aria-label': 'Note', 'aria-expanded': 'false', 'aria-controls': 'wl-list', 'aria-autocomplete': 'list',
    placeholder: 'Write a note. Type [[ to link a person, org, project or event.',
  }));
  const list = h('ul', { id: 'wl-list', class: 'c-wl', role: 'listbox', 'aria-label': 'Link suggestions', hidden: true });
  const chips = h('div', { class: 'c-chips c-wlchips', role: 'group', 'aria-label': 'Links in this note', 'data-testid': 'wl-chips' });
  const status = h('p', { class: 'c-sub c-doc-status', role: 'status', 'data-testid': 'doc-status' });
  const errBox = h('p', { class: 'c-error', hidden: true, 'data-testid': 'doc-error' });
  const saveBtn = h('button', { type: 'button', class: 'c-primary', 'data-testid': 'doc-save', disabled: true }, 'Saved');

  const read = (): Draft => ({
    name: nameIn.value, role: roleIn?.value ?? '', org: orgIn?.value ?? '', circle: circleSel?.value ?? '', level: levelSel?.value ?? '', every: everySel?.value ?? '',
    industry: industryIn?.value ?? '', website: websiteIn?.value ?? '', body: ta.value,
  });
  let base = read();
  const isDirty = () => DRAFT_KEYS.some((k) => read()[k] !== base[k]);
  let saving = false;
  let timer = 0;
  const paint = () => {
    const dirty = isDirty() || saving;
    if (activeFlush === flush) docDirty = dirty;
    saveBtn.disabled = !dirty;
    saveBtn.textContent = saving ? 'Saving…' : dirty ? 'Save' : 'Saved';
  };
  const grow = () => {
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight}px`;
  };
  const paintChips = () => {
    const wp = planWikilinkSync(model ?? m, id, ta.value);
    chips.replaceChildren(
      ...wp.resolved.map((r) => h('button', { type: 'button', class: 'c-chip c-wl-chip', 'aria-label': `Open ${r.name}`, onclick: () => go({ name: 'card', id: r.targetId }) }, `[[${r.name}]]`)),
      ...wp.unresolved.map((n) => h('span', { class: 'c-chip c-wl-new' }, `[[${n}]]`, h('small', { text: ' new: will be created on save' }))),
    );
    chips.hidden = !chips.childNodes.length;
  };

  async function flush(): Promise<void> {
    clearTimeout(timer);
    if (saving || !isDirty()) return;
    const d = read();
    saving = true;
    status.textContent = 'Saving…';
    errBox.hidden = true;
    paint();
    try {
      const res = await saveDoc(id, d, base);
      if (res.error) {
        errBox.replaceChildren(document.createTextNode(`${res.error} Your text is kept. `), h('button', { type: 'button', class: 'c-link', onclick: () => void flush() }, 'Retry'));
        errBox.hidden = false;
        status.textContent = '';
      } else {
        base = d;
        status.textContent = 'Saved';
        if (res.structured && res.undo) {
          const undo = res.undo;
          toast('Saved.', 'ok', { label: 'Undo', run: () => void undo().then(() => render(false)).catch(() => toast("Couldn't undo. Your text is kept.", 'error')) });
        }
        paintChips();
      }
    } catch (err) {
      const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
      errBox.replaceChildren(document.createTextNode(`Couldn't save (${code}). Your text is kept. `), h('button', { type: 'button', class: 'c-link', onclick: () => void flush() }, 'Retry'));
      errBox.hidden = false;
      status.textContent = '';
    } finally {
      saving = false;
      paint();
      if (isDirty() && errBox.hidden) schedule();
    }
  }
  function schedule(): void {
    clearTimeout(timer);
    timer = window.setTimeout(() => void flush(), 800);
  }
  const touched = () => {
    status.textContent = '';
    paint();
    schedule();
  };
  activeFlush = flush;
  saveBtn.addEventListener('click', () => void flush());
  for (const c of [nameIn, roleIn, industryIn, websiteIn]) c?.addEventListener('input', touched);
  if (orgIn) {
    // The company is committed on pick, Enter or leaving the field, never mid-typing (a half-typed "Co" must not become an org).
    orgIn.addEventListener('input', () => {
      status.textContent = '';
      paint();
    });
    orgIn.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !orgIn.hasAttribute('aria-activedescendant')) {
        ev.preventDefault();
        void flush();
      }
    });
    orgIn.addEventListener('blur', () => window.setTimeout(() => void flush(), 0));
    attachCombobox(orgIn, () => orgTitles(model ?? m), { onPick: () => (paint(), void flush()) });
  }
  for (const c of [circleSel, levelSel, everySel]) c?.addEventListener('change', touched);

  // ---- [[Wikilink]] autocomplete (D03 B.2): focus stays in the note; options are reached with aria-activedescendant.
  type Opt = { label: string; kind: string; create: boolean };
  let items: Opt[] = [];
  let active = 0;
  let start = -1;
  let announced = '';
  const wlClose = () => {
    start = -1;
    items = [];
    list.hidden = true;
    list.replaceChildren();
    ta.setAttribute('aria-expanded', 'false');
    ta.removeAttribute('aria-activedescendant');
  };
  const wlPaintActive = () => {
    [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    if (items.length) ta.setAttribute('aria-activedescendant', `wl-opt-${active}`);
    else ta.removeAttribute('aria-activedescendant');
  };
  const wlAccept = (i: number) => {
    const it = items[i];
    if (!it || start < 0) return;
    if (/[\]|]/.test(it.label)) {
      say("Name can't contain ] or |");
      return;
    }
    const caret = ta.selectionStart ?? ta.value.length;
    const after = ta.value.slice(caret);
    const tail = after.startsWith(']]') ? after.slice(2) : after;
    const head = ta.value.slice(0, start + 2);
    ta.value = `${head}${it.label}]]${tail}`;
    const pos = head.length + it.label.length + 2;
    ta.setSelectionRange(pos, pos);
    wlClose();
    grow();
    paintChips();
    touched();
  };
  const wlUpdate = () => {
    const caret = ta.selectionStart ?? 0;
    const before = ta.value.slice(0, caret);
    const i = before.lastIndexOf('[[');
    const q = i < 0 ? '' : before.slice(i + 2);
    if (i < 0 || /[\]\n|]/.test(q) || q.length > 60) return wlClose();
    start = i;
    const needle = q.trim().toLowerCase();
    const live = model ?? m;
    const found: [number, Entity][] = [];
    if (needle) {
      for (const x of live.entities.values()) {
        if (x.id === id) continue;
        const t = x.title.toLowerCase();
        if (t.startsWith(needle)) found.push([0, x]);
        else if (t.includes(needle)) found.push([1, x]);
      }
      found.sort((a, b) => a[0] - b[0] || a[1].title.localeCompare(b[1].title));
    }
    items = found.slice(0, 6).map(([, x]) => ({ label: x.title, kind: x.kind === 'organization' ? 'org' : x.kind, create: false }));
    const typed = q.trim().replace(/\s+/g, ' ');
    if (typed && !found.some(([, x]) => x.title.trim().toLowerCase() === typed.toLowerCase())) items.push({ label: typed, kind: 'person', create: true });
    active = Math.min(active, Math.max(0, items.length - 1));
    list.replaceChildren(
      ...(items.length
        ? items.map((it, n) =>
            h('li', { id: `wl-opt-${n}`, role: 'option', class: 'c-wl-opt', 'aria-selected': String(n === active), onmousedown: (ev: Event) => ev.preventDefault(), onpointerdown: (ev: Event) => ev.preventDefault(), onclick: () => wlAccept(n) },
              h('span', { class: 'c-wl-name', text: it.create ? `+ Create "${it.label}"` : it.label }),
              it.create ? null : h('span', { class: 'c-wl-kind', text: it.kind })))
        : [h('li', { role: 'option', 'aria-disabled': 'true', 'aria-selected': 'false', id: 'wl-opt-hint', class: 'c-wl-opt c-wl-hint', text: 'Type a name' })]),
    );
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 26;
    list.style.top = `${Math.min(ta.clientHeight, (before.split('\n').length) * lh + 12 - ta.scrollTop)}px`;
    list.hidden = false;
    ta.setAttribute('aria-expanded', 'true');
    wlPaintActive();
    const said = items.length ? (items[0]!.create && items.length === 1 ? `No matches, press Enter to create ${items[0]!.label}` : `${items.length} suggestions`) : 'Type a name';
    if (said !== announced) say(said);
    announced = said;
  };
  ta.addEventListener('input', () => {
    grow();
    paintChips();
    touched();
    wlUpdate();
    ta.scrollIntoView?.({ block: 'nearest' });
  });
  ta.addEventListener('click', wlUpdate);
  ta.addEventListener('keyup', (ev) => {
    if (['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(ev.key)) return;
    wlUpdate();
  });
  ta.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
      ev.preventDefault();
      void flush();
      return;
    }
    if (list.hidden) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      wlClose();
    } else if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && items.length) {
      ev.preventDefault();
      active = (active + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      wlPaintActive();
      list.children[active]?.scrollIntoView?.({ block: 'nearest' });
    } else if ((ev.key === 'Enter' || ev.key === 'Tab') && items.length) {
      ev.preventDefault();
      wlAccept(active);
    }
  });
  ta.addEventListener('blur', () => window.setTimeout(wlClose, 0));

  // Leaving the document (focus moves outside it) saves at once.
  const root = h('div', { class: 'c-notewrap' }, ta, list);
  root.addEventListener('focusout', (ev) => {
    if (!root.contains((ev as FocusEvent).relatedTarget as Node | null)) void flush();
  });
  strip.addEventListener('focusout', (ev) => {
    if (!strip.contains((ev as FocusEvent).relatedTarget as Node | null)) void flush();
  });
  paintChips();
  queueMicrotask(grow);
  requestAnimationFrame(grow);
  return { title, strip, note: [root, chips, errBox, h('div', { class: 'c-actions c-savebar' }, saveBtn, status)] };
}

function field(id: string, label: string, input: HTMLInputElement | HTMLTextAreaElement, error?: string): HTMLElement {
  input.id = id;
  if (error) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', `${id}-err`);
  }
  return h('div', { class: 'c-field' }, h('label', { for: id, class: 'c-label', text: label }), input, error ? h('p', { id: `${id}-err`, class: 'c-error', text: error }) : null);
}

type EditValues = PersonEdit & QuickEdit;
type EditErrors = Partial<Record<keyof EditValues, string>>;
/** Quick edit (0.7.0): who they are (name, title, organization, level, email, phone), their YAML fields, then reach-out details. */
function editForm(m: Model, id: string, errors: EditErrors = {}, values?: EditValues): HTMLElement {
  const p = m.personByEntity.get(id)!;
  const e = m.entities.get(id)!;
  const yamlFields = editableYamlFields(e);
  const first = (channels: string[]) => (m.points.get(id) ?? []).filter((c) => channels.includes(c.channel)).sort((a, b) => Number(!!b.is_primary) - Number(!!a.is_primary))[0];
  const v: EditValues = values ?? {
    name: e.title,
    job_title: p.job_title ?? '',
    organization: p.current_org ? m.entities.get(p.current_org)?.title ?? '' : '',
    seniority: e.seniority ? e.seniority.trim().toLowerCase().replace(/[\s-]+/g, '_') : '',
    email: first(['email'])?.value ?? '',
    phone: first(['phone', 'google_voice'])?.value ?? '',
    yaml: Object.fromEntries(yamlFields.map((f) => [f.key, f.value])),
    newKey: '',
    newValue: '',
    department: p.department ?? '',
    location: p.location ?? '',
    preferred_channel: p.preferred_channel ?? '',
    cadence_days: p.cadence_days ? String(p.cadence_days) : '',
    next_touch: p.next_touch ?? '',
    how_met: p.how_met ?? '',
  };
  const inp = (k: keyof EditValues, extra: Record<string, unknown> = {}) => h('input', { name: k, value: v[k] as string, autocomplete: 'off', ...extra });
  const known = SENIORITY_OPTIONS.some(([val]) => val === v.seniority);
  const sen = h('select', { name: 'seniority', id: 'f-sen', class: 'c-inline-select' }, ...SENIORITY_OPTIONS.map(([val, label]) => h('option', { value: val, text: label, selected: val === v.seniority })), known ? null : h('option', { value: v.seniority, text: seniorityOf(e) ?? v.seniority, selected: true }));
  const yamlInputs = yamlFields.map((f, i) => field(`f-y${i}`, f.list ? `${f.label} (comma-separated)` : f.label, h('input', { name: `yaml:${f.key}`, value: v.yaml[f.key] ?? f.value, maxLength: 1000, autocomplete: 'off' })));
  const form = h(
    'form',
    { class: 'c-form', 'data-testid': 'edit-form', 'aria-label': 'Edit contact' },
    field('f-name', 'Name', inp('name', { maxLength: 200 }), errors.name),
    field('f-job', 'Job title', inp('job_title', { maxLength: 200 }), errors.job_title),
    field('f-org', 'Organization', inp('organization', { maxLength: 200 }), errors.organization),
    h('div', { class: 'c-field' }, h('label', { for: 'f-sen', class: 'c-label', text: 'Level' }), sen, errors.seniority ? h('p', { class: 'c-error', text: errors.seniority }) : null),
    field('f-email', 'Email', inp('email', { type: 'email', maxLength: 254 }), errors.email),
    field('f-phone', 'Phone', inp('phone', { type: 'tel', maxLength: 25 }), errors.phone),
    field('f-loc', 'Location', inp('location', { maxLength: 200 }), errors.location),
    ...(yamlInputs.length ? [h('h3', { text: 'Profile fields' }), ...yamlInputs] : []),
    h('details', { class: 'c-more' }, h('summary', { text: 'Add a field' }), field('f-newkey', 'Field name (e.g. Pet type)', inp('newKey', { maxLength: 50 }), errors.newKey), field('f-newval', 'Value', inp('newValue', { maxLength: 1000 }), errors.newValue)),
    h('h3', { text: 'Reach out' }),
    field('f-chan', 'Preferred channel', inp('preferred_channel', { maxLength: 50 }), errors.preferred_channel),
    field('f-cad', 'Reach out every (days)', inp('cadence_days', { inputMode: 'numeric' }), errors.cadence_days),
    field('f-next', 'Next touch (YYYY-MM-DD)', inp('next_touch', { inputMode: 'numeric', placeholder: 'YYYY-MM-DD' }), errors.next_touch),
    field('f-met', 'How we met', h('textarea', { name: 'how_met', value: v.how_met, maxLength: 1000, rows: 3 }), errors.how_met),
    h('div', { class: 'c-actions' }, h('button', { type: 'submit', class: 'c-primary' }, 'Save'), h('button', { type: 'button', onclick: () => go({ name: 'card', id }, false) }, 'Cancel')),
  );
  attachCombobox(form.querySelector<HTMLInputElement>('#f-org')!, () => orgTitles(model ?? m));
  if ((errors.newKey || errors.newValue) && form.querySelector('details')) form.querySelector('details')!.open = true;
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const str = (k: string) => String(fd.get(k) ?? '');
    const input: EditValues = {
      name: str('name'), job_title: str('job_title'), organization: str('organization'), seniority: str('seniority'), email: str('email'), phone: str('phone'),
      yaml: Object.fromEntries(yamlFields.map((f) => [f.key, str(`yaml:${f.key}`)])), newKey: str('newKey'), newValue: str('newValue'),
      department: p.department ?? '', location: str('location'), preferred_channel: str('preferred_channel'), cadence_days: str('cadence_days'), next_touch: str('next_touch'), how_met: str('how_met'),
    };
    const res = validatePersonEdit(input);
    if (res.ok) delete res.patch.department; // departments live on the organization now (0.3.0)
    const known2 = SENIORITY_OPTIONS.some(([val]) => val === input.seniority);
    const q = planQuickEdit(m, id, known2 ? input : { ...input, seniority: '' });
    if (!res.ok || !q.ok) {
      form.replaceWith(editForm(m, id, { ...(res.ok ? {} : res.errors), ...(q.ok ? {} : q.errors) }, input));
      return;
    }
    const plan = q.plan;
    if (!known2 && plan.entityPatch) delete plan.entityPatch.seniority; // an unlisted legacy level stays as it was
    const personPatch: Record<string, unknown> = { ...res.patch, ...(plan.personPatch ?? {}) };
    void write(form, () => applyQuickPlan(m, id, p, plan, personPatch), 'Saved.').then((ok) => ok && go({ name: 'card', id }, false));
  });
  queueMicrotask(() => (form.querySelector<HTMLElement>('[aria-invalid="true"]') ?? $('f-name'))?.focus());
  return form;
}

/** The writes of a validated quick edit (shared by the Edit form and the document-first card). */
async function applyQuickPlan(m: Model, id: string, p: Person, plan: QuickEditPlan, personPatch: Record<string, unknown>): Promise<void> {
  if (plan.newOrg) {
    const ent = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.entities, { kind: 'organization', kind_source: 'default', title: plan.newOrg, title_key: plan.newOrg.toLowerCase() })).record;
    applyLocal({ newEntity: ent });
    applyLocal({ newOrg: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.organizations, { entity: ent.id, name: plan.newOrg })).record });
    personPatch.current_org = String(ent.id);
  }
  if (typeof personPatch.current_org === 'string' && personPatch.current_org) {
    const org = personPatch.current_org;
    if (!(m.out.get(id) ?? []).some((x) => x.target === org && x.relation === 'works_at')) {
      applyLocal({ newEdge: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.edges, { source: id, target: org, relation: 'works_at', origin: 'frontmatter', field: 'supra-app' })).record });
    }
  }
  if (plan.entityPatch && Object.keys(plan.entityPatch).length) {
    await sa.data.update(COLLECTIONS.entities, id, plan.entityPatch);
    applyLocal({ entity: { id, patch: plan.entityPatch } });
  }
  if (Object.keys(personPatch).length) {
    await sa.data.update(COLLECTIONS.people, p.id, personPatch);
    applyLocal({ person: { id: p.id, patch: personPatch } });
  }
  for (const [channel, change] of [['email', plan.email], ['phone', plan.phone]] as const) {
    if (!change) continue;
    const norm = channel === 'email' ? change.value.toLowerCase() : (toE164(change.value) ?? change.value.replace(/[^\d+]/g, ''));
    if (change.pointId) {
      const patch = { value: change.value, value_norm: norm, is_valid: true };
      await sa.data.update(COLLECTIONS.points, change.pointId, patch);
      applyLocal({ point: { id: change.pointId, patch } });
    } else {
      applyLocal({ newPoint: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.points, { entity: id, channel, value: change.value, value_norm: norm, is_primary: true, is_valid: true, source: 'contacts-app' })).record });
    }
  }
}

function logForm(m: Model, id: string): HTMLElement {
  const p = m.personByEntity.get(id);
  const name = p?.display_name ?? m.entities.get(id)?.title ?? 'this person';
  let kind: string = logKind && (TOUCH_KINDS as readonly string[]).includes(logKind) ? logKind : TOUCH_KINDS[0];
  logKind = null;
  const group = h('div', { class: 'c-chips', role: 'group', 'aria-label': 'How' });
  const paint = () => group.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === kind)));
  for (const k of TOUCH_KINDS) group.append(h('button', { type: 'button', class: 'c-chip', onclick: () => ((kind = k), paint()) }, k));
  paint();
  const note = h('textarea', { name: 'summary', rows: 3, maxLength: 5000 });
  const form = h(
    'form',
    { class: 'c-form', 'data-testid': 'log-form', 'aria-label': 'Log a touch' },
    h('p', { class: 'c-label', text: `Log a touch with ${name} today (${m.today})` }),
    group,
    field('f-note', 'Note (optional)', note),
    h('div', { class: 'c-actions' }, h('button', { type: 'submit', class: 'c-primary' }, 'Save'), h('button', { type: 'button', onclick: () => go({ name: 'card', id }, false) }, 'Cancel')),
  );
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const w = touchWrites(id, p, m.today, kind, note.value);
    let created: Record<string, unknown> | null = null;
    void write(form, async () => {
      created = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.interactions, w.interaction)).record;
      if (p && w.personPatch) await sa.data.update(COLLECTIONS.people, p.id, w.personPatch);
    }, 'Touch logged.').then((ok) => {
      if (!ok) return;
      applyLocal({ interaction: created ?? { ...w.interaction, id: `local${Date.now()}` }, ...(p && w.personPatch ? { person: { id: p.id, patch: w.personPatch } } : {}) });
      go({ name: 'card', id }, false);
      const news = model ? orgNewsSinceTouch(model, id) : null;
      if (news?.mode === 'caught_up' && news.orgTitle) say(`Caught up on ${news.orgTitle} news`);
    });
  });
  queueMicrotask(() => group.querySelector('button')?.focus());
  return form;
}

async function write(form: HTMLFormElement, fn: () => Promise<unknown>, ok: string): Promise<boolean> {
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit?.disabled) return false; // already saving (double tap)
  if (submit) {
    submit.disabled = true;
    submit.textContent = 'Saving…';
  }
  try {
    await fn();
    toast(ok);
    return true;
  } catch (err) {
    if (submit) {
      submit.disabled = false;
      submit.textContent = 'Save';
    }
    const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
    toast(`Couldn't save (${code}). ${(err as Error).message}`, 'error');
    void sa.sys.log('warn', 'contacts.write_failed', { code });
    return false;
  }
}

// ------------------------------------------------------------------ graph (full-screen overlay)
let graph: { destroy(): void } | null = null;
/** Discovery Graph v2 view state kept while the graph is re-mounted (hub toggle, link added) or left and re-entered. */
const HIDE_HUBS_KEY = 'contacts.graph.hideCatchAll';
const gstate: { hops: 1 | 2; trustedOnly: boolean; selectedId: string | null; hideCatchAll: boolean } = {
  hops: 1,
  trustedOnly: false,
  selectedId: null,
  hideCatchAll: readHideCatchAll(),
};
/** Entity whose graph selection Back from an opened card should restore (D03 C.3 "Open card"). */
let graphReturn: string | null = null;
function readHideCatchAll(): boolean {
  try {
    return localStorage.getItem(HIDE_HUBS_KEY) !== 'false';
  } catch {
    return true; // sandboxed opaque-origin iframe: localStorage throws
  }
}
function hideCatchAllPref(): boolean {
  return gstate.hideCatchAll;
}
function setHideCatchAllPref(on: boolean): void {
  gstate.hideCatchAll = on; // in-memory so the choice sticks even when storage is unavailable
  try {
    localStorage.setItem(HIDE_HUBS_KEY, String(on));
  } catch {
    /* private mode: the choice lasts for this session only */
  }
}
/** Re-draw the graph in place from the current model, keeping selection, focus and positions. */
function remountGraph(selectId: string | null, highlightId?: string): void {
  graph?.destroy();
  graph = null;
  openGraph(selectId ?? undefined, highlightId);
}
/** "+ Link … here" from the graph drawer: reuse or create the entity, add the edge, offer Undo. */
async function graphAddLink(req: { fromId: string; name: string; kind: string; relation: string }): Promise<{ ok: boolean; error?: string }> {
  const m = model;
  if (!m) return { ok: false, error: "Contacts isn't ready yet." };
  const kind = req.kind as AddKind;
  const plan = planLinkedAdd(m, req.fromId, req.name, kind, req.relation);
  if (!plan.ok) return { ok: false, error: /already linked/.test(plan.error) ? 'Those two are already linked.' : plan.error };
  const from = m.entities.get(req.fromId);
  if (!from) return { ok: false, error: 'That node is no longer in Contacts.' };
  const undo: MergeWrite[] = [];
  let target = plan.existing ?? '';
  try {
    if (!target) {
      const ent = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.entities, { kind, kind_source: 'default', title: plan.title, title_key: plan.title.toLowerCase() })).record;
      target = String(ent.id);
      undo.push({ op: 'delete', collection: COLLECTIONS.entities, id: target });
      applyLocal({ newEntity: ent });
      if (kind === 'person') {
        const p = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.people, { entity: target, display_name: plan.title })).record;
        undo.push({ op: 'delete', collection: COLLECTIONS.people, id: String(p.id) });
        applyLocal({ newPerson: p });
      }
      if (kind === 'organization') {
        const o = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.organizations, { entity: target, name: plan.title })).record;
        undo.push({ op: 'delete', collection: COLLECTIONS.organizations, id: String(o.id) });
        applyLocal({ newOrg: o });
      }
    }
    if (plan.edge) {
      const edge = plan.edge(target);
      const rec = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.edges, edge)).record;
      undo.push({ op: 'delete', collection: COLLECTIONS.edges, id: String(rec.id) });
      applyLocal({ newEdge: rec });
      // A first "works at" also sets the person's current organization.
      const personId = kind === 'organization' && from.kind === 'person' ? from.id : kind === 'person' && from.kind === 'organization' ? target : '';
      const orgId = personId === from.id ? target : from.id;
      if (edge.relation === 'works_at' && personId) {
        const p = model!.personByEntity.get(personId);
        if (p && !p.current_org) {
          await sa.data.update(COLLECTIONS.people, p.id, { current_org: orgId });
          undo.push({ op: 'update', collection: COLLECTIONS.people, id: p.id, data: { current_org: '' } });
          applyLocal({ person: { id: p.id, patch: { current_org: orgId } } });
        }
      }
    }
  } catch (err) {
    await runWrites(undo.slice().reverse(), true, true).catch(() => undefined); // atomic: put back whatever was written
    const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
    return { ok: false, error: `Couldn't add the link (${code}). Nothing changed.` };
  }
  remountGraph(req.fromId, target);
  toast(`Linked ${from.title} → ${plan.title}.`, 'ok', {
    label: 'Undo',
    run: () => void runWrites(undo.slice().reverse()).then(() => graph && remountGraph(req.fromId)).catch(() => toast("Couldn't undo the link.", 'error')),
  });
  return { ok: true };
}
function openGraph(focusId?: string, highlightId?: string): void {
  if (!model) return;
  const m = model;
  $('app').hidden = true;
  $('graph-css')?.remove();
  const style = h('style', { id: 'graph-css', text: viewerCss });
  document.head.append(style);
  const root = $('graph');
  const closeBtn = h('button', { type: 'button', class: 'btn', id: 'graph-back', onclick: () => closeGraph() }, '← Contacts');
  root.replaceChildren(
    h('canvas', { id: 'c', 'aria-label': 'Contacts graph. Arrow keys move between connected nodes. Enter selects. L shows as list.' }),
    h(
      'div',
      { class: 'bar' },
      closeBtn,
      h('div', { class: 'search' }, h('input', { id: 'q', type: 'search', placeholder: 'Search', 'aria-label': 'Search the graph', role: 'combobox', 'aria-controls': 'res', 'aria-expanded': 'false', autocomplete: 'off' }), h('ul', { id: 'res', class: 'res', role: 'listbox', 'aria-label': 'Matches' })),
      h('button', { class: 'btn', id: 'filters', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'drawer' }, 'Filters'),
      h('button', { class: 'btn', id: 'fit', type: 'button' }, 'Fit'),
    ),
    h('aside', { class: 'drawer', id: 'drawer', 'aria-label': 'Filters' }),
    h('aside', { class: 'panel', id: 'panel' }),
    h('div', { class: 'stats', id: 'stats' }),
  );
  root.hidden = false;
  const hide = hideCatchAllPref();
  const mount = (globalThis as unknown as { mountSupraGraph: (d: unknown, o: Record<string, unknown>) => { destroy(): void } }).mountSupraGraph;
  graph = mount(graphData(m, { hideCatchAll: hide }), {
    v2: true,
    hideCatchAll: hide,
    hops: gstate.hops,
    trustedOnly: gstate.trustedOnly,
    selectId: focusId,
    highlightId,
    onState: (s: { selectedId: string | null; hops: 1 | 2; trustedOnly: boolean }) => Object.assign(gstate, s),
    onHideCatchAll: (on: boolean) => {
      setHideCatchAllPref(on);
      remountGraph(gstate.selectedId);
      say(on ? 'Catch-all hubs hidden' : 'Catch-all hubs shown');
    },
    onNotify: (text: string) => toast(text, 'error'),
    suggest: (kind: string, text: string, fromId: string) =>
      search(model ?? m, text, { kinds: kind === 'organization' ? ['organization', 'group'] : [kind], limit: 7 })
        .filter((x) => x.entity.id !== fromId)
        .map((x) => ({ id: x.entity.id, title: x.entity.title })),
    relations: (fromId: string, kind: string) => linkRelations((model ?? m).entities.get(fromId)?.kind ?? null, kind as AddKind).map((r) => [r, RELATION_LABEL[r] ?? r.replace(/_/g, ' ')]),
    onAddLink: graphAddLink,
    // Open card keeps the graph selection: Back from the card re-enters the graph on the same node.
    onOpen: (eid: string) => {
      closeGraph();
      go({ name: 'card', id: eid });
      graphReturn = eid;
    },
    onEdit: (eid: string) => (closeGraph(), go({ name: 'card', id: eid, mode: 'edit' })),
    onAdd: (eid: string) => (closeGraph(), go({ name: 'link', from: eid, back: 'graph' })),
  });
  closeBtn.focus();
  syncBack();
}
function closeGraph(): void {
  graph?.destroy();
  graph = null;
  gstate.selectedId = null;
  $('graph').replaceChildren();
  $('graph').hidden = true;
  $('graph-css')?.remove();
  $('app').hidden = false;
  render(true);
}

// ------------------------------------------------------------------ render
// ------------------------------------------------------------------ relationships (v0.2)
function sectionList(sec: CardSection): Node[] {
  const out: Node[] = [h('h3', { text: `${sec.label} (${sec.items.length})`, 'data-section': sec.key })];
  let list = h('ul', { class: 'c-list c-compact' });
  let group: string | undefined;
  for (const it of sec.items.slice(0, 200)) {
    if (it.group !== group) {
      if (list.childNodes.length) out.push(list);
      list = h('ul', { class: 'c-list c-compact' });
      group = it.group;
      if (group) out.push(h('h4', { class: 'c-group', text: group }));
    }
    list.append(cardButton(it.entity, it.sub));
  }
  if (list.childNodes.length) out.push(list);
  return out;
}

function relationshipSections(m: Model, id: string, isPerson: boolean): Node[] {
  const cv = cardView(m, id);
  const out: Node[] = [];
  const order = isPerson ? ['orgs', 'alma', 'projects', 'events', 'people', 'notes'] : ['people', 'projects', 'orgs', 'events', 'notes'];
  for (const key of order) {
    if (key === 'alma') {
      if (!cv.almaMater.length) continue;
      out.push(h('h3', { text: 'Alma mater', 'data-section': 'alma' }));
      for (const a of cv.almaMater) {
        out.push(h('ul', { class: 'c-list c-compact' }, cardButton(a.school, a.fellows.length ? `${a.fellows.length} other ${a.fellows.length === 1 ? 'person' : 'people'} you know went here` : 'school')));
        if (a.fellows.length) out.push(h('ul', { class: 'c-list c-compact c-indent', 'aria-label': `Also from ${a.school.title}` }, ...a.fellows.slice(0, 30).map((f) => cardButton(f, subtitle(m, f)))));
      }
      continue;
    }
    const sec = cv.sections.find((s) => s.key === key);
    if (sec) out.push(...sectionList(sec));
    if (key === 'people' && !isPerson && m.entities.get(id)?.kind === 'organization' && !(view.name === 'card' && view.mode)) {
      out.push(h('div', { class: 'c-actions' }, h('button', { type: 'button', onclick: () => go({ name: 'card', id, mode: 'departments' }, false) }, 'Edit departments')));
    }
  }
  if (isPerson) {
    const shared = sharedBackground(m, id);
    if (shared.length) {
      out.push(
        h('h3', { text: `Shared background (${shared.length})`, 'data-section': 'shared' }),
        h(
          'ul',
          { class: 'c-list c-compact', 'data-testid': 'shared' },
          ...shared.map((s) => cardButton(s.entity, s.surprising ? '' : s.reasons.join(' · '), s.surprising ? h('span', { class: 'c-row-sub c-surprise', text: `✦ Surprising: ${s.surprising}` }) : null)),
        ),
      );
    }
  }
  return out;
}

/**
 * One-tap reach-out cadence. "Off" means never in the queue (no_reach_out, also clears a pending
 * next touch); a preset turns it back on. A linked name without a contact record gets one on first use.
 */
function cadenceControl(m: Model, id: string): HTMLElement {
  const p = m.personByEntity.get(id);
  const off = !!p?.no_reach_out;
  const current = p?.cadence_days ?? 0;
  const isPreset = CADENCE_PRESETS.some(([d]) => d === current);
  const group = h('div', { class: 'c-chips', role: 'group', 'aria-label': 'Reach out', 'data-testid': 'cadence' });
  let busy = false;
  const save = async (patch: Record<string, unknown>, message: string) => {
    if (busy) return false;
    busy = true;
    group.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try {
      if (p) {
        await sa.data.update(COLLECTIONS.people, p.id, patch);
        applyLocal({ person: { id: p.id, patch } });
      } else {
        const title = m.entities.get(id)?.title ?? 'Unknown';
        const res = await sa.data.create<Record<string, unknown>>(COLLECTIONS.people, { entity: id, display_name: title.slice(0, 200), ...patch });
        applyLocal({ newPerson: res.record });
      }
      toast(message);
      render(false);
      return true;
    } catch (err) {
      const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
      toast(`Couldn't save (${code}). ${(err as Error).message}`, 'error');
      busy = false;
      group.querySelectorAll('button').forEach((b) => (b.disabled = false));
      return false;
    }
  };
  for (const [days, label] of CADENCE_PRESETS) {
    const pressed = days === 0 ? off : !off && days === current;
    const patch = days === 0 ? { no_reach_out: true, cadence_days: 0, next_touch: '' } : { no_reach_out: false, cadence_days: days };
    group.append(h('button', { type: 'button', class: 'c-chip', 'aria-pressed': String(pressed), onclick: () => (pressed ? undefined : void save(patch, days ? `Reach out: ${label}.` : 'Off: not in the reach-out queue.')) }, label));
  }
  const custom = !off && current > 0 && !isPreset;
  group.append(
    h(
      'button',
      // Custom: the days field in Edit. A linked name gets its contact record first.
      { type: 'button', class: 'c-chip', 'aria-pressed': String(custom), onclick: () => (p ? go({ name: 'card', id, mode: 'edit' }, false) : void save({ no_reach_out: false }, 'Contact record created.').then((ok) => ok && go({ name: 'card', id, mode: 'edit' }, false))) },
      custom ? `Every ${current} days` : 'Custom…',
    ),
  );
  return h('div', { class: 'c-cadence' }, h('p', { class: 'c-label', id: `cad-${id}`, text: off ? 'Reach out (off)' : 'Reach out' }), group);
}

/** Type of a record (person, organization, project…), for notes the importer classified wrongly. */
const KIND_LABEL: [string, string][] = [['person', 'Person'], ['organization', 'Organization'], ['project', 'Project'], ['event', 'Event'], ['group', 'Group'], ['role', 'My role'], ['note', 'Other note']];
function typeControl(m: Model, id: string): HTMLElement {
  const e = m.entities.get(id)!;
  const sel = h('select', { id: `type-${id}`, class: 'c-inline-select', 'data-testid': 'type' }, ...KIND_LABEL.map(([k, l]) => h('option', { value: k, text: l, selected: k === e.kind })));
  sel.addEventListener('change', () => void changeKind(m, id, sel.value, sel));
  return h('div', { class: 'c-field' }, h('label', { for: `type-${id}`, class: 'c-label', text: 'Type' }), sel);
}
async function changeKind(m: Model, id: string, kind: string, sel: HTMLSelectElement): Promise<void> {
  const e = m.entities.get(id);
  if (!e || kind === e.kind) return;
  sel.disabled = true;
  try {
    await sa.data.update(COLLECTIONS.entities, id, { kind });
    const change: Parameters<typeof applyLocal>[0] = { entity: { id, patch: { kind } } };
    const person = m.personByEntity.get(id);
    if (kind === 'person' && !person) change.newPerson = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.people, { entity: id, display_name: e.title.slice(0, 200) })).record;
    if (kind !== 'person' && person) {
      await sa.data.delete(COLLECTIONS.people, person.id); // restorable for 14 days (ADR-005)
      change.deletePerson = person.id;
    }
    if (kind === 'organization' && !m.orgByEntity.get(id)) change.newOrg = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.organizations, { entity: id, name: e.title.slice(0, 300) })).record;
    applyLocal(change);
    toast(`Now a ${KIND_LABEL.find(([k]) => k === kind)?.[1].toLowerCase() ?? kind}.`);
    render(false);
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
    toast(`Couldn't change the type (${code}). ${(err as Error).message}`, 'error');
    sel.disabled = false;
    sel.value = e.kind;
  }
}

/** Departments belong to the organization: name them and place its people (0.3.0). */
function departmentsForm(m: Model, orgId: string): HTMLElement {
  const org = m.orgByEntity.get(orgId);
  const names = [...new Set((org?.departments ?? []).map((d) => d.name))].sort();
  const people = consolidatedLinks(m, orgId).filter((r) => r.entity.kind === 'person' && !r.labels.every((l) => l === 'former' || l === 'mentioned' || l === 'listed' || l === 'alumni'));
  const NEW = '__new__';
  const rows = people.map((r) => {
    const current = departmentOf(m, orgId, r.entity.id) ?? '';
    const sel = h('select', { class: 'c-inline-select', 'aria-label': `Department of ${r.entity.title}`, 'data-person': r.entity.id },
      h('option', { value: '', text: 'No department', selected: !current }),
      ...names.map((n) => h('option', { value: n, text: n, selected: n === current })),
      h('option', { value: NEW, text: 'New department…' }));
    const other = h('input', { type: 'text', maxLength: 100, placeholder: 'Department name', 'aria-label': `New department for ${r.entity.title}`, hidden: true });
    sel.addEventListener('change', () => {
      other.hidden = sel.value !== NEW;
      if (!other.hidden) other.focus();
    });
    return { r, sel, other, row: h('div', { class: 'c-field' }, h('p', { class: 'c-label', text: r.entity.title }), sel, other) };
  });
  const form = h('form', { class: 'c-form', 'data-testid': 'departments-form', 'aria-label': 'Departments' },
    h('p', { class: 'c-sub', text: people.length ? 'Choose each person’s department here. Departments are kept on this organization.' : 'No current people at this organization yet.' }),
    ...rows.map((x) => x.row),
    h('div', { class: 'c-actions' }, h('button', { type: 'submit', class: 'c-primary' }, 'Save'), h('button', { type: 'button', onclick: () => go({ name: 'card', id: orgId }, false) }, 'Cancel')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    let departments = org?.departments ?? [];
    for (const x of rows) {
      const name = x.sel.value === NEW ? x.other.value.trim() : x.sel.value;
      departments = withDepartment(departments, x.r.entity.id, name || null);
    }
    void write(form, async () => {
      if (org) await sa.data.update(COLLECTIONS.organizations, org.id, { departments });
      else {
        const res = await sa.data.create<Record<string, unknown>>(COLLECTIONS.organizations, { entity: orgId, name: (m.entities.get(orgId)?.title ?? '').slice(0, 300), departments });
        applyLocal({ newOrg: res.record });
      }
    }, 'Departments saved.').then((ok) => {
      if (!ok) return;
      if (org) applyLocal({ org: { id: org.id, patch: { departments } } });
      go({ name: 'card', id: orgId }, false);
    });
  });
  queueMicrotask(() => form.querySelector<HTMLElement>('select')?.focus());
  return form;
}

/** Apply a confirmed local write to the in-memory records now, instead of waiting for the next mirror reload. */
function applyLocal(change: {
  interaction?: Record<string, unknown>;
  person?: { id: string; patch: Record<string, unknown> };
  newPerson?: Record<string, unknown>;
  newEntity?: Record<string, unknown>;
  newPoint?: Record<string, unknown>;
  deletePerson?: string;
  entity?: { id: string; patch: Record<string, unknown> };
  org?: { id: string; patch: Record<string, unknown> };
  newOrg?: Record<string, unknown>;
  newIdentity?: Record<string, unknown>;
  deleteIdentity?: string;
  newContext?: Record<string, unknown>;
  context?: { id: string; patch: Record<string, unknown> };
  newMembership?: Record<string, unknown>;
  membership?: { id: string; patch: Record<string, unknown> };
  deleteMembership?: string;
  newImport?: Record<string, unknown>;
  newEdge?: Record<string, unknown>;
  point?: { id: string; patch: Record<string, unknown> };
  people?: { id: string; patch: Record<string, unknown> }[];
}): void {
  if (!lastRaw) return;
  const raw: Raw = { ...lastRaw };
  if (change.interaction) raw.interactions = [...raw.interactions, change.interaction as unknown as Raw['interactions'][number]];
  if (change.newEntity) raw.entities = [...raw.entities, change.newEntity as unknown as Raw['entities'][number]];
  if (change.newPerson) raw.people = [...raw.people, change.newPerson as unknown as Raw['people'][number]];
  if (change.newPoint) raw.points = [...raw.points, change.newPoint as unknown as Raw['points'][number]];
  if (change.newContext) raw.contexts = [...(raw.contexts ?? []), change.newContext as unknown as Raw['contexts'][number]];
  if (change.context) raw.contexts = (raw.contexts ?? []).map((x) => (x.id === change.context!.id ? { ...x, ...change.context!.patch } : x));
  if (change.newMembership) raw.memberships = [...(raw.memberships ?? []), change.newMembership as unknown as Raw['memberships'][number]];
  if (change.membership) raw.memberships = (raw.memberships ?? []).map((x) => (x.id === change.membership!.id ? { ...x, ...change.membership!.patch } : x));
  if (change.deleteMembership) raw.memberships = (raw.memberships ?? []).filter((x) => x.id !== change.deleteMembership);
  if (change.newImport) raw.imports = [...raw.imports, change.newImport as unknown as Raw['imports'][number]];
  if (change.newIdentity) raw.identities = [...(raw.identities ?? []), change.newIdentity as unknown as Raw['identities'][number]];
  if (change.deleteIdentity) raw.identities = (raw.identities ?? []).filter((x) => x.id !== change.deleteIdentity);
  if (change.deletePerson) raw.people = raw.people.filter((x) => x.id !== change.deletePerson);
  if (change.entity) raw.entities = raw.entities.map((x) => (x.id === change.entity!.id ? { ...x, ...change.entity!.patch } : x));
  if (change.newOrg) raw.organizations = [...raw.organizations, change.newOrg as unknown as Raw['organizations'][number]];
  if (change.org) raw.organizations = raw.organizations.map((x) => (x.id === change.org!.id ? { ...x, ...change.org!.patch } : x));
  if (change.person) raw.people = raw.people.map((x) => (x.id === change.person!.id ? { ...x, ...change.person!.patch } : x));
  if (change.people?.length) {
    const by = new Map(change.people.map((x) => [x.id, x.patch]));
    raw.people = raw.people.map((x) => (by.has(x.id) ? { ...x, ...by.get(x.id) } : x));
  }
  if (change.point) raw.points = raw.points.map((x) => (x.id === change.point!.id ? { ...x, ...change.point!.patch } : x));
  if (change.newEdge) raw.edges = [...raw.edges, change.newEdge as unknown as Raw['edges'][number]];
  lastRaw = raw;
  model = buildModel(raw, localToday());
}

// ------------------------------------------------------------------ Android Back (bridge API 1.2)
// Contacts takes Back only while it has somewhere to go back to; at Today, Back leaves the app as usual.
function wantsBack(): boolean {
  return !!graph || history.length > 0 || view.name !== 'today';
}
function syncBack(): void {
  const want = wantsBack();
  if (want === backWanted) return;
  backWanted = want;
  sa.app.handleBack(want).catch(() => undefined); // shells before API 1.2 don't know the method
}
function onAndroidBack(): void {
  if (graph) closeGraph();
  else if (view.name === 'link') leaveLink(view.back === 'graph' ? view.from : null);
  else if (view.name === 'card' && view.mode) go({ name: 'card', id: view.id }, false);
  else back();
}

// ------------------------------------------------------------------ reach: open apps (0.4.0)
/** Call / Text / WhatsApp / LinkedIn / Email, through the shell's launcher.open (asks once for consent). */
function reachBar(m: Model, id: string): Node[] {
  const targets = reachTargets(m, id);
  if (!targets.length) return [];
  const p = m.personByEntity.get(id);
  let identity = identityFor(m, id);
  const email = targets.find((t) => t.channel === 'email');
  const emailBtn = email ? h('button', { type: 'button', class: 'c-primary', 'data-channel': 'email' }) : null;
  const reminder = h('p', { class: 'c-fyi', 'data-testid': 'from-reminder' });
  const paintEmail = () => {
    if (emailBtn) emailBtn.textContent = identity ? `Email from ${identity.label}` : 'Email';
    const r = fromReminder(identity);
    reminder.textContent = r ?? '';
    reminder.hidden = !r;
  };
  paintEmail();
  if (emailBtn && email) emailBtn.addEventListener('click', () => void launch(m, id, email, identity));
  const bar = h('div', { class: 'c-actions c-reach', role: 'group', 'aria-label': 'Reach out', 'data-testid': 'reach-bar' },
    ...targets.filter((t) => t.channel !== 'email').map((t) => h('button', { type: 'button', 'data-channel': t.channel, onclick: () => void launch(m, id, t, null) }, t.label)),
    emailBtn);
  const out: Node[] = [bar];
  if (email) out.push(reminder);
  if (email && m.identities.length > 1) {
    // Which account the email comes from; the choice is remembered for this person.
    const group = h('div', { class: 'c-chips', role: 'group', 'aria-label': 'Send email from', 'data-testid': 'from-account' });
    const paint = () => group.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.identity === identity?.id)));
    for (const acct of m.identities) {
      group.append(h('button', { type: 'button', class: 'c-chip', 'data-identity': acct.id, onclick: () => {
        identity = acct;
        paint();
        paintEmail();
        if (p && p.preferred_identity !== acct.id) {
          void sa.data.update(COLLECTIONS.people, p.id, { preferred_identity: acct.id }).then(() => applyLocal({ person: { id: p.id, patch: { preferred_identity: acct.id } } })).catch(() => undefined);
        }
      } }, acct.label));
    }
    paint();
    out.push(h('div', { class: 'c-from' }, h('span', { class: 'c-label', text: 'From' }), group));
  } else if (email && !m.identities.length) {
    out.push(h('p', { class: 'c-fyi' }, 'Email opens your default mail app. ', h('button', { type: 'button', class: 'c-link', onclick: () => go({ name: 'settings' }) }, 'Add sending accounts'), ' to choose Gmail or Outlook accounts.'));
  }
  return out;
}

async function launch(m: Model, id: string, t: ReachTarget, identity: Identity | null): Promise<void> {
  // C21-7: LinkedIn always opens the canonical https://www.linkedin.com/in|company/<slug> link.
  const li = t.channel === 'linkedin' ? parseLinkedInShare(t.value) : null;
  const url = launchUrl(li?.ok ? { ...t, value: li.url } : t, identity);
  const reminder = t.channel === 'email' ? fromReminder(identity) : null;
  if (reminder) toast(reminder);
  try {
    await sa.call('launcher.open', { target: url }, { timeoutMs: 60_000 });
    void sa.sys.log('info', 'contacts.launch', { channel: t.channel, opener: identity?.opener ?? null }); // no numbers or addresses in logs
    if (m.entities.get(id)?.kind === 'person') {
      logKind = TOUCH_FOR[t.channel];
      go({ name: 'card', id, mode: 'log' }, false); // quick-log for when you come back
    }
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
    const why =
      code === 'UNKNOWN_METHOD' ? 'This version of Supra can\u2019t open other apps yet; install the latest APK.'
      : code === 'SCOPE_DENIED' ? 'Supra isn\u2019t allowed to open other apps for Contacts. Allow it in Settings \u2192 Permissions.'
      : code === 'UNAVAILABLE' ? 'No app on this phone can open it.'
      : (err as Error).message;
    toast(`Couldn't open ${t.label} (${code}). ${why}`, 'error');
  }
}

// ------------------------------------------------------------------ S4: enrichment review and company news (P25-C8, D03 §D.1-D.2)
// The client never fetches anything: "Enrich org" only stamps enrich_requested_at and the Mini PC does the lookup.
// Every server-originated string (descriptions, headlines, sources) is untrusted and shown with textContent only.
const FACT_LABEL: Record<string, string> = { description: 'Description', hq_location: 'HQ', website: 'Website', domain: 'Domain', industry: 'Industry', rss_url: 'RSS feed' };
const QUEUED_MS = 10 * 60_000;
/** Review panel and headline count survive the card re-drawing itself after a write. */
let reviewOpen = false;
let newsShown = 10;

const newsAge = (iso: string, today: string): string => formatRecency(String(iso).slice(0, 10), today).text;
const sinceText = (lastTouch: string | null, today: string): string => {
  const t = formatRecency(lastTouch, today).text;
  return t === 'Today' ? 'today' : t;
};

/** Opens a headline through the shell (launcher.open); Contacts never navigates itself. */
async function openExternal(url: string): Promise<void> {
  try {
    await sa.call('launcher.open', { target: url }, { timeoutMs: 60_000 });
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
    toast(`Couldn't open the link (${code}).`, 'error');
  }
}

/** One headline: a 56 px+ button that opens the https: link; anything else is a non-interactive title. */
function newsRow(m: Model, n: OrgNewsItem): HTMLLIElement {
  const via = n.via === 'google_news' ? 'via Google News' : 'company feed';
  const age = newsAge(n.published_at, m.today);
  if (!n.host || !/^https:\/\//i.test(String(n.url))) {
    return h('li', null, h('div', { class: 'c-row c-static', 'data-testid': 'news-row' }, h('span', { class: 'c-row-title c-news-title', text: n.title }), h('span', { class: 'c-row-sub', text: `${age} · ${via}` })));
  }
  return h(
    'li',
    null,
    h(
      'button',
      { type: 'button', class: 'c-row', 'data-testid': 'news-row', onclick: () => void openExternal(n.url) },
      h('span', { class: 'c-row-title c-news-title', text: n.title }),
      h('span', { class: 'c-row-sub', text: `${n.host} · ${age} · ${via}` }),
      h('span', { class: 'c-ext' }, GLYPH.external!()),
      h('span', { class: 'c-sr', text: ' Opens in your browser.' }),
    ),
  );
}

function newsList(m: Model, items: OrgNewsItem[]): HTMLElement {
  return h('ul', { class: 'c-list', 'data-testid': 'news-list' }, ...items.map((n) => newsRow(m, n)));
}

/** The company news switch: word + glyph + state, never colour alone. */
function newsSwitch(on: boolean, onToggle: () => void): HTMLButtonElement {
  return h('button', { type: 'button', class: 'c-switch', role: 'switch', 'aria-checked': String(on), 'data-testid': 'news-switch', onclick: onToggle },
    h('span', { class: 'c-switch-state' }, on ? GLYPH.check!() : null, on ? 'On' : 'Off'),
    h('span', { class: 'c-switch-label', text: 'Show company news' }));
}

function proposalCurrent(o: Raw['organizations'][number], field: string): string {
  const v = (o as unknown as Record<string, unknown>)[field];
  return typeof v === 'string' ? v.trim() : '';
}

/** Org card extras (D03 §D.1): description, Enrich org, review banner, news switch, RSS feed, company news. */
function orgExtras(id: string): HTMLElement {
  const root = h('div', { class: 'c-orgx', 'data-testid': 'org-extras' });
  newsShown = 10;
  const redrawCard = (field: string) => {
    // The property strip shows industry and website; redraw the card so it shows the accepted value.
    if ((field === 'industry' || field === 'website') && !docBusy()) render(false);
  };
  const decide = async (ps: EnrichmentProposal[], accept: boolean): Promise<void> => {
    const m = model!;
    const o = m.orgByEntity.get(id);
    if (!o || !ps.length) return;
    const now = new Date().toISOString();
    const ws: MergeWrite[] = [];
    const undo: MergeWrite[] = [];
    const orgPatch: Record<string, unknown> = {};
    const orgBack: Record<string, unknown> = {};
    for (const p of ps) {
      const known = p.field in FACT_LABEL;
      if (accept && known) {
        orgPatch[p.field] = p.value;
        orgBack[p.field] = proposalCurrent(o, p.field);
      }
      ws.push({ op: 'update', collection: COLLECTIONS.enrichment, id: p.id, data: accept ? { status: known ? 'applied' : 'accepted', decided_at: now, ...(known ? { applied_at: now } : {}) } : { status: 'rejected', decided_at: now } });
      undo.push({ op: 'update', collection: COLLECTIONS.enrichment, id: p.id, data: { status: 'proposed', decided_at: '', applied_at: '' } });
    }
    if (Object.keys(orgPatch).length) {
      ws.unshift({ op: 'update', collection: COLLECTIONS.organizations, id: o.id, data: orgPatch });
      undo.unshift({ op: 'update', collection: COLLECTIONS.organizations, id: o.id, data: orgBack });
    }
    const what = ps.length === 1 ? (FACT_LABEL[ps[0]!.field] ?? ps[0]!.field).toLowerCase() : `${ps.length} facts`;
    try {
      await runWrites(ws);
    } catch (err) {
      toast(`Couldn't save (${err instanceof BridgeError ? err.code : 'UNKNOWN'}). Nothing changed.`, 'error');
      return;
    }
    paint('review');
    for (const f of Object.keys(orgPatch)) redrawCard(f);
    toast(accept ? `Accepted ${what}.` : `Rejected ${what}.`, 'ok', {
      label: 'Undo',
      run: () => void runWrites(undo).then(() => (paint('review'), Object.keys(orgPatch).forEach(redrawCard))).catch(() => toast("Couldn't undo.", 'error')),
    });
  };

  function paint(focusKey?: string): void {
    const m = model!;
    const e = m.entities.get(id);
    const o = m.orgByEntity.get(id);
    root.replaceChildren();
    if (!e || !o) return;
    const out: Node[] = [];
    if (o.description?.trim()) out.push(h('p', { class: 'c-notes', 'data-testid': 'org-description', text: o.description.trim() }));

    // Enrich org (writes a request stamp; the Mini PC does the lookup, ADR-003)
    const requested = o.enrich_requested_at ? Date.parse(o.enrich_requested_at) : NaN;
    const queued = Number.isFinite(requested) && Date.now() - requested < QUEUED_MS && (!o.enriched_at || o.enrich_requested_at! > o.enriched_at);
    const enrich = h('button', { type: 'button', 'data-testid': 'enrich-org', 'data-k': 'enrich', disabled: queued, 'aria-busy': queued ? 'true' : null }, GLYPH.sparkle!(), queued ? ' Enriching…' : ' Enrich org');
    enrich.addEventListener('click', () => {
      enrich.disabled = true;
      const stamp = new Date().toISOString();
      void runWrites([{ op: 'update', collection: COLLECTIONS.organizations, id: o.id, data: { enrich_requested_at: stamp } }])
        .then(() => {
          say('Looking up public sources');
          paint('enrich');
        })
        .catch((err) => {
          enrich.disabled = false;
          toast(`Couldn't ask for a refresh (${err instanceof BridgeError ? err.code : 'UNKNOWN'}).`, 'error');
        });
    });
    const enrichedNote = queued ? 'Queued for Mini PC refresh' : o.enriched_at ? `Last enriched ${sinceText(String(o.enriched_at).slice(0, 10), m.today)}` : '';
    out.push(h('div', { class: 'c-actions' }, enrich));
    if (enrichedNote) out.push(h('p', { class: 'c-sub', 'data-testid': 'enrich-status', text: enrichedNote }));

    // Review banner
    const proposals = proposedFactsFor(m, id);
    if (proposals.length) {
      const toggle = h('button', { type: 'button', 'data-k': 'review', 'aria-expanded': String(reviewOpen), 'aria-controls': reviewOpen ? 'enrich-review' : null, 'data-testid': 'enrich-review-toggle', onclick: () => ((reviewOpen = !reviewOpen), paint('review')) }, reviewOpen ? 'Hide' : 'Review');
      out.push(h('div', { class: 'c-notice c-enrich', role: 'group', 'aria-label': 'New facts', 'data-testid': 'enrich-banner' }, h('span', { class: 'c-spark' }, GLYPH.sparkle!()), h('strong', { text: ` New facts found for ${e.title} (${proposals.length}) ` }), toggle));
      if (reviewOpen) {
        const emptyOnes = proposals.filter((p) => p.field in FACT_LABEL && !proposalCurrent(o, p.field));
        const list = h('ul', { class: 'c-list c-props', id: 'enrich-review', 'data-testid': 'enrich-list' });
        for (const p of proposals) {
          const label = FACT_LABEL[p.field] ?? p.field;
          const cur = proposalCurrent(o, p.field);
          const known = p.field in FACT_LABEL;
          const value = h('p', { class: 'c-prop-val', text: p.value });
          const longText = p.value.length > 160;
          const more = longText ? h('button', { type: 'button', class: 'c-link' }, 'Show more') : null;
          if (longText) value.classList.add('c-clamp4');
          more?.addEventListener('click', () => {
            const clamped = value.classList.toggle('c-clamp4');
            more.textContent = clamped ? 'Show more' : 'Show less';
          });
          list.append(
            h('li', { class: 'c-prop', 'data-field': p.field },
              h('strong', { text: label }),
              known ? h('p', { class: 'c-sub', text: `Current: ${cur || 'Empty'}` }) : null,
              h('p', { class: 'c-sub c-prop-lab', text: 'Proposed:' }),
              value,
              more,
              known && cur && cur !== p.value ? h('p', { class: 'c-warn' }, h('span', { 'aria-hidden': 'true', text: '▲ ' }), 'Replaces your value') : null,
              h('p', { class: 'c-sub', text: `from ${p.source}` }),
              h('div', { class: 'c-actions' },
                h('button', { type: 'button', class: 'c-primary', 'aria-label': `Accept ${label.toLowerCase()}`, onclick: () => void decide([p], true) }, 'Accept'),
                h('button', { type: 'button', 'aria-label': `Reject ${label.toLowerCase()}`, onclick: () => void decide([p], false) }, 'Reject'))),
          );
        }
        out.push(list);
        if (proposals.length >= 3 && emptyOnes.length)
          out.push(h('div', { class: 'c-actions' }, h('button', { type: 'button', 'data-testid': 'accept-all-facts', 'aria-label': `Accept all ${emptyOnes.length} facts that fill empty fields`, onclick: () => void decide(emptyOnes, true) }, 'Accept all')));
      }
    }

    // Company news switch and RSS feed
    out.push(
      newsSwitch(!!o.news_enabled, () => {
        void runWrites([{ op: 'update', collection: COLLECTIONS.organizations, id: o.id, data: { news_enabled: !o.news_enabled } }])
          .then(() => {
            say(o.news_enabled ? 'Company news is off' : 'Company news is on');
            paint('switch');
          })
          .catch((err) => toast(`Couldn't save (${err instanceof BridgeError ? err.code : 'UNKNOWN'}).`, 'error'));
      }),
    );
    const rss = h('input', { id: 'org-rss', value: o.rss_url ?? '', maxLength: 500, autocomplete: 'off', inputMode: 'url', placeholder: 'https://example.com/feed.xml', 'data-testid': 'rss-input' });
    const rssErr = h('p', { class: 'c-error', hidden: true });
    const rssHost = (): string => {
      try {
        return new URL(rss.value).hostname;
      } catch {
        return '';
      }
    };
    const rssNote = h('p', { class: 'c-sub', text: rssHost() ? `Feed host: ${rssHost()}` : '' });
    rss.addEventListener('change', () => {
      const v = rss.value.trim();
      if (v && !/^https:\/\//i.test(v)) {
        rssErr.textContent = 'Use an https:// address.';
        rssErr.hidden = false;
        return;
      }
      rssErr.hidden = true;
      if (v === (o.rss_url ?? '')) return;
      void runWrites([{ op: 'update', collection: COLLECTIONS.organizations, id: o.id, data: { rss_url: v } }])
        .then(() => {
          rssNote.textContent = rssHost() ? `Feed host: ${rssHost()}` : '';
          say('RSS feed saved');
        })
        .catch((err) => toast(`Couldn't save (${err instanceof BridgeError ? err.code : 'UNKNOWN'}).`, 'error'));
    });
    out.push(h('div', { class: 'c-field' }, h('label', { class: 'c-label', for: 'org-rss', text: 'RSS feed' }), rss, rssErr, rssNote));

    // Company news
    if (o.news_enabled) {
      const items = orgNewsFor(m, id).slice(0, 50);
      const sec = h('section', { 'aria-labelledby': 'org-news-h', 'data-testid': 'org-news' }, h('h3', { id: 'org-news-h', text: 'Company news' }));
      if (!items.length) sec.append(h('p', { class: 'c-empty', text: "No headlines yet. We'll look again soon." }));
      else {
        sec.append(newsList(m, items.slice(0, newsShown)));
        if (items.length > newsShown) sec.append(h('button', { type: 'button', 'data-k': 'more', onclick: () => ((newsShown = 50), paint('more')) }, 'Show more'));
      }
      out.push(sec);
    }
    root.append(...out);
    if (focusKey) {
      const key = focusKey === 'switch' ? '.c-switch' : `[data-k="${focusKey}"]`;
      (root.querySelector<HTMLElement>(key) ?? root.querySelector<HTMLElement>('[data-k="enrich"]'))?.focus();
    }
  }
  paint();
  return root;
}

/** "News since last touch" on a person's card, directly after the note and Links line (D03 §D.2). */
function newsSinceTouchSection(m: Model, personId: string): Node[] | null {
  const r = orgNewsSinceTouch(m, personId);
  if (r.mode === 'no_org') return null;
  const org = r.orgTitle ?? 'this organization';
  const count = r.items.length;
  const listing = r.mode === 'since_touch' || r.mode === 'latest';
  const summary = h('summary', { text: `News since last touch${listing && count ? ` · ${count}` : ''}`, 'aria-label': listing && count ? `News since last touch, ${count} new ${count === 1 ? 'headline' : 'headlines'}` : null });
  const details = h('details', { class: 'c-more c-news', 'data-testid': 'news-since-touch', open: listing && count > 0 }, summary);
  if (listing && count) {
    details.append(
      h('p', { class: 'c-sub', text: r.mode === 'since_touch' ? `Since your last touch, ${sinceText(r.lastTouch, m.today)}` : 'Latest headlines (no touch logged yet)' }),
      newsList(m, r.items),
    );
  } else if (r.mode === 'caught_up') {
    details.append(h('p', { class: 'c-sub c-caught', 'data-testid': 'news-caught-up' }, h('span', { 'aria-hidden': 'true', text: '✓ ' }), r.lastTouch ? `You're all caught up. Nothing new at ${org} since ${sinceText(r.lastTouch, m.today)}.` : `No headlines yet at ${org}. We'll look again soon.`));
    if (r.latest.length) {
      const slot = h('div', { 'data-testid': 'news-latest' });
      const btn = h('button', { type: 'button', 'data-testid': 'show-latest' }, 'Show latest headlines');
      btn.addEventListener('click', () => {
        slot.replaceChildren(newsList(m, r.latest));
        btn.remove();
      });
      details.append(btn, slot);
    }
  } else if (r.mode === 'disabled' && r.orgEntityId) {
    const o = m.orgByEntity.get(r.orgEntityId);
    details.append(h('p', { class: 'c-sub', text: `Turn on company news for ${org} to see headlines here.` }));
    if (o) {
      details.append(
        h('button', { type: 'button', class: 'c-primary', 'data-testid': 'news-turn-on', onclick: () => {
          void runWrites([{ op: 'update', collection: COLLECTIONS.organizations, id: o.id, data: { news_enabled: true } }])
            .then(() => {
              if (!docBusy()) render(false);
              toast(`Company news is on for ${org}.`, 'ok', {
                label: 'Undo',
                run: () => void runWrites([{ op: 'update', collection: COLLECTIONS.organizations, id: o.id, data: { news_enabled: false } }]).then(() => !docBusy() && render(false)).catch(() => toast("Couldn't undo.", 'error')),
              });
            })
            .catch((err) => toast(`Couldn't save (${err instanceof BridgeError ? err.code : 'UNKNOWN'}).`, 'error'));
        } }, 'Turn on'),
      );
    }
  }
  return [details];
}

// ------------------------------------------------------------------ settings: sending accounts (0.4.0)
// Neither Gmail nor Outlook lets another app pick the sending account, so the card reminds you
// which From to set (D10 2026-11-29). 0.4.0's web openers are read as the apps.
const OPENERS: [Identity['opener'], string][] = [['gmail_app', 'Gmail app'], ['outlook_app', 'Outlook app'], ['mailto', 'Default mail app']];
const openerLabel = (o: Identity['opener']) => ({ gmail: 'Gmail app', outlook: 'Outlook app', default: 'Default mail app' })[openerApp(o)];
// ------------------------------------------------------------------ calendar: add or update (0.7.0)
/** Add a calendar address to an existing card, then open it. */
async function attachEmail(m: Model, entityId: string, email: string, btn: HTMLButtonElement | null): Promise<void> {
  const rec = addEmailWrite(m, entityId, email);
  const title = m.entities.get(entityId)?.title ?? 'the contact';
  if (!rec) {
    toast(`${title} already has ${email}.`);
    pendingAddEmail = null;
    go({ name: 'card', id: entityId }, view.name === 'card' ? false : true);
    return;
  }
  if (btn) btn.disabled = true;
  try {
    applyLocal({ newPoint: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.points, rec)).record });
    pendingAddEmail = null;
    toast(`Added ${email} to ${title}.`);
    go({ name: 'card', id: entityId }, view.name === 'card' ? false : true);
  } catch (err) {
    if (btn) btn.disabled = false;
    toast(`Couldn't add the email (${(err as Error).message}).`, 'error');
  }
}
function addEmailNotice(m: Model, id: string, email: string): HTMLElement {
  return h('div', { class: 'c-notice', role: 'note', 'data-testid': 'add-email' },
    h('p', { text: `From your calendar: add ${email} to ${m.entities.get(id)?.title ?? 'this card'}?` }),
    h('div', { class: 'c-actions' },
      h('button', { type: 'button', class: 'c-primary', onclick: (ev: Event) => void attachEmail(m, id, email, ev.currentTarget as HTMLButtonElement) }, 'Add email'),
      h('button', { type: 'button', onclick: () => ((pendingAddEmail = null), render(false)) }, 'Not now')));
}
/** "Already in Contacts?": likely matches first, then a search; tapping one adds the address to that card. */
function updateExisting(m: Model, prefill: NewContactPrefill): Node[] {
  if (!prefill.email) return [];
  const list = h('ul', { class: 'c-list c-compact', 'data-testid': 'update-existing' });
  const row = (eid: string, why: string) => h('li', null, h('button', { type: 'button', class: 'c-row', onclick: (ev: Event) => void attachEmail(m, eid, prefill.email, ev.currentTarget as HTMLButtonElement) },
    h('span', { class: 'c-row-title', text: `Add to ${m.entities.get(eid)!.title}` }), h('span', { class: 'c-row-sub', text: why })));
  const fill = (q: string) => {
    const hits = q.trim()
      ? search(m, q, { kinds: ['person'], limit: 8 }).map((x) => row(x.entity.id, x.subtitle))
      : similarPeople(m, prefill.name, prefill.email).map((x) => row(x.id, x.why));
    list.replaceChildren(...hits);
  };
  const input = h('input', { id: 'u-search', type: 'search', placeholder: 'Search people', autocomplete: 'off' });
  input.addEventListener('input', () => fill(input.value));
  fill('');
  return [h('h3', { text: 'Or update someone already in Contacts' }), h('p', { class: 'c-sub', text: `Adds ${prefill.email} to their card.` }), field('u-search', 'Find a person', input), list];
}

// ------------------------------------------------------------------ building out (0.7.0)
/** Leave the add-linked form: back to where it was opened, the graph reopening on `focus`. */
function leaveLink(focus: string | null): void {
  const from = view.name === 'link' ? view : null;
  view = history.pop() ?? { name: 'today' };
  render(false);
  if (from?.back === 'graph') openGraph(focus ?? undefined);
}

/**
 * "+ Add linked…" (graph side panel, card) and "+ Add" (People): a name, a type and how it
 * connects. A name that is already in Contacts is linked rather than duplicated.
 */
function renderLink(m: Model, fromId: string | null, backTo: 'graph' | 'app'): Node[] {
  const from = fromId ? m.entities.get(fromId) : undefined;
  let kind: AddKind = from?.kind === 'person' ? 'organization' : 'person';
  const name = h('input', { name: 'name', maxLength: 200, autocomplete: 'off' });
  let nameOptions: string[] = [];
  const kindSel = h('select', { name: 'kind', id: 'l-kind', class: 'c-inline-select' }, ...ADD_KINDS.map(([k, l]) => h('option', { value: k, text: l, selected: k === kind })));
  const relSel = h('select', { name: 'relation', id: 'l-rel', class: 'c-inline-select' });
  const hint = h('p', { class: 'c-sub', 'data-testid': 'link-hint', 'aria-live': 'polite' });
  const fillNames = () => {
    const kinds = kind === 'organization' ? ['organization', 'group'] : [kind];
    const list = [...m.entities.values()].filter((e) => kinds.includes(e.kind) && !e.is_ghost).map((e) => e.title).sort((a, b) => a.localeCompare(b));
    nameOptions = list;
  };
  const fillRel = () => {
    const rels = from ? linkRelations(from.kind, kind) : [];
    relSel.replaceChildren(...rels.map((r) => h('option', { value: r, text: RELATION_LABEL[r] ?? r.replace(/_/g, ' ') })));
  };
  const updateHint = () => {
    const plan = planLinkedAdd(m, fromId, name.value || 'x', kind, relSel.value);
    hint.textContent = name.value.trim() && plan.ok && plan.existing ? `${m.entities.get(plan.existing)!.title} is already in Contacts: it will be linked, not added again.` : '';
  };
  kindSel.addEventListener('change', () => {
    kind = kindSel.value as AddKind;
    fillNames();
    fillRel();
    updateHint();
  });
  name.addEventListener('input', updateHint);
  relSel.addEventListener('change', updateHint);
  fillNames();
  fillRel();
  const form = h(
    'form',
    { class: 'c-form', 'data-testid': 'link-form', 'aria-label': from ? `Add linked to ${from.title}` : 'Add to Contacts' },
    field('l-name', 'Name', name),
    h('div', { class: 'c-field' }, h('label', { for: 'l-kind', class: 'c-label', text: 'Type' }), kindSel),
    from ? h('div', { class: 'c-field' }, h('label', { for: 'l-rel', class: 'c-label', text: `How they connect to ${from.title}` }), relSel) : null,
    hint,
    h('div', { class: 'c-actions' }, h('button', { type: 'submit', class: 'c-primary' }, 'Save'), h('button', { type: 'button', onclick: () => leaveLink(fromId) }, 'Cancel')),
  );
  attachCombobox(name, () => nameOptions, { onPick: updateHint });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const plan = planLinkedAdd(m, fromId, name.value, kind, relSel.value);
    if (!plan.ok) return toast(plan.error, 'error');
    let target = plan.existing ?? '';
    void write(form, async () => {
      if (!target) {
        const ent = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.entities, { kind, kind_source: 'default', title: plan.title, title_key: plan.title.toLowerCase() })).record;
        target = String(ent.id);
        applyLocal({ newEntity: ent });
        if (kind === 'person') applyLocal({ newPerson: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.people, { entity: target, display_name: plan.title })).record });
        if (kind === 'organization') applyLocal({ newOrg: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.organizations, { entity: target, name: plan.title })).record });
      }
      if (plan.edge) {
        const edge = plan.edge(target);
        applyLocal({ newEdge: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.edges, edge)).record });
        if (kind === 'organization' && edge.relation === 'works_at' && from?.kind === 'person') {
          const p = model!.personByEntity.get(from.id);
          if (p && !p.current_org) {
            await sa.data.update(COLLECTIONS.people, p.id, { current_org: target });
            applyLocal({ person: { id: p.id, patch: { current_org: target } } });
          }
        }
        if (kind === 'person' && edge.relation === 'works_at' && from && from.kind === 'organization') {
          const p = model!.personByEntity.get(target);
          if (p && !p.current_org) {
            await sa.data.update(COLLECTIONS.people, p.id, { current_org: from.id });
            applyLocal({ person: { id: p.id, patch: { current_org: from.id } } });
          }
        }
      }
    }, plan.existing ? 'Linked.' : 'Added.').then((ok) => {
      if (!ok) return;
      if (backTo === 'graph') leaveLink(target);
      else {
        go({ name: 'card', id: target }, false);
        if (from) {
          trailFor = target;
          render(false);
        }
      }
    });
  });
  queueMicrotask(() => name.focus());
  return [h('button', { type: 'button', class: 'c-back', onclick: () => leaveLink(fromId) }, '← Back'), heading(from ? `Add linked to ${from.title}` : 'Add to Contacts'), form];
}

/** New contact, prefilled from a calendar attendee (0.4.3). Saves an entity, a person and the email. */
function renderNew(prefill: NewContactPrefill): Node[] {
  const name = h('input', { name: 'name', maxLength: 200, autocomplete: 'off', value: prefill.name });
  const email = h('input', { name: 'email', type: 'email', maxLength: 254, autocomplete: 'off', value: prefill.email });
  const form = h('form', { class: 'c-form', 'data-testid': 'new-form', 'aria-label': 'New contact' },
    field('n-name', 'Name', name), field('n-email', 'Email (optional)', email),
    h('div', { class: 'c-actions' }, h('button', { type: 'submit', class: 'c-primary' }, 'Save'), h('button', { type: 'button', onclick: () => back() }, 'Cancel')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const w = newContactWrites(name.value, email.value);
    if (!w.ok) return toast(w.error, 'error');
    let entityId = '';
    void write(form, async () => {
      const ent = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.entities, w.entity)).record;
      entityId = String(ent.id);
      const person = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.people, w.person(entityId))).record;
      const point = w.point ? (await sa.data.create<Record<string, unknown>>(COLLECTIONS.points, w.point(entityId))).record : null;
      applyLocal({ newEntity: ent, newPerson: person, ...(point ? { newPoint: point } : {}) });
    }, 'Contact added.').then((ok) => ok && go({ name: 'card', id: entityId }, false));
  });
  queueMicrotask(() => name.focus());
  return [heading(prefill.email ? 'Add or update contact' : 'New contact'), form, ...(model ? updateExisting(model, prefill) : [])];
}

// ------------------------------------------------------------------ networks and contexts (0.5.0)
/** The lens: All · Work · Professional · Personal, or one context. Hidden until contexts exist. */
function lensControl(m: Model): HTMLElement | null {
  if (!m.contexts.length) return null;
  const value = lens.context ? `c:${lens.context}` : lens.network ? `n:${lens.network}` : '';
  const sel = h('select', { id: 'lens', class: 'c-inline-select', 'data-testid': 'lens' },
    h('option', { value: '', text: 'All networks', selected: !value }),
    ...(['work', 'professional', 'personal'] as const).map((n) => h('option', { value: `n:${n}`, text: NETWORK_LABEL[n], selected: value === `n:${n}` })),
    ...m.contexts.map((c) => h('option', { value: `c:${c.id}`, text: `  ${contextLabel(c)}`, selected: value === `c:${c.id}` })));
  sel.addEventListener('change', () => {
    const v = sel.value;
    lens = v.startsWith('c:') ? { network: null, context: v.slice(2) } : v.startsWith('n:') ? { network: v.slice(2) as Lens['network'], context: null } : ALL_LENS;
    render(false);
  });
  return h('div', { class: 'c-lens' }, h('label', { for: 'lens', class: 'c-label c-sr', text: 'Network' }), sel);
}

/**
 * Calendar context (0.12.0): Work · Personal · Family · Events, one tap each, several allowed. A suggestion read
 * from the person's network contexts shows pressed with a note and is saved only when the owner taps.
 */
function lifeContextChips(m: Model, id: string): HTMLElement {
  const v = lifeContextsOf(m, id);
  const sub = v.source === 'suggested' ? 'Suggested from their network context. Tap to keep or change.' : v.source === 'none' ? 'Not set. Agenda will list people with the same context first.' : '';
  return h('div', { class: 'c-life', role: 'group', 'aria-labelledby': 'life-h', 'aria-describedby': sub ? 'life-sub' : null, 'data-testid': 'life-context', 'data-source': v.source },
    h('span', { id: 'life-h', class: 'c-life-h', text: 'Calendar context' }),
    h('div', { class: 'c-chips' },
      ...LIFE_CONTEXTS.map((k) => h('button', { type: 'button', class: `c-life-chip life-${k}`, 'aria-pressed': v.contexts.includes(k) ? 'true' : 'false', 'data-testid': `life-${k}`, onclick: () => void setLifeContexts(m, id, toggleLifeContext(v.contexts, k), k) },
        h('span', { class: 'c-life-dot', 'aria-hidden': 'true' }), LIFE_CONTEXT_LABEL[k]))),
    sub ? h('p', { id: 'life-sub', class: 'c-row-sub', text: sub }) : null);
}

async function setLifeContexts(m: Model, id: string, next: LifeContext[], tapped: LifeContext): Promise<void> {
  const e = m.entities.get(id);
  if (!e) return;
  const tags = withLifeContexts(e.tags, next);
  try {
    await sa.data.update(COLLECTIONS.entities, id, { tags });
    applyLocal({ entity: { id, patch: { tags } } });
    toast(next.length ? `Calendar context: ${next.map((k) => LIFE_CONTEXT_LABEL[k]).join(', ')}.` : 'Calendar context cleared.');
    render(false);
    document.querySelector<HTMLElement>(`[data-testid="life-${tapped}"]`)?.focus();
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
    toast(`Couldn't save the calendar context (${code}). ${(err as Error).message}`, 'error');
  }
}

/** The notice on a person's card: their context, and which account and channel to use. Nothing is chosen for you (ADR-007 §2.1). */
function contextNotice(m: Model, id: string): Node[] {
  if (!m.contexts.length) return [];
  const ctx = primaryContext(m, id);
  const edit = h('button', { type: 'button', class: 'c-link', onclick: () => go({ name: 'card', id, mode: 'contexts' }, false) }, ctx ? 'Change' : 'Set context');
  if (!ctx) {
    const s = suggestContext(m, id);
    return [h('div', { class: 'c-notice', 'data-testid': 'context-notice' },
      h('span', { text: s ? `Suggested context: ${contextLabel(s)}. ` : 'No context yet. ' }),
      s ? h('button', { type: 'button', class: 'c-link', onclick: () => void setMemberships(m, id, [s.id], s.id) }, 'Use it') : null,
      s ? ' · ' : null, edit)];
  }
  const acct = ctx.identity ? m.identities.find((i) => i.id === ctx.identity) : null;
  const others = (m.memberships.get(id) ?? []).filter((x) => x.context !== ctx.id).map((x) => m.contexts.find((c) => c.id === x.context)).filter((c): c is Context => !!c);
  return [h('div', { class: 'c-notice', 'data-testid': 'context-notice' },
    h('strong', { text: contextLabel(ctx) }),
    ctx.guidance ? h('span', { text: ` · ${ctx.guidance}` }) : null,
    acct ? h('span', { text: ` · Use: ${acct.label}` }) : null,
    others.length ? h('span', { class: 'c-row-sub', text: ` Also: ${others.map(contextLabel).join(', ')}` }) : null,
    ' ', edit)];
}

async function setMemberships(m: Model, personId: string, contextIds: string[], primaryId: string | null): Promise<boolean> {
  const current = m.memberships.get(personId) ?? [];
  try {
    for (const x of current) if (!contextIds.includes(x.context)) {
      await sa.data.delete(COLLECTIONS.memberships, x.id);
      applyLocal({ deleteMembership: x.id });
    }
    for (const cid of contextIds) {
      const primary = cid === (primaryId ?? contextIds[0]);
      const have = current.find((x) => x.context === cid);
      if (!have) {
        const res = await sa.data.create<Record<string, unknown>>(COLLECTIONS.memberships, { person: personId, context: cid, primary });
        applyLocal({ newMembership: res.record });
      } else if (!!have.primary !== primary) {
        await sa.data.update(COLLECTIONS.memberships, have.id, { primary });
        applyLocal({ membership: { id: have.id, patch: { primary } } });
      }
    }
    toast('Contexts saved.');
    render(false);
    return true;
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
    toast(`Couldn't save contexts (${code}). ${(err as Error).message}`, 'error');
    return false;
  }
}

function contextsForm(m: Model, personId: string): HTMLElement {
  const mine = m.memberships.get(personId) ?? [];
  const primary = (mine.find((x) => x.primary) ?? mine[0])?.context ?? null;
  const rows = m.contexts.map((c) => {
    const box = h('input', { type: 'checkbox', id: `ctx-${c.id}`, checked: mine.some((x) => x.context === c.id) });
    const radio = h('input', { type: 'radio', name: 'primary', value: c.id, 'aria-label': `Primary: ${contextLabel(c)}`, checked: c.id === primary });
    return { c, box, radio, row: h('div', { class: 'c-ctx-row' }, box, h('label', { for: `ctx-${c.id}`, text: contextLabel(c) }), h('span', { class: 'c-row-sub', text: 'primary' }), radio) };
  });
  const form = h('form', { class: 'c-form', 'data-testid': 'contexts-form', 'aria-label': 'Contexts' },
    h('p', { class: 'c-sub', text: 'Tick every context this person belongs to; the primary one is shown on the card.' }),
    ...rows.map((r) => r.row),
    h('div', { class: 'c-actions' }, h('button', { type: 'submit', class: 'c-primary' }, 'Save'), h('button', { type: 'button', onclick: () => go({ name: 'card', id: personId }, false) }, 'Cancel')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const ids = rows.filter((r) => r.box.checked).map((r) => r.c.id);
    const p = rows.find((r) => r.radio.checked && r.box.checked)?.c.id ?? ids[0] ?? null;
    void setMemberships(m, personId, ids, p).then((ok) => ok && go({ name: 'card', id: personId }, false));
  });
  return form;
}

/** Settings → Contexts: set up the plan's seven, rename, guidance, suggested account, linked organizations. */
function contextsSettings(m: Model): Node[] {
  const out: Node[] = [h('h3', { text: 'Contexts' })];
  if (!m.contexts.length) {
    const btn = h('button', { type: 'button', class: 'c-primary', 'data-testid': 'seed-contexts' }, 'Set up contexts');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        for (const c of SEED_CONTEXTS) applyLocal({ newContext: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.contexts, { ...c, orgs: [] })).record });
        toast('Contexts set up. Link each one to its organizations below.');
        render(false);
      } catch (err) {
        btn.disabled = false;
        toast(`Couldn't set up contexts. ${(err as Error).message}`, 'error');
      }
    });
    out.push(h('p', { class: 'c-sub', text: 'Work › USCD, Professional › FMCG, Job search, Baypath, Milford and General, and Personal (from the plan). You can rename them after.' }), btn);
    return out;
  }
  for (const c of m.contexts) {
    const orgs = (c.orgs ?? []).map((o) => m.entities.get(o)).filter((e): e is Entity => !!e);
    const guidance = h('input', { value: c.guidance ?? '', maxLength: 300, 'aria-label': `Notice for ${contextLabel(c)}` });
    const acct = h('select', { class: 'c-inline-select', 'aria-label': `Account to name for ${contextLabel(c)}` },
      h('option', { value: '', text: 'No account named', selected: !c.identity }),
      ...m.identities.map((i) => h('option', { value: i.id, text: i.label, selected: i.id === c.identity })));
    const orgInput = h('input', { type: 'search', placeholder: 'Add an organization…', 'aria-label': `Add an organization to ${contextLabel(c)}`, autocomplete: 'off' });
    const orgResults = h('ul', { class: 'c-list c-compact' });
    const save = async (patch: Record<string, unknown>, msg: string) => {
      try {
        await sa.data.update(COLLECTIONS.contexts, c.id, patch);
        applyLocal({ context: { id: c.id, patch } });
        toast(msg);
        render(false);
      } catch (err) {
        toast(`Couldn't save (${(err as Error).message}).`, 'error');
      }
    };
    const filterOrgs = () => {
      const q = orgInput.value.trim();
      if (q) contextOrgQuery.set(c.id, orgInput.value); else contextOrgQuery.delete(c.id);
      orgResults.replaceChildren(...(q ? search(m, q, { kinds: ['organization'], limit: 6 }) : []).filter((x) => !(c.orgs ?? []).includes(x.entity.id)).map((x) =>
        h('li', null, h('button', { type: 'button', class: 'c-row', onclick: () => { contextOrgQuery.delete(c.id); void save({ orgs: [...(c.orgs ?? []), x.entity.id] }, `${x.entity.title} added to ${c.name}.`); } }, h('span', { class: 'c-row-title', text: x.entity.title }), h('span', { class: 'c-row-sub', text: 'Add' })))));
    };
    orgInput.addEventListener('input', filterOrgs);
    const savedQuery = contextOrgQuery.get(c.id);
    if (savedQuery) { orgInput.value = savedQuery; filterOrgs(); }
    const det = h('details', { class: 'c-form', 'data-context': c.id },
      h('summary', null, h('strong', { text: contextLabel(c) }), h('span', { class: 'c-row-sub', text: ` · ${orgs.length} organization${orgs.length === 1 ? '' : 's'}` })),
      h('div', { class: 'c-field' }, h('p', { class: 'c-label', text: 'Notice on the card' }), guidance, h('button', { type: 'button', onclick: () => void save({ guidance: guidance.value.trim() }, 'Notice saved.') }, 'Save notice')),
      h('div', { class: 'c-field' }, h('p', { class: 'c-label', text: 'Account to name in the notice' }), acct),
      h('div', { class: 'c-field' }, h('p', { class: 'c-label', text: 'Organizations (their people are suggested for this context)' }),
        h('ul', { class: 'c-list c-compact' }, ...orgs.map((o) => h('li', null, h('div', { class: 'c-row c-static' }, h('span', { class: 'c-row-title', text: o.title })),
          h('button', { type: 'button', class: 'c-link', 'aria-label': `Remove ${o.title} from ${c.name}`, onclick: () => void save({ orgs: (c.orgs ?? []).filter((x) => x !== o.id) }, `${o.title} removed.`) }, 'Remove')))),
        orgInput, orgResults));
    det.open = openContexts.has(c.id);
    det.addEventListener('toggle', () => { if (det.open) openContexts.add(c.id); else openContexts.delete(c.id); });
    out.push(det);
    acct.addEventListener('change', () => void save({ identity: acct.value }, 'Account saved.'));
  }
  return out;
}

/** People with no context yet and what the plan's rules suggest (§2.3); Nick confirms (E1.2). */
function suggestionsSection(m: Model): Node[] {
  if (!m.contexts.length) return [];
  const rows = [...m.entities.values()].filter((e) => e.kind === 'person' && !e.is_ghost && !(m.memberships.get(e.id) ?? []).length).map((e) => ({ e, s: suggestContext(m, e.id) })).filter((x) => x.s);
  const out: Node[] = [h('h3', { text: `Suggested contexts (${rows.length})` })];
  if (!rows.length) return [...out, h('p', { class: 'c-sub', text: 'Everyone with a suggestion has a context.' })];
  const all = h('button', { type: 'button', class: 'c-primary', 'data-testid': 'accept-all' }, `Accept all ${rows.length}`);
  all.addEventListener('click', async () => {
    all.disabled = true;
    let done = 0;
    for (const x of rows) {
      try {
        applyLocal({ newMembership: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.memberships, { person: x.e.id, context: x.s!.id, primary: true })).record });
        done++;
        if (done % 25 === 0) all.textContent = `Saving… ${done} of ${rows.length}`;
      } catch {
        break;
      }
    }
    toast(`${done} of ${rows.length} contexts saved.`, done === rows.length ? 'ok' : 'error');
    render(false);
  });
  out.push(all, h('ul', { class: 'c-list c-compact', 'data-testid': 'suggestions' }, ...rows.slice(0, 200).map((x) => cardButton(x.e, `→ ${contextLabel(x.s!)}`))));
  if (rows.length > 200) out.push(h('p', { class: 'c-sub', text: `…and ${rows.length - 200} more (Accept all covers them).` }));
  return out;
}

// ------------------------------------------------------------------ phone contacts (0.5.0)
/** Search the phone's address book (consent once) and add a contact or the details Contacts lacks. */
function phonePanel(m: Model, initial: string, forPerson: string | null): HTMLElement {
  const input = h('input', { type: 'search', value: initial, placeholder: 'Name, number or email', 'aria-label': 'Search your phone contacts', autocomplete: 'off' });
  const results = h('ul', { class: 'c-list', 'data-testid': 'phone-results' });
  const status = h('p', { class: 'c-sub', 'aria-live': 'polite' });
  const run = async () => {
    const q = input.value.trim();
    if (q.length < 2) {
      status.textContent = 'Type at least two letters or digits.';
      return;
    }
    status.textContent = 'Searching your phone…';
    try {
      const r = await sa.call<{ contacts: PhoneContact[]; total: number; truncated: boolean }>('device.contacts.list', { query: q.slice(0, 100) }, { timeoutMs: 120_000 });
      const matches = r.contacts.map((c) => matchPhoneContact(m, c));
      status.textContent = r.total ? `${r.total} on your phone${r.truncated ? ` (first ${r.contacts.length})` : ''}.` : 'Nothing on your phone matches.';
      results.replaceChildren(...matches.map((x) => phoneRow(m, x, forPerson)));
    } catch (err) {
      const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
      status.textContent = code === 'UNKNOWN_METHOD' ? 'This version of Supra can’t read phone contacts; install the latest APK.' : `Couldn't read your phone contacts (${code}). ${(err as Error).message}`;
    }
  };
  const form = h('form', { class: 'c-phone-search', 'aria-label': 'Search your phone' }, input, h('button', { type: 'submit' }, 'Search'));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void run();
  });
  const wrap = h('div', { class: 'c-form', 'data-testid': 'phone-panel' }, form, status, results);
  if (forPerson) wrap.append(h('div', { class: 'c-actions' }, h('button', { type: 'button', onclick: () => go({ name: 'card', id: forPerson }, false) }, 'Done')));
  return wrap;
}

function phoneRow(m: Model, x: PhoneMatch, forPerson: string | null): HTMLElement {
  const target = forPerson ?? x.person?.id ?? null;
  const targetEntity = target ? m.entities.get(target) : null;
  const pts = (eid: string) => {
    const has = (ch: string[], v: string) => (m.points.get(eid) ?? []).some((p) => ch.includes(p.channel) && p.value_norm === v);
    return { phones: x.newPhones.filter((p) => !has(['phone', 'google_voice', 'whatsapp'], p)), emails: x.newEmails.filter((e) => !has(['email'], e)) };
  };
  const addDetails = async (eid: string, btn: HTMLButtonElement) => {
    btn.disabled = true;
    const { phones, emails } = pts(eid);
    try {
      for (const v of phones) applyLocal({ newPoint: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.points, { entity: eid, channel: 'phone', value: v, value_norm: v, is_valid: true, source: 'phone' })).record });
      for (const v of emails) applyLocal({ newPoint: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.points, { entity: eid, channel: 'email', value: v, value_norm: v, is_valid: true, source: 'phone' })).record });
      toast(`Added ${phones.length + emails.length} detail${phones.length + emails.length === 1 ? '' : 's'} to ${m.entities.get(eid)?.title ?? 'the contact'}.`);
      render(false);
    } catch (err) {
      btn.disabled = false;
      toast(`Couldn't add (${(err as Error).message}).`, 'error');
    }
  };
  const addNew = async (btn: HTMLButtonElement) => {
    btn.disabled = true;
    const title = readableName(x.contact.name.trim().slice(0, 300)) || x.newEmails[0] || x.newPhones[0] || 'Unnamed';
    try {
      const ent = (await sa.data.create<Record<string, unknown>>(COLLECTIONS.entities, { kind: 'person', title, title_key: title.toLowerCase() })).record;
      applyLocal({ newEntity: ent });
      applyLocal({ newPerson: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.people, { entity: ent.id, display_name: title.slice(0, 200) })).record });
      await addDetails(String(ent.id), btn);
      go({ name: 'card', id: String(ent.id) });
    } catch (err) {
      btn.disabled = false;
      toast(`Couldn't add the contact (${(err as Error).message}).`, 'error');
    }
  };
  const details = [...x.contact.phones, ...x.contact.emails].join(' · ');
  const li = h('li', { class: 'c-phone-row' }, h('div', { class: 'c-row c-static' }, h('span', { class: 'c-row-title', text: x.contact.name || '(no name)' }), h('span', { class: 'c-row-sub', text: details })));
  if (targetEntity) {
    const { phones, emails } = pts(targetEntity.id);
    const n = phones.length + emails.length;
    const how = x.person?.id === targetEntity.id && x.matchedBy ? `matches ${targetEntity.title} by ${x.matchedBy}` : `for ${targetEntity.title}`;
    li.append(h('p', { class: 'c-row-sub', text: n ? `${how}: ${n} new detail${n === 1 ? '' : 's'}` : `${how}: nothing new` }));
    if (n) {
      const b = h('button', { type: 'button', class: 'c-primary' }, `Add ${n} to ${targetEntity.title}`);
      b.addEventListener('click', () => void addDetails(targetEntity.id, b));
      li.append(b);
    }
  } else {
    const b = h('button', { type: 'button', class: 'c-primary' }, 'Add as a new contact');
    b.addEventListener('click', () => void addNew(b));
    li.append(h('p', { class: 'c-row-sub', text: 'Not in Contacts yet.' }), b);
  }
  return li;
}

// ------------------------------------------------------------------ export and vault (0.5.0)
function base64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function exportSection(m: Model): Node[] {
  const run = async (btn: HTMLButtonElement, kind: 'csv' | 'md') => {
    btn.disabled = true;
    try {
      const name = `contacts-${m.today}.${kind}`;
      const text = kind === 'csv' ? exportCsv(m) : exportMarkdown(m);
      const f = await sa.files.upload({ name, mime: kind === 'csv' ? 'text/csv' : 'text/markdown', dataBase64: base64Utf8(text), tags: ['contacts-export'] });
      const link = await sa.files.getUrl(f.id);
      await sa.nav.share({ title: name, url: link.url });
      toast(`${name} saved to your Supra files and shared.`);
    } catch (err) {
      const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
      toast(`Couldn't export (${code}). ${code === 'UNKNOWN_METHOD' ? 'Install the latest APK.' : (err as Error).message}`, 'error');
    } finally {
      btn.disabled = false;
    }
  };
  const csv = h('button', { type: 'button' }, 'Export CSV');
  const md = h('button', { type: 'button' }, 'Export Markdown');
  csv.addEventListener('click', () => void run(csv, 'csv'));
  md.addEventListener('click', () => void run(md, 'md'));
  return [h('h3', { text: 'Export' }), h('p', { class: 'c-sub', text: 'Everyone in Contacts as a spreadsheet (CSV) or a readable file (Markdown). Saved to your Supra files, then the share sheet opens with a link that works for a short while.' }), h('div', { class: 'c-actions' }, csv, md)];
}

/** Obsidian retired (Nick, 2026-12-02): record the cutover so the banner goes and the importer refuses old pushes. */
function vaultSection(m: Model): Node[] {
  const out: Node[] = [h('h3', { text: 'Obsidian vault' })];
  if (m.cutover) return [...out, h('p', { class: 'c-sub', 'data-testid': 'vault-status', text: 'Retired. Contacts is the source of truth; the importer refuses further pushes.' })];
  const btn = h('button', { type: 'button', 'data-testid': 'retire-vault' }, 'Mark the vault as retired');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      applyLocal({ newImport: (await sa.data.create<Record<string, unknown>>(COLLECTIONS.imports, { source: 'contacts-app', status: 'cutover', vault: 'Obsidian (retired, recorded in the app)' })).record });
      toast('The vault is recorded as retired.');
      render(false);
    } catch (err) {
      btn.disabled = false;
      toast(`Couldn't record it (${(err as Error).message}).`, 'error');
    }
  });
  return [...out, h('p', { class: 'c-sub', 'data-testid': 'vault-status', text: 'Not recorded as retired yet. Until it is, a push from the vault would replace edits made here.' }), btn];
}

const openContexts = new Set<string>();
const contextOrgQuery = new Map<string, string>();
let allOffArmed = false;
let allOffTimer: ReturnType<typeof setTimeout> | null = null;

/** Settings › Reach-out cadence (0.7.0): everyone Off at once, then People › Select to move people back in. */
function cadenceSettings(m: Model): Node[] {
  const people = [...m.personByEntity.keys()];
  const on = people.filter((eid) => cadenceKey(m, eid) !== '0').length;
  const armedLabel = `Tap again: turn off reach-outs for ${on} ${on === 1 ? 'person' : 'people'}`;
  const showArmed = (b: HTMLElement): void => { b.textContent = armedLabel; b.classList.add('c-danger'); };
  const btn = h('button', { type: 'button', 'data-testid': 'all-off', disabled: !on }, on ? `Set all ${on} to Off` : 'Everyone is Off');
  // Armed state lives at module level so a background re-render (sync) between the two taps doesn't disarm it.
  if (on && allOffArmed) showArmed(btn);
  btn.addEventListener('click', () => {
    if (!allOffArmed) {
      allOffArmed = true;
      if (allOffTimer) clearTimeout(allOffTimer);
      allOffTimer = setTimeout(() => { allOffArmed = false; allOffTimer = null; }, 5000);
      showArmed(btn);
      return;
    }
    allOffArmed = false;
    if (allOffTimer) { clearTimeout(allOffTimer); allOffTimer = null; }
    void bulkCadence(m, people, 0, btn);
  });
  return [
    h('h3', { text: 'Reach-out cadence' }),
    h('p', { class: 'c-sub', text: `${on} of ${people.length} people have a reach-out cadence. Turn everyone Off, then use People › Select to change cadence to bring people back a group at a time.` }),
    h('div', { class: 'c-actions' }, btn, h('button', { type: 'button', onclick: () => { selecting = new Set(); cadenceFilter = 'any'; go({ name: 'people' }); } }, 'Select people…')),
  ];
}

function renderSettings(m: Model): Node[] {
  const out: Node[] = [heading('Settings'), h('h3', { text: 'Sending accounts' }),
    h('p', { class: 'c-sub', text: 'Choose which account an email comes from on each card. Addresses stay in your Supra data, never in the app or the repo.' })];
  if (m.identities.length) {
    out.push(h('ul', { class: 'c-list', 'data-testid': 'identities' }, ...m.identities.map((acct) => h('li', null,
      h('div', { class: 'c-row c-static' },
        h('span', { class: 'c-row-title', text: acct.label }),
        h('span', { class: 'c-row-sub', text: `${acct.address} · ${openerLabel(acct.opener)}` })),
      h('button', { type: 'button', class: 'c-link', 'aria-label': `Remove ${acct.label}`, onclick: () => void sa.data.delete(COLLECTIONS.identities, acct.id).then(() => {
        applyLocal({ deleteIdentity: acct.id });
        toast(`Removed ${acct.label}.`);
        render(false);
      }) }, 'Remove')))));
  }
  const label = h('input', { name: 'label', maxLength: 100, autocomplete: 'off', placeholder: 'e.g. Baypath' });
  const address = h('input', { name: 'address', type: 'email', maxLength: 254, autocomplete: 'off', placeholder: 'you@example.com' });
  const opener = h('select', { name: 'opener', class: 'c-inline-select' }, ...OPENERS.map(([v, t]) => h('option', { value: v, text: t })));
  const form = h('form', { class: 'c-form', 'aria-label': 'Add a sending account', 'data-testid': 'identity-form' },
    field('id-label', 'Name', label), field('id-address', 'Email address', address),
    h('div', { class: 'c-field' }, h('label', { for: 'id-opener', class: 'c-label', text: 'Opens with' }), Object.assign(opener, { id: 'id-opener' })),
    h('div', { class: 'c-actions' }, h('button', { type: 'submit', class: 'c-primary' }, 'Add account')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const rec = { label: label.value.trim(), kind: 'email', address: address.value.trim().toLowerCase(), opener: opener.value, sort: m.identities.length };
    if (!rec.label || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(rec.address)) {
      toast('Enter a name and a valid email address.', 'error');
      return;
    }
    void write(form, async () => {
      const res = await sa.data.create<Record<string, unknown>>(COLLECTIONS.identities, rec);
      applyLocal({ newIdentity: res.record });
    }, `Added ${rec.label}.`).then((ok) => ok && render(false));
  });
  out.push(h('h3', { text: 'Add an account' }), form);
  out.push(...contextsSettings(m), ...suggestionsSection(m));
  out.push(h('h3', { text: 'Enrichment milestones' }),
    h('p', { class: 'c-sub', text: 'A calm progress card and a “Follow the trail” hint after you add a link, prior organization or interest. Off hides both.' }),
    h('button', { type: 'button', class: 'c-switch', role: 'switch', 'aria-checked': String(milestonesOn), 'data-testid': 'milestones-switch', onclick: () => { setMilestones(!milestonesOn); if (!milestonesOn) trailFor = null; render(false); document.querySelector<HTMLElement>('[data-testid="milestones-switch"]')?.focus(); } },
      h('span', { class: 'c-switch-state' }, milestonesOn ? GLYPH.check!() : null, milestonesOn ? 'On' : 'Off'),
      h('span', { class: 'c-switch-label', text: 'Enrichment milestones' })),
    ...milestonesCard(m));
  out.push(...cadenceSettings(m));
  out.push(h('h3', { text: 'Import from your phone' }), h('p', { class: 'c-sub', text: 'Search your phone\u2019s address book, then add a contact or the details Contacts doesn\u2019t have yet.' }), phonePanel(m, '', null));
  out.push(...exportSection(m), ...vaultSection(m));
  return out;
}

// ------------------------------------------------------------------ cleanup and lossless merge (P2-5 S1, D03 A.2-A.3, T-95)
type CleanupKey = 'dup' | 'names' | 'missing' | 'orphan';
type CleanupData = { dup: ReturnType<typeof findDuplicatePairs>; names: UnreadableName[]; missing: ReturnType<typeof findMissingDetails>; orphan: Entity[] };
let cleanup: CleanupKey | null = null;
let cleanupOpen = false;
const CLEANUP_CHIPS: [CleanupKey, string][] = [['dup', 'Duplicates'], ['names', 'Names'], ['missing', 'Missing details'], ['orphan', 'Orphaned orgs']];
const KIND_WORD: Record<string, string> = { person: 'Contact', organization: 'Organization', project: 'Project' };
const RAW_KEY = Object.fromEntries(Object.entries(COLLECTIONS).map(([k, v]) => [v, k])) as Record<string, keyof Raw>;
const recData = (rec: object): Record<string, unknown> => Object.fromEntries(Object.entries(rec).filter(([k]) => k !== 'id' && k !== 'version'));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function cleanupDisclosure(d: CleanupData): HTMLElement {
  const total = d.dup.length + d.names.length + d.missing.length + d.orphan.length;
  const counts: Record<CleanupKey, number> = { dup: d.dup.length, names: d.names.length, missing: d.missing.length, orphan: d.orphan.length };
  const chip = (key: CleanupKey, label: string, i: number) => {
    const on = cleanup === key;
    const b = h('button', {
      type: 'button', role: 'radio', class: 'c-cchip', 'aria-checked': String(on), tabindex: on || (!cleanup && i === 0) ? 0 : -1,
      onclick: () => {
        cleanup = key;
        render(false);
        queueMicrotask(() => document.querySelector<HTMLElement>('.c-cchip[aria-checked="true"]')?.focus());
      },
      onkeydown: (ev: KeyboardEvent) => {
        const step = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        ev.preventDefault();
        const next = CLEANUP_CHIPS[(i + step + CLEANUP_CHIPS.length) % CLEANUP_CHIPS.length]!;
        cleanup = next[0];
        render(false);
        queueMicrotask(() => document.querySelector<HTMLElement>('.c-cchip[aria-checked="true"]')?.focus());
      },
    }, on ? GLYPH.check!() : null, `${label} · ${counts[key]}`);
    return b;
  };
  return h('details', { class: 'c-more c-cleanup', open: cleanupOpen, ontoggle: (ev: Event) => (cleanupOpen = (ev.currentTarget as HTMLDetailsElement).open), 'data-testid': 'cleanup' },
    h('summary', { 'aria-label': `Cleanup, ${plural(total, 'item')}`, text: `Cleanup · ${total}` }),
    h('div', { class: 'c-chips', role: 'radiogroup', 'aria-label': 'Cleanup filter' },
      ...CLEANUP_CHIPS.map(([k, l], i) => chip(k, l, i)),
      cleanup ? h('button', { type: 'button', class: 'c-link', onclick: () => ((cleanup = null), render(false)) }, 'Clear') : null));
}

function cleanupList(m: Model, which: CleanupKey, d: CleanupData, count: HTMLElement): HTMLElement {
  const clear = () => h('button', { type: 'button', class: 'c-link', onclick: () => ((cleanup = null), render(false)) }, 'Clear');
  const empty = (text: string) => {
    count.textContent = text;
    return h('div', null, h('p', { class: 'c-empty', text }), clear());
  };
  if (which === 'dup') {
    if (!d.dup.length) return empty('No duplicates found. Your list looks clean.');
    count.textContent = `${d.dup.length} possible ${d.dup.length === 1 ? 'duplicate' : 'duplicates'}`;
    // 0.11.0: each suggestion shows its evidence; nothing merges until the preview is confirmed; "Not the same" is remembered.
    return h('div', null,
      h('p', { class: 'c-sub', text: 'Suggestions only. Nothing is merged until you review it and confirm.' }),
      h('ul', { class: 'c-list', 'data-testid': 'cleanup-dups' }, ...d.dup.map((x) => {
        const review = () => openMerge(m, x.a.id, x.b.id);
        const names = `${x.a.title} and ${x.b.title}`;
        return h('li', { class: 'c-pair', 'data-testid': 'dup-pair', 'data-key': x.key },
          h('button', { type: 'button', class: 'c-row', onclick: review }, h('span', { class: 'c-row-title', text: `${x.a.title} ⇄ ${x.b.title}` }), h('span', { class: 'c-row-sub', text: x.kind === 'organization' ? 'Organizations' : 'People' })),
          h('ul', { class: 'c-evidence', 'data-testid': 'dup-evidence', 'aria-label': `Why ${names} may be the same` }, ...x.evidence.map((line) => h('li', { text: line }))),
          h('div', { class: 'c-actions' },
            h('button', { type: 'button', class: 'c-primary', 'aria-label': `Review merge: ${names}`, onclick: review }, 'Review merge'),
            h('button', { type: 'button', 'data-testid': 'dup-not-same', 'aria-label': `Not the same: ${names}`, onclick: () => void notSame(m, x.a, x.b) }, 'Not the same')));
      })));
  }
  if (which === 'names') {
    if (!d.names.length) return empty('Every name reads well.');
    count.textContent = `${plural(d.names.length, 'name')} to tidy`;
    const inputs = new Map<string, HTMLInputElement>();
    const rows = d.names.map((x) => {
      const kind = KIND_WORD[x.entity.kind] ?? 'Record';
      const input = h('input', { type: 'text', value: x.after, maxLength: 200, autocomplete: 'off', spellcheck: false, 'aria-label': `New name for ${x.before}`, 'data-testid': 'name-fix-input' });
      inputs.set(x.entity.id, input);
      return h('li', { class: 'c-pair', 'data-testid': 'name-fix-row', 'data-entity': x.entity.id },
        h('div', { class: 'c-row c-static' },
          h('span', { class: 'c-row-title' }, h('span', { class: 'c-before', text: x.before }), ' → ', h('span', { text: x.after })),
          h('span', { class: 'c-row-sub', text: kind })),
        input,
        h('div', { class: 'c-actions' },
          h('button', { type: 'button', class: 'c-primary', 'data-testid': 'name-fix', 'aria-label': `Fix ${x.before}`, onclick: () => void fixNames(m, [[x.entity.id, input.value]]) }, 'Fix'),
          h('button', { type: 'button', 'data-testid': 'name-skip', 'aria-label': `Skip ${x.before}`, onclick: () => void skipName(m, x) }, 'Skip')));
    });
    return h('div', null,
      h('p', { class: 'c-sub', text: 'Lowercase or underscored names, with a suggested spelling. Edit any of them first; every fix can be undone.' }),
      h('div', { class: 'c-actions' }, h('button', { type: 'button', class: 'c-primary', 'data-testid': 'names-fix-all', onclick: () => void fixNames(m, d.names.map((x) => [x.entity.id, inputs.get(x.entity.id)?.value ?? x.after])) }, `Fix all ${d.names.length}`)),
      h('ul', { class: 'c-list', 'data-testid': 'cleanup-names' }, ...rows));
  }
  if (which === 'missing') {
    if (!d.missing.length) return empty('Nothing missing.');
    count.textContent = `${plural(d.missing.length, 'person', 'people')} with missing details`;
    return h('ul', { class: 'c-list' }, ...d.missing.map((x) => (x.entity.is_ghost ? cardButton(x.entity, x.reason) : personRow(m, x.entity, subtitle(m, x.entity), x.reason))));
  }
  if (!d.orphan.length) return empty('No orphaned organizations.');
  count.textContent = `${plural(d.orphan.length, 'orphaned organization')}`;
  return h('ul', { class: 'c-list' }, ...d.orphan.map((e) =>
    h('li', { class: 'c-pair' },
      h('div', { class: 'c-row c-static' }, h('span', { class: 'c-row-title', text: e.title }), h('span', { class: 'c-row-sub', text: '0 people' })),
      h('div', { class: 'c-actions' },
        h('button', { type: 'button', 'aria-label': `Open ${e.title}`, onclick: () => go({ name: 'card', id: e.id }) }, 'Open'),
        h('button', { type: 'button', 'aria-label': `Merge ${e.title} into another organization`, onclick: () => openMergePicker(m, e.id, 'into') }, 'Merge into…'),
        h('button', { type: 'button', class: 'c-danger', 'aria-label': `Remove ${e.title}`, onclick: () => void removeOrg(m, e) }, 'Remove')))));
}

/** "Not the same": remembered in contacts_enrichment so the pair is never suggested again (Undo forgets it). */
async function notSame(m: Model, a: Entity, b: Entity): Promise<void> {
  try {
    const undo = await runPlan(planNotSame(m, a.id, b.id, new Date().toISOString()));
    render(false);
    toast(`Got it: ${a.title} and ${b.title} are not the same. They won't be suggested again.`, 'ok', undoAction(undo));
    refocus('[data-testid="dup-pair"] .c-row', '.c-cchip[aria-checked="true"]');
  } catch (err) {
    toast(`Couldn't save that (${codeOf(err)}). Nothing changed.`, 'error');
  }
}

/** Rename records through the normal write path, all or nothing, with one Undo for the batch. */
async function fixNames(m: Model, items: [string, string][]): Promise<void> {
  const planned = items.map(([id, name]) => planNameFix(m, id, name)).filter((w) => w.length);
  const writes = planned.flat();
  if (!writes.length) return toast('Nothing to change. Enter a name first.', 'error');
  const n = planned.length;
  try {
    const undo = await runPlan(writes);
    render(false);
    toast(n === 1 ? 'Name fixed.' : `${n} names fixed.`, 'ok', undoAction(undo));
    refocus('[data-testid="name-fix-row"] input', '.c-cchip[aria-checked="true"]');
  } catch (err) {
    render(false);
    toast(`Couldn't fix the names (${codeOf(err)}). Nothing changed.`, 'error');
  }
}

/** "Skip": keep this name as it is; it comes back only if the name changes. */
async function skipName(m: Model, x: UnreadableName): Promise<void> {
  try {
    const undo = await runPlan(planSkipName(m, x.entity.id, new Date().toISOString()));
    render(false);
    toast(`Kept "${x.before}" as it is.`, 'ok', undoAction(undo));
    refocus('[data-testid="name-fix-row"] input', '.c-cchip[aria-checked="true"]');
  } catch (err) {
    toast(`Couldn't save that (${codeOf(err)}).`, 'error');
  }
}

/** Soft-delete an empty organization (restorable for 14 days, ADR-005) with an 8 s Undo. */
async function removeOrg(m: Model, e: Entity): Promise<void> {
  const o = m.orgByEntity.get(e.id);
  const writes: MergeWrite[] = [...(o ? [{ op: 'delete', collection: COLLECTIONS.organizations, id: o.id } as const] : []), { op: 'delete', collection: COLLECTIONS.entities, id: e.id }];
  const undo: MergeWrite[] = [{ op: 'create', collection: COLLECTIONS.entities, id: e.id, data: recData(e) }, ...(o ? [{ op: 'create', collection: COLLECTIONS.organizations, id: o.id, data: recData(o) } as const] : [])];
  try {
    await runWrites(writes);
    render(false);
    toast(`Removed ${e.title}.`, 'ok', { label: 'Undo', run: () => void runWrites(undo).then(() => render(false)).catch(() => toast("Couldn't undo. Restore it from Settings.", 'error')) });
  } catch (err) {
    toast(`Couldn't remove ${e.title} (${(err as Error).message}).`, 'error');
  }
}

/** Run writes through the bridge in order; local records follow once all have succeeded. */
async function runWrites(ws: MergeWrite[], local = true, bestEffort = false): Promise<void> {
  for (const w of ws) {
    try {
      if (w.op === 'create') await sa.data.create(w.collection, w.data, w.id);
      else if (w.op === 'update') await sa.data.update(w.collection, w.id, w.data);
      else await sa.data.delete(w.collection, w.id);
    } catch (err) {
      if (!bestEffort) throw err;
    }
  }
  if (local) applyWritesLocal(ws);
}
function applyWritesLocal(ws: MergeWrite[]): void {
  if (!lastRaw) return;
  const raw: Raw = { ...lastRaw };
  const tables = raw as unknown as Record<string, { id: string }[]>;
  for (const w of ws) {
    const key = RAW_KEY[w.collection];
    if (!key) continue;
    const list = tables[key] ?? [];
    tables[key] = w.op === 'create' ? [...list.filter((x) => x.id !== w.id), { id: w.id, ...w.data }] : w.op === 'update' ? list.map((x) => (x.id === w.id ? { ...x, ...w.data } : x)) : list.filter((x) => x.id !== w.id);
  }
  lastRaw = raw;
  model = buildModel(raw, localToday());
}

/** One modal bottom sheet at a time: background inert, Tab trapped, Esc closes, focus returns to the invoker. */
function mountSheet(invoker: HTMLElement | null = document.activeElement as HTMLElement | null): { body: HTMLElement; close: (restore?: boolean) => void } {
  const root = $('sheet-root');
  const body = h('div', { class: 'c-sheet-body' });
  const sheet = h('div', { class: 'c-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ms-h' }, body);
  const inertEls = [$('app'), $('graph')];
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close();
      return;
    }
    if (ev.key !== 'Tab') return;
    const stops = [...sheet.querySelectorAll<HTMLElement>('button, input, summary, [tabindex]')].filter((x) => x.tabIndex >= 0 && !(x as HTMLButtonElement).disabled);
    if (!stops.length) return;
    const first = stops[0]!, last = stops[stops.length - 1]!;
    const at = document.activeElement;
    if (ev.shiftKey && (at === first || !sheet.contains(at))) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && (at === last || !sheet.contains(at))) {
      ev.preventDefault();
      first.focus();
    }
  };
  const close = (restore = true) => {
    document.removeEventListener('keydown', onKey, true);
    root.replaceChildren();
    for (const e of inertEls) e.removeAttribute('inert');
    if (restore && invoker?.isConnected) invoker.focus();
  };
  document.addEventListener('keydown', onKey, true);
  for (const e of inertEls) e.setAttribute('inert', '');
  root.replaceChildren(h('div', { class: 'c-sheet-backdrop' }, sheet));
  return { body, close };
}

/** "Merge with…" / "Merge into…": pick the other record (searchable), then the preview sheet. */
function openMergePicker(m: Model, fromId: string, mode: 'into' | null): void {
  const from = m.entities.get(fromId);
  if (!from) return;
  const invoker = document.activeElement as HTMLElement | null;
  const { body, close } = mountSheet(invoker);
  const input = h('input', { type: 'search', id: 'merge-search', placeholder: 'Search by name', autocomplete: 'off', 'aria-label': 'Search for the other record' });
  const list = h('ul', { class: 'c-list' });
  const paint = () => {
    const hits = search(m, input.value, { kinds: [from.kind], limit: 20 }).filter((x) => x.entity.id !== fromId);
    list.replaceChildren(...(hits.length
      ? hits.map((x) => h('li', null, h('button', { type: 'button', class: 'c-row', onclick: () => (close(false), openMerge(m, fromId, x.entity.id, mode === 'into' ? x.entity.id : undefined, invoker)) }, h('span', { class: 'c-row-title', text: x.entity.title }), x.subtitle ? h('span', { class: 'c-row-sub', text: x.subtitle }) : null)))
      : [h('li', { class: 'c-empty', text: 'No matches.' })]));
  };
  input.addEventListener('input', paint);
  body.replaceChildren(
    h('div', { class: 'c-sheet-head' }, h('h2', { id: 'ms-h', tabindex: '-1', text: `${mode === 'into' ? 'Merge into' : 'Merge with'}…` }), h('button', { type: 'button', onclick: () => close() }, 'Close')),
    h('p', { class: 'c-sub', text: `Pick the ${from.kind === 'organization' ? 'organization' : 'person'} to combine with ${from.title}. You will see exactly what changes before anything happens.` }),
    input, list,
  );
  paint();
  queueMicrotask(() => $('ms-h').focus());
}

function openMerge(m: Model, firstId: string, secondId: string, preferSurvivor?: string, invoker: HTMLElement | null = document.activeElement as HTMLElement | null): void {
  const e1 = m.entities.get(firstId), e2 = m.entities.get(secondId);
  if (!e1 || !e2) return toast('One of these records is no longer in Contacts.', 'error');
  let [survivor, absorbed] = preferSurvivor ? (preferSurvivor === firstId ? [firstId, secondId] : [secondId, firstId]) : defaultSurvivor(m, firstId, secondId);
  let overrides: Partial<MergeOverrides> = {};
  let notesOpen = false;
  let notesAll = false;
  const { body, close } = mountSheet(invoker);
  const title = (id: string) => m.entities.get(id)?.title ?? '';
  const restore = (sel?: string) => queueMicrotask(() => (sel ? document.querySelector<HTMLElement>(sel) : $('ms-h'))?.focus());

  const paint = (focusSel?: string): void => {
    const res = planMerge(m, survivor, absorbed, localToday(), overrides);
    const kindWord = e1.kind === 'organization' ? 'organizations' : 'people';
    const head = h('div', { class: 'c-sheet-head' }, h('h2', { id: 'ms-h', tabindex: '-1', text: `Merge ${kindWord}` }), h('button', { type: 'button', onclick: () => close() }, 'Close'));
    if (!res.ok) {
      body.replaceChildren(head, h('p', { class: 'c-error', text: "Couldn't build a preview. Nothing changed." }), h('p', { class: 'c-sub', text: res.error }));
      return restore(focusSel);
    }
    const p = res.plan;
    const A = p.survivor.title, B = p.absorbed.title;
    const pick = (id: string) => {
      survivor = id;
      absorbed = id === firstId ? secondId : firstId;
      overrides = {};
      say(`Keeping ${title(id)}`);
      paint(`[data-k="surv-${id}"]`);
    };
    const radio = (id: string) => {
      const on = survivor === id;
      const r = m.reach.get(id);
      const facts = [subtitle(m, m.entities.get(id)!), e1.kind === 'person' ? `last contact ${formatRecency(r?.lastTouch ?? null, m.today).text}` : null].filter(Boolean).join(' · ');
      return h('button', {
        type: 'button', role: 'radio', class: 'c-radio', 'aria-checked': String(on), tabindex: on ? 0 : -1, 'data-k': `surv-${id}`,
        onclick: () => pick(id),
        onkeydown: (ev: KeyboardEvent) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) return;
          ev.preventDefault();
          pick(id === firstId ? secondId : firstId);
        },
      }, h('span', { text: title(id) }), facts ? h('span', { class: 'c-row-sub', text: facts }) : null);
    };
    const outcome = (f: (typeof p.fields)[number]) => (f.outcome === 'same' ? (f.b ? 'identical' : 'nothing to add') : f.outcome === 'added' ? `added: ${f.result}` : f.outcome === 'newer' ? `kept newer: ${f.result}` : f.outcome === 'b' ? `using ${B}'s value` : `kept ${A}'s value`);
    const rows = p.fields.map((f) => h('div', { class: 'c-mrow', 'data-field': f.key },
      h('dt', { text: f.label }),
      h('dd', null, h('span', { class: 'c-mlab', text: 'Keeps: ' }), f.a || 'Empty'),
      h('dd', null, h('span', { class: 'c-mlab', text: 'From the other: ' }), `${f.b || 'Empty'} → ${outcome(f)}`),
      f.conflict ? h('button', {
        type: 'button', 'aria-pressed': String(!!overrides[f.key]), 'data-k': `ov-${f.key}`, 'aria-label': `Use ${B}'s ${f.label.toLowerCase()} instead`,
        onclick: () => ((overrides = { ...overrides, [f.key]: !overrides[f.key] }), paint(`[data-k="ov-${f.key}"]`)),
      }, overrides[f.key] ? "Using B's value" : "Use B's value") : null));
    const c = p.counts;
    const moves = [
      c.interactions ? plural(c.interactions, 'interaction') : null, c.edges ? plural(c.edges, 'link') : null, c.points ? plural(c.points, 'contact detail') : null,
      c.dates ? plural(c.dates, 'date') : null, c.memberships ? plural(c.memberships, 'membership') : null, c.mentions ? plural(c.mentions, 'mention') : null,
    ].filter(Boolean).join(', ');
    const lines = p.notesPreview ? p.notesPreview.split('\n') : [];
    const notes = p.notesPreview
      ? h('details', { class: 'c-more', open: notesOpen, ontoggle: (ev: Event) => (notesOpen = (ev.currentTarget as HTMLDetailsElement).open) },
          h('summary', { text: `Changes to "${A}" notes (preview)` }),
          h('div', { class: 'c-notes', text: notesAll || lines.length <= 12 ? p.notesPreview : lines.slice(0, 12).join('\n') }),
          lines.length > 12 && !notesAll ? h('button', { type: 'button', class: 'c-link', onclick: () => ((notesAll = true), paint()) }, 'Show all') : null)
      : null;
    const mergeBtn = h('button', { type: 'button', class: 'c-primary', 'data-testid': 'merge-confirm', 'aria-label': `Merge ${B} into ${A}` }, 'Merge');
    mergeBtn.addEventListener('click', () => void (async () => {
      mergeBtn.disabled = true;
      mergeBtn.textContent = 'Merging…';
      try {
        await runWrites(p.writes);
      } catch {
        await runWrites(p.undoWrites, false, true); // atomic: put back whatever was already written
        toast("Merge didn't finish. Nothing changed.", 'error');
        return paint();
      }
      close(false);
      if (view.name === 'card' && view.id === p.absorbed.id) view = { name: 'card', id: p.survivor.id };
      render(false);
      const row = document.querySelector<HTMLElement>(`[data-entity="${p.survivor.id}"]`);
      if (row) row.focus();
      else $('view-heading')?.focus();
      say('Merged. Undo available');
      toast('Merged.', 'ok', { label: 'Undo', run: () => void runWrites(p.undoWrites).then(() => render(false)).catch(() => toast("Couldn't undo the merge. Restore it from Settings.", 'error')) });
    })());
    const parts: (Node | null)[] = [
      head,
      h('div', { class: 'c-chips', role: 'radiogroup', 'aria-label': 'Keep this record' }, radio(firstId), radio(secondId)),
      h('p', { class: 'c-sub', text: `${B} will be removed after the merge (restorable for 14 days).` }),
      h('h3', { text: 'What will be combined' }),
      h('dl', { class: 'c-dl c-mdl' }, ...rows),
      p.aliasesAdded.length ? h('p', { class: 'c-sub', text: `Also known as, added: ${p.aliasesAdded.join(', ')}` }) : null,
      p.tagsAdded.length ? h('p', { class: 'c-sub', text: `Tags, added: ${p.tagsAdded.join(', ')}` }) : null,
      p.dropped.points ? h('p', { class: 'c-sub', text: `${plural(p.dropped.points, 'contact detail')} already on ${A}, merged (deduped).` }) : null,
      h('p', { text: `Moves: ${moves || 'nothing'}`, 'data-testid': 'merge-moves' }),
      c.peopleMoved ? h('p', { text: `People moving: ${c.peopleMoved}` }) : null,
      c.peopleMoved ? h('details', { class: 'c-more' }, h('summary', { text: 'Who is moving' }), h('p', { class: 'c-sub', text: p.peopleMoving.slice(0, 5).join(', ') + (p.peopleMoving.length > 5 ? `, and ${p.peopleMoving.length - 5} more` : '') })) : null,
      c.selfLoopsRemoved ? h('p', { class: 'c-warn', 'data-testid': 'merge-selfloops' }, h('span', { 'aria-hidden': 'true', text: '⚠ ' }), `${plural(c.selfLoopsRemoved, 'link')} to itself removed`) : null,
      p.dropped.edges ? h('p', { class: 'c-sub', text: `${plural(p.dropped.edges, 'duplicate link')} dropped as identical.` }) : null,
      notes,
      h('div', { class: 'c-sheet-foot' }, mergeBtn, h('button', { type: 'button', onclick: () => close() }, 'Cancel')),
    ];
    body.replaceChildren(...parts.filter((x): x is Node => !!x));
    restore(focusSel);
  };
  paint();
}

let lastScreen = '';
/** Room for the A–Z rail beside the list while it is showing. */
function syncRailPadding(): void {
  const main = $('main');
  main.classList.toggle('c-has-rail', !!main.querySelector('.c-rail:not([hidden])'));
}

function render(moveFocus: boolean): void {
  if (!model) return;
  const leaving = activeFlush; // unsaved edits in an open document are saved before the screen changes
  activeFlush = null;
  docDirty = false;
  if (leaving) void leaving();
  const main = $('main');
  const tabs =document.querySelectorAll<HTMLButtonElement>('#tabs button[data-view]');
  tabs.forEach((t) => (t.dataset.view === view.name ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
  if (view.name !== 'people') releaseRail();
  // A background refresh redraws the same screen: keep the scroll position instead of jumping to the top.
  const screenKey = view.name === 'card' ? `card:${view.id}:${view.mode ?? ''}` : view.name;
  const keepY = !moveFocus && screenKey === lastScreen ? window.scrollY : null;
  lastScreen = screenKey;
  const nodes = view.name === 'today' ? renderToday(model) : view.name === 'people' ? renderPeople(model, moveFocus) : view.name === 'settings' ? renderSettings(model) : view.name === 'share' ? renderShare(model, view.parsed, view.match) : view.name === 'new' ? renderNew(view.prefill) : view.name === 'link' ? renderLink(model, view.from, view.back) : renderCard(model, view.id, view.mode);
  main.replaceChildren(...nodes);
  syncEditing();
  main.dataset.view = view.name;
  syncRailPadding();
  if (keepY !== null) window.scrollTo(0, keepY);
  syncBack();
  if (moveFocus && view.name !== 'people' && !(view.name === 'card' && view.mode)) $('view-heading')?.focus();
}

document.querySelectorAll<HTMLButtonElement>('#tabs button[data-view]').forEach((b) =>
  b.addEventListener('click', () => {
    const v = b.dataset.view;
    if (v === 'graph') openGraph(view.name === 'card' ? view.id : undefined);
    else go({ name: v as 'today' | 'people' | 'settings' });
  }),
);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (graph) return; // the viewer handles Escape (clear selection); its Back button closes it
  if ((e.target as HTMLElement | null)?.matches?.('input, textarea, select')) return; // Escape in a field never throws away the document
  if (view.name === 'card') back();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) void activeFlush?.();
});
window.addEventListener('pagehide', () => void activeFlush?.());

async function main(): Promise<void> {
  const ctx = await sa.ready;
  applyTheme(document.documentElement, ctx);
  await sa.app.ready();
  const { route } = await sa.app.getContext();
  if (route && route !== '/') pendingRoute = route;
  sa.on('app.navigate', (payload) => {
    const next = (payload as { route?: unknown } | null)?.route;
    if (typeof next === 'string' && next !== '/' && !openRoute(next)) pendingRoute = next;
  });
  // C21-7: a LinkedIn profile shared to Supra (share.receive, text/plain). Waits for the vault to finish loading so the match is real.
  sa.onShare((s) => {
    const text = [s.subject, s.text].filter((x): x is string => typeof x === 'string' && !!x).join('\n');
    if (!text) return;
    pendingShare = text;
    drainShare();
  });
  let first = true;
  sa.app.onBack(onAndroidBack);
  watch = await watchAll(sa, (raw) => {
    const t0 = performance.now();
    lastRaw = raw;
    model = buildModel(raw, localToday());
    $('main').dataset.loaded = 'true';
    $('main').dataset.entities = String(model.entities.size);
    if (first) void sa.sys.log('info', 'contacts.loaded', { entities: model.entities.size, people: model.personByEntity.size, ms: Math.round(performance.now() - t0) });
    // Don't yank the screen away from someone typing in a form; data refreshes on the next render.
    const editing = (view.name === 'card' && view.mode) || view.name === 'link' || view.name === 'new' || view.name === 'share' || !!selecting?.size || docBusy();
    if (pendingRoute && !editing && !graph && openRoute(pendingRoute)) pendingRoute = null;
    else if (!editing && !graph) render(first);
    first = false;
    drainShare();
  }, (s) => {
    loadState = s;
    $('main').dataset.load = s.phase;
    if (s.phase !== 'ready' && !graph && view.name === 'today') render(false);
    drainShare();
  });
  sa.data.onSyncFailed((e) => {
    if (e.collection.startsWith('contacts_')) toast(`A change needs attention (${e.status}). Open the Sync centre in Supra to resolve it.`, 'error');
  });
}

model = buildModel(emptyRaw(), localToday());
render(false);
main().catch((err: Error) => {
  $('main').replaceChildren(h('p', { class: 'c-error', role: 'alert', text: `Could not connect: ${err.message}` }));
});
