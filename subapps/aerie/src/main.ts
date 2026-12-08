// The Aerie (SA-2026-014 R1 S4): Town, News and Meetings from the stored feed items, the item sheet with
// link-out, and Sources and settings. Everything is read from aerie_* records the mini PC writes and the
// phone mirrors, so it opens and reads offline; the app makes no network calls. DOM via
// createElement/textContent only (HB-SEC-04): feed text is never parsed as markup.
import { connect, BridgeError } from '@superapp/sdk';
import './styles.css';
import {
  activeAlert,
  alsoIn,
  clock,
  COLLECTIONS,
  DEFAULT_SETTINGS,
  emptyText,
  fullDate,
  groupByDay,
  headerStatus,
  itemTime,
  lastUpdate,
  linkAction,
  normalizeSettings,
  parseRoute,
  SECTION_LABEL,
  SECTIONS,
  sectionItems,
  statusWord,
  toggleHidden,
  visibleItems,
  type AerieFeed,
  type AerieItem,
  type Route,
  type Section,
  type Settings,
} from './model.ts';

const sa = connect({ appId: 'aerie' });

type View = 'home' | 'sheet' | 'settings';
const state: {
  view: View;
  section: Section;
  items: AerieItem[];
  feeds: AerieFeed[];
  settingsRec: (Record<string, unknown> & { id?: string; deleted?: boolean; updated?: string }) | null;
  loaded: boolean;
  sheetId: string | null;
  /** Item whose sheet is open, kept even if the record later disappears from the list. */
  sheetItem: AerieItem | null;
  api: string;
  /** `launcher.open` was refused or is unavailable on this shell: offer Share link for that item. */
  shareOnly: Set<string>;
  pending: Route;
} = { view: 'home', section: 'town', items: [], feeds: [], settingsRec: null, loaded: false, sheetId: null, sheetItem: null, api: '1.0', shareOnly: new Set(), pending: null };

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

function button(label: string, onClick: () => void, attrs: Record<string, string | boolean> = {}): HTMLButtonElement {
  const b = el('button', { type: 'button', ...attrs }, label);
  b.addEventListener('click', onClick);
  return b;
}

/** A warning glyph for the alert banner (decorative; the words TOWN ALERT carry the meaning). */
function warnGlyph(): SVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ width: '16', height: '16', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M12 4 2.5 20h19L12 4ZM12 10v5M12 17.5v.5');
  svg.append(p);
  return svg;
}

const app = (): HTMLElement => document.getElementById('app')!;
function toast(text: string): void {
  document.getElementById('toast')!.textContent = text;
}

// ---- data ---------------------------------------------------------------------------------------

const now = () => Date.now();
const settings = (): Settings => normalizeSettings(state.settingsRec);
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

const newest = <T extends { updated?: string; deleted?: boolean }>(items: T[]): T | null => items.filter((x) => !x.deleted).sort((a, b) => String(b.updated ?? '').localeCompare(String(a.updated ?? '')))[0] ?? null;

/**
 * Writes one settings change. The first save creates the record with the defaults; later saves update it.
 * The owner reads settings from the mirror, so "no record" right after open can be a mirror that has not
 * caught up: the newest record wins if two ever exist (the server keeps one per owner by convention).
 */
async function saveSettings(patch: Record<string, unknown>): Promise<boolean> {
  try {
    const rec = state.settingsRec;
    if (rec?.id) {
      await sa.data.update(COLLECTIONS.settings, rec.id, patch);
    } else {
      const created = await sa.data.create<Record<string, unknown>>(COLLECTIONS.settings, { ...DEFAULT_SETTINGS, ...patch });
      state.settingsRec = { ...DEFAULT_SETTINGS, ...patch, ...created };
    }
    toast('Saved.');
    return true;
  } catch (err) {
    toast(`Not saved: ${(err as Error).message.slice(0, 80)}`);
    return false;
  }
}

// ---- views --------------------------------------------------------------------------------------

function header(): HTMLElement {
  const items = state.items.filter((i) => !i.deleted);
  const st = headerStatus(lastUpdate(state.feeds, items), now(), offline());
  return el('header', { class: 'bar' }, el('h1', { id: 'h1', tabindex: '-1' }, 'The Aerie'), el('p', { class: 'status' + (st.offline ? ' offline' : ''), 'data-testid': 'aerie-status' }, st.text));
}

function sectionTabs(s: Settings): HTMLElement {
  const on = SECTIONS.filter((x) => s.sections[x]);
  const tabs = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Sections' });
  for (const sec of on) {
    const b = button(SECTION_LABEL[sec], () => setSection(sec), { 'aria-pressed': String(state.section === sec), 'data-k': `tab-${sec}` });
    tabs.append(b);
  }
  // Left and Right move along the row (B.2); Tab still works as DOM order.
  tabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const btns = [...tabs.querySelectorAll('button')];
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    btns[(i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length]!.focus();
  });
  return tabs;
}

function itemButton(it: AerieItem): HTMLElement {
  const t = itemTime(it);
  const b = el(
    'button',
    { type: 'button', class: 'item', 'data-k': `item-${it.id}`, 'data-testid': 'aerie-item' },
    el('span', { class: 't' }, it.title),
    el('span', { class: 'meta' }, el('span', { class: 'src' }, it.source_name || 'Unknown source'), t ? ` · ${clock(t)}` : ''),
    alsoIn(it).length ? el('span', { class: 'also' }, `Also in: ${alsoIn(it).join(', ')}`) : null,
  );
  b.addEventListener('click', () => openSheet(it.id));
  return el('li', {}, b);
}

function home(): HTMLElement {
  const s = settings();
  const visible = visibleItems(state.items, s, now());
  const view = el('main', { class: 'view', id: 'view' });
  const enabled = SECTIONS.filter((x) => s.sections[x]);
  if (!enabled.includes(state.section) && enabled.length) state.section = enabled[0]!;
  view.append(sectionTabs(s));
  if (!state.loaded) {
    view.append(el('p', { class: 'muted', 'data-testid': 'aerie-loading' }, 'Loading from your phone…'));
  } else if (!enabled.length) {
    view.append(el('div', { class: 'empty' }, el('p', {}, 'All sections are switched off.'), el('p', { class: 'muted' }, 'Turn one on in Sources and settings.')));
  } else {
    const pinned = state.section === 'town' ? activeAlert(visible, now()) : null;
    if (pinned) {
      const b = el(
        'button',
        { type: 'button', class: 'banner', 'data-k': `item-${pinned.id}`, 'data-testid': 'aerie-alert' },
        el('span', {}, el('span', { class: 'word' }, warnGlyph(), 'TOWN ALERT'), el('span', { class: 't' }, pinned.title)),
        el('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
      );
      b.addEventListener('click', () => openSheet(pinned.id));
      view.append(b);
    }
    const list = sectionItems(visible, state.section, pinned);
    if (!list.length && !pinned) {
      const checked = lastUpdate(state.feeds, state.items);
      view.append(el('div', { class: 'empty', 'data-testid': 'aerie-empty' }, el('p', {}, emptyText(state.section)), checked ? el('p', { class: 'muted' }, `Last checked ${fullDate(checked)}.`) : null));
    }
    for (const g of groupByDay(list, now())) {
      view.append(el('h2', { class: 'day' }, g.label), el('ul', { class: 'list' }, ...g.items.map(itemButton)));
    }
  }
  view.append(button('Sources and settings', openSettings, { class: 'wide', 'data-k': 'open-settings', id: 'open-settings' }));
  return view;
}

function sheetView(): HTMLElement {
  const it = state.sheetItem!;
  const t = itemTime(it);
  const view = el('main', { class: 'view sheet', id: 'view' });
  const act = linkAction(it, state.api, state.shareOnly.has(it.id));
  const also = alsoIn(it);
  const card = el(
    'section',
    { class: 'card', 'aria-labelledby': 'sheet-h' },
    el('h2', { id: 'sheet-h', tabindex: '-1' }, it.title),
    el('p', { class: 'meta muted' }, el('span', { class: 'src' }, it.source_name || 'Unknown source'), `${it.kind === 'alert' ? ' · Alert' : ''}${t ? ` · ${fullDate(t)}` : ''}`),
    it.excerpt ? el('p', { class: 'excerpt', 'data-testid': 'aerie-excerpt' }, it.excerpt) : null,
  );
  if (act.kind === 'open') {
    card.append(button(act.label, () => void openLink(it), { class: 'primary wide', 'aria-label': act.name, 'data-testid': 'aerie-open' }));
  } else if (act.kind === 'share') {
    card.append(button(act.label, () => void shareLink(it), { class: 'primary wide', 'data-testid': 'aerie-share' }), el('p', { class: 'helper' }, act.helper));
  } else if (act.kind === 'too-long') {
    // Still focusable, never a dead end (D03 §C.8).
    card.append(button(act.label, () => toast('This link is too long to open.'), { class: 'primary wide', 'aria-disabled': 'true', 'data-testid': 'aerie-open' }));
  }
  if (also.length) card.append(el('p', { class: 'also' }, `Also in: ${also.join(', ')}`));
  view.append(card, button('Back', closeTop, { class: 'wide', 'data-k': 'sheet-back' }));
  return view;
}

function settingsView(): HTMLElement {
  const s = settings();
  const view = el('main', { class: 'view', id: 'view' });
  view.append(el('h2', { id: 'settings-h', tabindex: '-1' }, 'Sources and settings'));

  const secs = el('fieldset', { class: 'card' }, el('legend', {}, 'Sections'));
  for (const sec of SECTIONS) {
    const id = `sec-${sec}`;
    const box = el('input', { type: 'checkbox', id, checked: s.sections[sec] });
    box.addEventListener('change', () => void saveSettings({ sections: { ...settings().sections, [sec]: box.checked } }));
    secs.append(el('div', { class: 'check' }, box, el('label', { for: id }, SECTION_LABEL[sec])));
  }

  const push = el('fieldset', { class: 'card' }, el('legend', {}, 'Town alerts push'));
  for (const [value, label] of [['off', 'Off'], ['nudge', 'Quiet nudge']] as const) {
    const id = `push-${value}`;
    const radio = el('input', { type: 'radio', name: 'alert_push', id, value, checked: s.alert_push === value });
    radio.addEventListener('change', () => {
      if (radio.checked) void saveSettings({ alert_push: value });
    });
    push.append(el('div', { class: 'check' }, radio, el('label', { for: id }, label)));
  }

  const sources = el('section', { class: 'card', 'aria-labelledby': 'sources-h' }, el('h3', { id: 'sources-h' }, 'Sources'));
  const feeds = state.feeds.filter((f) => !f.deleted).sort((a, b) => a.name.localeCompare(b.name));
  if (!feeds.length) sources.append(el('p', { class: 'muted' }, 'No sources yet. They appear after the server’s first check.'));
  for (const f of feeds) {
    const id = `hide-${f.id}`;
    const box = el('input', { type: 'checkbox', id, checked: s.hidden_sources.includes(f.id) });
    box.addEventListener('change', () => void saveSettings({ hidden_sources: toggleHidden(settings().hidden_sources, f.id, box.checked) }));
    sources.append(
      el(
        'div',
        { class: 'srcrow', 'data-testid': 'aerie-source' },
        el('span', {}, el('span', { class: 'srcname' }, f.name), ' · ', el('span', { 'data-testid': 'aerie-source-status' }, statusWord(f, now()))),
        el('div', { class: 'check' }, box, el('label', { for: id }, `Hide ${f.name}`)),
      ),
    );
  }
  view.append(secs, push, sources, button('Done', closeTop, { class: 'primary wide', 'data-k': 'settings-done' }));
  return view;
}

// ---- navigation and render ------------------------------------------------------------------------

function keyOfFocus(): string | null {
  return (document.activeElement as HTMLElement | null)?.getAttribute?.('data-k') ?? null;
}

/** Re-renders the current view. Focus moves to `focus` when given, else stays on the same control if it still exists. */
function render(focus?: string | (() => HTMLElement | null)): void {
  const keep = focus === undefined ? keyOfFocus() : null;
  const scroll = app().scrollTop;
  const body = state.view === 'sheet' && state.sheetItem ? sheetView() : state.view === 'settings' ? settingsView() : home();
  app().replaceChildren(...(state.view === 'home' ? [header()] : []), body);
  app().scrollTop = scroll;
  let target: HTMLElement | null = null;
  if (typeof focus === 'function') target = focus();
  else if (typeof focus === 'string') target = app().querySelector<HTMLElement>(`[data-k="${CSS.escape(focus)}"]`);
  else if (keep) target = app().querySelector<HTMLElement>(`[data-k="${CSS.escape(keep)}"]`);
  target?.focus();
}

const syncBack = () => void sa.app.handleBack(state.view !== 'home').catch(() => undefined);

/** Where focus returns when a surface closes (SA-U4): the control that opened it. */
let opener: string | null = null;

function setSection(sec: Section): void {
  state.section = sec;
  render(`tab-${sec}`);
}

function openSheet(id: string, from: string | null = `item-${id}`): void {
  const it = state.items.find((x) => x.id === id && !x.deleted);
  if (!it) {
    toast('That item is no longer available.');
    return;
  }
  opener = from;
  state.view = 'sheet';
  state.sheetId = id;
  state.sheetItem = it;
  syncBack();
  render(() => document.getElementById('sheet-h'));
  app().scrollTop = 0;
}

function openSettings(): void {
  opener = 'open-settings';
  state.view = 'settings';
  syncBack();
  render(() => document.getElementById('settings-h'));
  app().scrollTop = 0;
}

/** Back (button or Android Back) closes the topmost surface and returns focus to its opener. */
function closeTop(): void {
  if (state.view === 'home') return;
  const back = opener;
  state.view = 'home';
  state.sheetId = null;
  state.sheetItem = null;
  opener = null;
  syncBack();
  // If the opener no longer exists (item hidden meanwhile), land on the section row.
  render(() => (back ? app().querySelector<HTMLElement>(`[data-k="${CSS.escape(back)}"]`) : null) ?? app().querySelector<HTMLElement>('[aria-pressed="true"]') ?? document.getElementById('h1'));
}

// ---- link-out (I-3) -----------------------------------------------------------------------------

async function openLink(it: AerieItem): Promise<void> {
  const act = linkAction(it, state.api, state.shareOnly.has(it.id));
  if (act.kind !== 'open') return;
  try {
    await sa.call('launcher.open', { target: act.url });
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : 'UNKNOWN';
    // A shell that cannot take this link: offer the share path instead of a dead end. Anything else
    // (consent declined, rate limit, server) is one calm message and the sheet stays as it is.
    if (code === 'INVALID_PARAMS' || code === 'UNKNOWN_METHOD' || code === 'NOT_IMPLEMENTED' || code === 'UNAVAILABLE') {
      state.shareOnly.add(it.id);
      render(() => document.querySelector<HTMLElement>('[data-testid="aerie-share"]'));
      return;
    }
    toast("Couldn't open that link.");
  }
}

async function shareLink(it: AerieItem): Promise<void> {
  try {
    await sa.nav.share({ title: it.title, text: it.link ?? '' });
  } catch {
    toast("Couldn't share that link.");
  }
}

// ---- links from Supra: superapp://aerie/item/<id>, /section/<name> --------------------------------------

function openRoute(route: string): void {
  const r = parseRoute(route);
  if (!r) return;
  if (!state.loaded) {
    state.pending = r;
    return;
  }
  state.pending = null;
  if (r.kind === 'section') {
    state.view = 'home';
    state.sheetItem = null;
    state.section = r.section;
    syncBack();
    render(`tab-${r.section}`);
    return;
  }
  const it = state.items.find((x) => x.id === r.id && !x.deleted);
  if (!it) {
    state.view = 'home';
    state.sheetItem = null;
    syncBack();
    render();
    toast('That item is no longer available.');
    return;
  }
  state.section = sectionOfItem(it);
  openSheet(r.id, null);
}

const sectionOfItem = (it: AerieItem): Section => {
  const sec = it.section;
  return sec === 'meetings' || sec === 'events' ? 'meetings' : sec === 'news' || sec === 'community' || sec === 'jobs' ? 'news' : it.kind === 'meeting' || it.kind === 'agenda' || it.kind === 'event' || it.kind === 'video' ? (sec === 'town' || sec === 'alerts' || sec === 'library' || sec === 'schools' ? 'town' : 'meetings') : 'town';
};

async function main(): Promise<void> {
  const ctx = await sa.ready;
  document.documentElement.dataset.theme = ctx.theme;
  document.body.append(el('p', { id: 'toast', role: 'status', class: 'toast' }));
  state.api = ctx.apiVersion;
  await sa.sys
    .capabilities()
    .then((c) => (state.api = c.apiVersion))
    .catch(() => undefined);
  await sa.app.setTitle('The Aerie');
  try {
    sa.app.onBack(() => closeTop());
  } catch {
    // shells before API 1.2: Back closes the app
  }
  try {
    sa.app.onNavigate((e) => openRoute(e.route));
  } catch {
    // shells before API 1.6 send no links
  }
  const start = await sa.app.getContext().catch(() => null);
  if (start && start.route !== '/') state.pending = parseRoute(start.route);

  const loaded = () => {
    if (!state.loaded) {
      state.loaded = true;
      if (state.pending) {
        const p = state.pending;
        state.pending = null;
        openRoute(p.kind === 'item' ? `/item/${p.id}` : `/section/${p.section}`);
        return true;
      }
    }
    return false;
  };
  await sa.data.subscribe<AerieItem>(COLLECTIONS.items, (items) => {
    state.items = items;
    // A first, still empty callback can precede the mirror catching up: wait for data or the 1 s limit.
    if (!state.loaded && !items.length) return;
    if (loaded()) return;
    if (state.view === 'home') render();
    else if (state.view === 'sheet' && state.sheetId) {
      // The item is gone from the mirror (retention): keep showing what was open.
      state.sheetItem = items.find((x) => x.id === state.sheetId && !x.deleted) ?? state.sheetItem;
    }
  });
  await sa.data.subscribe<AerieFeed>(COLLECTIONS.feeds, (feeds) => {
    state.feeds = feeds;
    if (state.view === 'home') render();
    else if (state.view === 'settings') {
      // Do not rebuild a form while it is being used; status words refresh when it reopens.
    }
  });
  await sa.data.subscribe<Record<string, unknown>>(COLLECTIONS.settings, (items) => {
    state.settingsRec = newest(items as (Record<string, unknown> & { updated?: string; deleted?: boolean })[]);
    if (state.view === 'home') render();
  });
  render();
  // The mirror may legitimately hold nothing yet: stop showing "Loading" after one second.
  setTimeout(() => {
    if (!state.loaded) {
      loaded();
      if (state.view === 'home') render();
    }
  }, 1000);
  window.addEventListener('online', () => state.view === 'home' && render());
  window.addEventListener('offline', () => state.view === 'home' && render());
  await sa.app.ready();
  if (state.view === 'home' && !state.pending) document.getElementById('h1')?.focus();
}

void main();
