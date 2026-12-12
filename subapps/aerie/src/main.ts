// The Aerie (SA-2026-014 R1 S4, 0.2.0 §18): Town, News and Meetings from the stored feed items, the item
// page with link-out (only when the feed gave a summary or meeting details; otherwise a tap opens the
// article), read and hidden items with swipe and Undo, a compact filter, and Sources and settings. Everything is read from aerie_* records the mini PC writes and the
// phone mirrors, so it opens and reads offline; the app makes no network calls. DOM via
// createElement/textContent only (HB-SEC-04): feed text is never parsed as markup.
import { applyTheme } from './theme.ts';
import { connect, BridgeError } from '@superapp/sdk';
import './styles.css';
import {
  activeAlert,
  alsoIn,
  clock,
  COLLECTIONS,
  DATE_LABEL,
  DEFAULT_FILTER,
  DEFAULT_SETTINGS,
  encodeItemState,
  filterCount,
  filterItems,
  hasDetail,
  isHiddenItem,
  isRead,
  parseItemState,
  READ_LABEL,
  sourceOptions,
  startsAt,
  STATE_FIELD,
  withHidden,
  withRead,
  emptyText,
  feedSourceId,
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
  sectionOf,
  statusWord,
  toggleHidden,
  visibleItems,
  type AerieFeed,
  type AerieItem,
  type DateRange,
  type ItemState,
  type ListFilter,
  type ReadFilter,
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
  /** The list filter (§18.3); kept for the session. */
  filter: ListFilter;
  filterOpen: boolean;
  /** The item whose action row (Mark read, Hide) is open. */
  actionsFor: string | null;
} = {
  view: 'home',
  section: 'town',
  items: [],
  feeds: [],
  settingsRec: null,
  loaded: false,
  sheetId: null,
  sheetItem: null,
  api: '1.0',
  shareOnly: new Set(),
  pending: null,
  filter: { ...DEFAULT_FILTER },
  filterOpen: false,
  actionsFor: null,
};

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
let toastTimer: number | undefined;
/**
 * One calm message at the bottom. With an action (Undo) it stays 8 s and does not go away while it has
 * focus or the pointer (as in Contacts 0.10.0); otherwise 4 s.
 */
function toast(text: string, action?: { label: string; run: () => void }): void {
  const t = document.getElementById('toast');
  if (!t) return;
  const wait = action ? 8000 : 4000;
  const arm = () => {
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t.replaceChildren(), wait);
  };
  if (!t.dataset.wired) {
    t.dataset.wired = '1';
    for (const ev of ['focusin', 'mouseenter']) t.addEventListener(ev, () => window.clearTimeout(toastTimer));
    for (const ev of ['focusout', 'mouseleave'])
      t.addEventListener(ev, () => {
        if (t.textContent) arm();
      });
  }
  if (action) {
    t.replaceChildren(
      el('span', {}, text),
      button(
        action.label,
        () => {
          t.replaceChildren();
          action.run();
        },
        { class: 'toast-btn', 'data-testid': 'aerie-undo' },
      ),
    );
  } else t.replaceChildren(text);
  arm();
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
let saving: Promise<unknown> = Promise.resolve();
/** Writes run one at a time, so a first save that creates the record is never raced by a second create. */
function saveSettings(patch: Record<string, unknown>, quiet = false): Promise<boolean> {
  const run = saving.then(() => writeSettings(patch, quiet));
  saving = run.catch(() => undefined);
  return run;
}

async function writeSettings(patch: Record<string, unknown>, quiet: boolean): Promise<boolean> {
  try {
    const rec = state.settingsRec;
    if (rec?.id) {
      await sa.data.update(COLLECTIONS.settings, rec.id, patch);
      state.settingsRec = { ...rec, ...patch }; // rapid toggles must not read stale state before the subscription fires
    } else {
      // data.create answers { record, pending }: keep the record (with its id) so the next save updates it.
      const created = await sa.data.create<Record<string, unknown>>(COLLECTIONS.settings, { ...DEFAULT_SETTINGS, ...patch });
      state.settingsRec = { ...DEFAULT_SETTINGS, ...patch, ...created.record };
    }
    if (!quiet) toast('Saved.');
    return true;
  } catch (err) {
    toast(`Not saved: ${(err as Error).message.slice(0, 80)}`);
    return false;
  }
}

// ---- read and hidden items (§18.2) ------------------------------------------------------------------

/** Set while a change is being written, so quick swipes build on each other rather than on the mirror. */
let pendingState: ItemState | null = null;
let stateWrites = 0;
const itemState = (): ItemState => pendingState ?? parseItemState(state.settingsRec?.[STATE_FIELD]);

function storeState(next: ItemState): void {
  pendingState = next;
  stateWrites++;
  void saveSettings({ [STATE_FIELD]: encodeItemState(next, state.items) }, true).finally(() => {
    if (--stateWrites === 0) pendingState = null;
  });
}

/** Opening an item marks it read (no message: the row simply turns normal weight). */
function markOpened(id: string): void {
  const st = itemState();
  if (!isRead(st, id)) storeState(withRead(st, id, true));
}

const itemById = (id: string): AerieItem | undefined => state.items.find((x) => x.id === id && !x.deleted);
const rowKeys = (): string[] => [...app().querySelectorAll<HTMLElement>('[data-testid="aerie-item"]')].map((b) => b.getAttribute('data-k') ?? '');

/** After a row leaves the list, focus the row that took its place, else the one above, else the section tab. */
function focusAfterRemoval(index: number): () => HTMLElement | null {
  return () => {
    const rows = [...app().querySelectorAll<HTMLElement>('[data-testid="aerie-item"]')];
    return rows[index] ?? rows[rows.length - 1] ?? app().querySelector<HTMLElement>('[aria-pressed="true"]') ?? document.getElementById('h1');
  };
}

function setHidden(id: string, hide: boolean): void {
  const it = itemById(id);
  if (!it) return;
  const index = rowKeys().indexOf(`item-${id}`);
  storeState(withHidden(itemState(), id, hide));
  if (state.actionsFor === id) state.actionsFor = null;
  if (state.view === 'home') render(hide && !state.filter.showHidden && index >= 0 ? focusAfterRemoval(index) : `item-${id}`);
  toast(hide ? 'Item hidden.' : 'Item shown again.', {
    label: 'Undo',
    run: () => {
      storeState(withHidden(itemState(), id, !hide));
      if (state.view === 'home') render(`item-${id}`);
    },
  });
}

function setRead(id: string, read: boolean): void {
  if (!itemById(id)) return;
  storeState(withRead(itemState(), id, read));
  if (state.view === 'home') render(`item-${id}`);
  else if (state.view === 'sheet') render(() => document.querySelector<HTMLElement>('[data-testid="aerie-sheet-read"]'));
  toast(read ? 'Marked as read.' : 'Marked as unread.', {
    label: 'Undo',
    run: () => {
      storeState(withRead(itemState(), id, !read));
      if (state.view === 'home') render(`item-${id}`);
      else if (state.view === 'sheet') render(() => document.querySelector<HTMLElement>('[data-testid="aerie-sheet-read"]'));
    },
  });
}

// ---- swipe (the Contacts 0.10.0 pattern) -------------------------------------------------------------

const swiped = new WeakSet<HTMLElement>();
/** A pointer is down on a row: background re-renders (sync, online) wait, or they would drop the swipe. */
let pointerOnRow = false;
let refreshWaiting = false;
/** Re-render for a background change (mirror, connectivity); deferred while a finger is on a row. */
function refresh(): void {
  if (pointerOnRow) {
    refreshWaiting = true;
    return;
  }
  refreshWaiting = false;
  if (state.view === 'home') render();
}
function pointerReleased(): void {
  pointerOnRow = false;
  if (refreshWaiting) refresh();
}
/**
 * Horizontal swipe on a row (touch, pen or mouse drag); vertical movement scrolls as usual (touch-action:
 * pan-y). Past a third of the row (or 120 px) it calls `onSwipe` with the direction; a shorter drag springs
 * back. The row's Actions button and the Delete and R keys do the same, so nothing needs a gesture (WCAG 2.5.1).
 */
function attachSwipe(row: HTMLElement, onSwipe: (dir: 'left' | 'right') => void): void {
  let x0 = 0;
  let y0 = 0;
  let dx = 0;
  let pid: number | null = null;
  let dragging = false;
  const wrap = () => row.closest<HTMLElement>('.swipe');
  const reset = () => {
    row.style.transform = '';
    row.style.opacity = '';
    row.classList.remove('dragging');
    wrap()?.removeAttribute('data-dir');
  };
  row.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    pid = ev.pointerId;
    pointerOnRow = true;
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
        pointerReleased();
        return;
      }
      if (Math.abs(mx) < 12) return;
      dragging = true;
      row.classList.add('dragging');
      try {
        row.setPointerCapture(ev.pointerId);
      } catch {
        /* not capturable: the drag still works while the pointer stays on the row */
      }
    }
    dx = mx;
    row.style.transform = `translateX(${dx}px)`;
    row.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / Math.max(1, row.offsetWidth)));
    wrap()?.setAttribute('data-dir', dx < 0 ? 'left' : 'right');
  });
  const end = (ev: PointerEvent, cancelled: boolean) => {
    if (pid !== ev.pointerId) return;
    pid = null;
    if (!dragging) {
      // A tap: its click (which may render) follows; let a waiting refresh run after it.
      window.setTimeout(pointerReleased, 0);
      return;
    }
    dragging = false;
    pointerOnRow = false;
    const waiting = refreshWaiting;
    refreshWaiting = false; // a swipe's own render shows the latest data
    swiped.add(row); // the click that ends a drag must not open the item
    window.setTimeout(() => swiped.delete(row), 0);
    if (!cancelled && Math.abs(dx) >= Math.min(120, row.offsetWidth / 3)) {
      reset();
      onSwipe(dx < 0 ? 'left' : 'right');
    } else {
      reset();
      if (waiting) refresh();
    }
  };
  row.addEventListener('pointerup', (ev) => end(ev, false));
  row.addEventListener('pointercancel', (ev) => end(ev, true));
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

/** One list row: the item (bold while unread), an Actions button, and when open the Mark read and Hide row. */
function itemRow(it: AerieItem, st: ItemState): HTMLElement {
  const t = itemTime(it);
  const read = isRead(st, it.id);
  const hidden = isHiddenItem(st, it.id);
  const b = el(
    'button',
    { type: 'button', class: `item ${read ? 'read' : 'unread'}`, 'data-k': `item-${it.id}`, 'data-testid': 'aerie-item', 'data-read': String(read), 'aria-describedby': 'swipe-help' },
    el('span', { class: 't' }, it.title),
    el('span', { class: 'meta' }, el('span', { class: 'src' }, it.source_name || 'Unknown source'), t ? ` · ${clock(t)}` : '', hidden ? ' · Hidden' : ''),
    alsoIn(it).length ? el('span', { class: 'also' }, `Also in: ${alsoIn(it).join(', ')}`) : null,
    read ? null : el('span', { class: 'sr' }, ' Unread.'),
  );
  b.addEventListener('click', () => {
    if (!swiped.has(b)) activate(it.id);
  });
  b.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      setHidden(it.id, !hidden);
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      setRead(it.id, !read);
    }
  });
  attachSwipe(b, (dir) => (dir === 'left' ? setHidden(it.id, !hidden) : setRead(it.id, !read)));
  const open = state.actionsFor === it.id;
  const more = button(
    '⋯',
    () => {
      state.actionsFor = open ? null : it.id;
      render(`more-${it.id}`);
    },
    { class: 'more', 'aria-expanded': String(open), 'aria-label': `Actions for ${it.title}`, 'data-k': `more-${it.id}`, 'data-testid': 'aerie-more' },
  );
  const row = el('li', { class: `swipe${hidden ? ' is-hidden' : ''}` }, el('div', { class: 'swipe-row' }, b, more));
  if (open) {
    row.append(
      el(
        'div',
        { class: 'actions', role: 'group', 'aria-label': `Actions for ${it.title}` },
        button(read ? 'Mark unread' : 'Mark read', () => setRead(it.id, !read), { 'aria-label': `${read ? 'Mark unread' : 'Mark read'}: ${it.title}`, 'data-testid': 'aerie-mark-read' }),
        button(hidden ? 'Unhide' : 'Hide', () => setHidden(it.id, !hidden), { 'aria-label': `${hidden ? 'Unhide' : 'Hide'}: ${it.title}`, 'data-testid': 'aerie-hide' }),
      ),
    );
  }
  return row;
}

/** The compact filter: one button with the number of active choices, and the choices when open (§18.3). */
function filterBar(section: AerieItem[]): HTMLElement[] {
  const f = state.filter;
  const n = filterCount(f);
  const toggle = button(
    n ? `Filter (${n})` : 'Filter',
    () => {
      state.filterOpen = !state.filterOpen;
      render('filter-toggle');
    },
    { class: 'filter-btn', 'aria-expanded': String(state.filterOpen), 'aria-controls': 'filter-panel', 'data-k': 'filter-toggle', 'data-testid': 'aerie-filter-toggle' },
  );
  const out: HTMLElement[] = [el('div', { class: 'filter-row' }, toggle, el('p', { class: 'hint', id: 'swipe-help' }, 'Swipe left to hide, right to mark read.'))];
  if (!state.filterOpen) return out;
  const set = (patch: Partial<ListFilter>, focus: string) => {
    state.filter = { ...state.filter, ...patch };
    render(focus);
  };
  const select = (id: string, label: string, value: string, options: [string, string][], onPick: (v: string) => void) => {
    const sel = el('select', { id, 'data-k': id });
    for (const [v, l] of options) sel.append(el('option', { value: v, selected: v === value }, l));
    sel.addEventListener('change', () => onPick(sel.value));
    return el('div', { class: 'field' }, el('label', { for: id }, label), sel);
  };
  const sources = sourceOptions(section);
  if (f.source && !sources.some((x) => x.id === f.source)) {
    const name = state.items.find((x) => x.source === f.source)?.source_name || 'Unknown source';
    sources.push({ id: f.source, name });
  }
  const hiddenBox = el('input', { type: 'checkbox', id: 'f-hidden', 'data-k': 'f-hidden', checked: f.showHidden });
  hiddenBox.addEventListener('change', () => set({ showHidden: hiddenBox.checked }, 'f-hidden'));
  const panel = el(
    'section',
    { class: 'card filters', id: 'filter-panel', 'aria-label': 'Filter', 'data-testid': 'aerie-filter' },
    select('f-date', 'Date', f.date, (Object.keys(DATE_LABEL) as DateRange[]).map((k) => [k, DATE_LABEL[k]]), (v) => set({ date: v as DateRange }, 'f-date')),
    select('f-source', 'Source', f.source, [['', 'All sources'], ...sources.map((x): [string, string] => [x.id, x.name])], (v) => set({ source: v }, 'f-source')),
    select('f-read', 'Show', f.read, (Object.keys(READ_LABEL) as ReadFilter[]).map((k) => [k, READ_LABEL[k]]), (v) => set({ read: v as ReadFilter }, 'f-read')),
    el('div', { class: 'check' }, hiddenBox, el('label', { for: 'f-hidden' }, 'Show hidden items')),
    n ? button('Clear filter', () => set({ ...DEFAULT_FILTER }, 'filter-toggle'), { 'data-k': 'filter-clear' }) : null,
  );
  out.push(panel);
  return out;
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
    const st = itemState();
    const pinned = state.section === 'town' ? activeAlert(state.filter.showHidden ? visible : visible.filter((x) => !isHiddenItem(st, x.id)), now()) : null;
    if (pinned) {
      const b = el(
        'button',
        { type: 'button', class: 'banner', 'data-k': `item-${pinned.id}`, 'data-testid': 'aerie-alert' },
        el('span', {}, el('span', { class: 'word' }, warnGlyph(), 'TOWN ALERT'), el('span', { class: 't' }, pinned.title)),
        el('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
      );
      b.addEventListener('click', () => activate(pinned.id));
      view.append(b);
    }
    const all = sectionItems(visible, state.section, pinned);
    const list = filterItems(all, state.filter, st, now());
    view.append(...filterBar(all));
    if (!all.length && !pinned) {
      const checked = lastUpdate(state.feeds, state.items);
      view.append(el('div', { class: 'empty', 'data-testid': 'aerie-empty' }, el('p', {}, emptyText(state.section)), checked ? el('p', { class: 'muted' }, `Last checked ${fullDate(checked)}.`) : null));
    } else if (!list.length && all.length) {
      view.append(
        el(
          'div',
          { class: 'empty', 'data-testid': 'aerie-filter-empty' },
          el('p', {}, filterCount(state.filter) ? 'No items match this filter.' : 'Every item here is hidden.'),
          button(filterCount(state.filter) ? 'Clear filter' : 'Show hidden items', () => {
            state.filter = filterCount(state.filter) ? { ...DEFAULT_FILTER } : { ...state.filter, showHidden: true };
            render('filter-toggle');
          }, { 'data-k': 'filter-clear-empty' }),
        ),
      );
    }
    for (const g of groupByDay(list, now())) {
      view.append(el('h2', { class: 'day' }, g.label), el('ul', { class: 'list' }, ...g.items.map((it) => itemRow(it, st))));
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
  const st = itemState();
  const read = isRead(st, it.id);
  const hidden = isHiddenItem(st, it.id);
  const start = startsAt(it);
  const excerpt = String(it.excerpt ?? '').trim();
  const card = el(
    'section',
    { class: 'card', 'aria-labelledby': 'sheet-h', 'data-testid': 'aerie-detail' },
    el('h2', { id: 'sheet-h', tabindex: '-1' }, it.title),
    el('p', { class: 'meta muted' }, el('span', { class: 'src' }, it.source_name || 'Unknown source'), `${it.kind === 'alert' ? ' · Alert' : ''}${t ? ` · ${fullDate(t)}` : ''}`),
    start ? el('p', { 'data-testid': 'aerie-when' }, el('span', { class: 'label' }, 'When: '), fullDate(start)) : null,
    it.location ? el('p', { 'data-testid': 'aerie-where' }, el('span', { class: 'label' }, 'Where: '), it.location) : null,
    // Feed text is plain text from the server and is only ever set as text, never parsed as markup.
    excerpt && excerpt !== it.title.trim() ? el('p', { class: 'excerpt', 'data-testid': 'aerie-excerpt' }, excerpt) : null,
    !hasDetail(it) ? el('p', { class: 'muted', 'data-testid': 'aerie-no-summary' }, 'This feed gives no summary for this item.') : null,
  );
  if (act.kind === 'open') {
    card.append(button('Open article', () => void openLink(it), { class: 'primary wide', 'aria-label': `Open article ${act.where}`, 'data-testid': 'aerie-open' }), el('p', { class: 'helper' }, `Opens ${act.where}.`));
  } else if (act.kind === 'share') {
    card.append(button(act.label, () => void shareLink(it), { class: 'primary wide', 'data-testid': 'aerie-share' }), el('p', { class: 'helper' }, act.helper));
  } else if (act.kind === 'too-long') {
    // Still focusable, never a dead end (D03 §C.8).
    card.append(button(act.label, () => toast('This link is too long to open.'), { class: 'primary wide', 'aria-disabled': 'true', 'data-testid': 'aerie-open' }));
  }
  if (also.length) card.append(el('p', { class: 'also' }, `Also in: ${also.join(', ')}`));
  const actions = el(
    'div',
    { class: 'pair' },
    button(read ? 'Mark unread' : 'Mark read', () => setRead(it.id, !read), { 'data-testid': 'aerie-sheet-read', 'data-k': 'sheet-read' }),
    button(hidden ? 'Unhide' : 'Hide', () => hideFromSheet(it.id, !hidden), { 'data-testid': 'aerie-sheet-hide', 'data-k': 'sheet-hide' }),
  );
  view.append(card, actions, button('Back', closeTop, { class: 'wide', 'data-k': 'sheet-back' }));
  return view;
}

/** Hide from the item page: back to the list (the row is gone), with Undo. */
function hideFromSheet(id: string, hide: boolean): void {
  if (hide) closeTop();
  setHidden(id, hide);
  if (!hide) render(() => document.querySelector<HTMLElement>('[data-testid="aerie-sheet-hide"]'));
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
    const box = el('input', { type: 'checkbox', id, checked: s.hidden_sources.includes(feedSourceId(f)) });
    box.addEventListener('change', () => void saveSettings({ hidden_sources: toggleHidden(settings().hidden_sources, feedSourceId(f), box.checked) }));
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

/**
 * A tap on an item: it is now read. With a summary or meeting details the item page opens; without, the
 * article opens directly (an empty page helps nobody, §18.1). Links this shell cannot open still get the page,
 * which offers Share link.
 */
function activate(id: string): void {
  const it = itemById(id);
  if (!it) {
    toast('That item is no longer available.');
    return;
  }
  if (hasDetail(it) || linkAction(it, state.api, state.shareOnly.has(it.id)).kind !== 'open') {
    openSheet(id);
    return;
  }
  markOpened(id);
  render(`item-${id}`);
  void openLink(it, true);
}

function openSheet(id: string, from: string | null = `item-${id}`): void {
  const it = itemById(id);
  if (!it) {
    toast('That item is no longer available.');
    return;
  }
  markOpened(id);
  state.actionsFor = null;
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

async function openLink(it: AerieItem, fromList = false): Promise<void> {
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
      if (fromList) openSheet(it.id);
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
  state.section = sectionOf(it);
  openSheet(r.id, null);
}

async function main(): Promise<void> {
  const ctx = await sa.ready;
  applyTheme(document.documentElement, ctx);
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
    if (state.view === 'home') refresh();
    else if (state.view === 'sheet' && state.sheetId) {
      // The item is gone from the mirror (retention): keep showing what was open.
      state.sheetItem = items.find((x) => x.id === state.sheetId && !x.deleted) ?? state.sheetItem;
    }
  });
  await sa.data.subscribe<AerieFeed>(COLLECTIONS.feeds, (feeds) => {
    state.feeds = feeds;
    if (state.view === 'home') refresh();
    else if (state.view === 'settings') {
      // Do not rebuild a form while it is being used; status words refresh when it reopens.
    }
  });
  await sa.data.subscribe<Record<string, unknown>>(COLLECTIONS.settings, (items) => {
    state.settingsRec = newest(items as (Record<string, unknown> & { updated?: string; deleted?: boolean })[]);
    if (state.view === 'home') refresh();
  });
  render();
  // The mirror may legitimately hold nothing yet: stop showing "Loading" after one second.
  setTimeout(() => {
    if (!state.loaded) {
      loaded();
      if (state.view === 'home') refresh();
    }
  }, 1000);
  window.addEventListener('online', () => state.view === 'home' && refresh());
  window.addEventListener('offline', () => state.view === 'home' && refresh());
  await sa.app.ready();
  if (state.view === 'home' && !state.pending) document.getElementById('h1')?.focus();
}

void main();
