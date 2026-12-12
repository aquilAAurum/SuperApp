// Home Director shell integration (SA-2026-018): bottom nav, routing (deep links only navigate or prefill, T-66),
// theme, toasts, Android Back (sheets close before tabs), live sync and the Today glance. Screens live in
// checklist-view.ts, chores-view.ts and assets-view.ts (Appliances); text only reaches the DOM via dom.ts.
import { applyTheme } from './theme.ts';
import { assetsView, openAssetDetail, refreshDetail } from './assets-view.ts';
import { choresView } from './chores-view.ts';
import { h } from './dom.ts';
import { openFlagIssue } from './flag.ts';
import { publish } from './glance.ts';
import { checklistModel, checklistView, glanceItems } from './checklist-view.ts';
import { setFamilyLabels } from './family.ts';
import { refreshItemDetail } from './item-detail.ts';
import { refreshManualPanel } from './manual-view.ts';
import { closeAllSheets, closeTopSheet, initEditingMode, sheetOpen } from './sheet.ts';
import { LIVE, S, TABS, assetById, consumeOwnEcho, loadAll, loadCapabilities, loadCollections, logCount, sa, ui, type Tab, type ToastOpts } from './store.ts';
import { skeleton } from './widgets.ts';

const $ = (id: string): HTMLElement => document.getElementById(id)!;
let toastTimer = 0;

function view(): HTMLElement[] {
  switch (S.tab) {
    case 'chores': return choresView();
    case 'assets': return assetsView();
    default: return checklistView();
  }
}

function renderNav(): void {
  $('tabs').replaceChildren(...TABS.map((t) => h('button', { type: 'button', 'aria-current': S.tab === t.id ? 'page' : null, onclick: () => go(t.id) }, t.label)));
}

function render(focusKey?: string): void {
  const main = $('main');
  const keep = focusKey ?? (document.activeElement instanceof HTMLElement ? document.activeElement.dataset.k : undefined);
  const scroll = window.scrollY;
  main.setAttribute('aria-busy', S.ready ? 'false' : 'true');
  main.replaceChildren(...(S.ready ? view() : [h('h1', {}, 'Home Director'), ...skeleton()]));
  renderNav();
  if (keep) main.querySelector<HTMLElement>(`[data-k="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true });
  window.scrollTo(0, scroll);
  refreshDetail();
  refreshItemDetail();
  refreshManualPanel();
  syncBack();
  if (S.ready) queuePublish();
}

// ---------------------------------------------------------------- Today glance (best effort, de-duplicated, serialised)

let deferWrites = false;
let lastSig = '';
let publishing: Promise<void> = Promise.resolve();
function queuePublish(): void {
  if (deferWrites) return;
  const due = glanceItems(checklistModel());
  const input = { today: S.today, count: due.length, ...(due[0] ? { firstTitle: due[0].title } : {}) };
  const sig = JSON.stringify(input);
  if (sig === lastSig) return;
  lastSig = sig;
  publishing = publishing.then(() => publish(sa.data, input)).catch(() => {
    lastSig = '';
  });
}

// ---------------------------------------------------------------- navigation

function go(tab: Tab): void {
  closeAllSheets();
  S.tab = tab;
  render();
  window.scrollTo(0, 0);
  const t = $('main').querySelector<HTMLElement>('h1');
  if (t) {
    t.tabIndex = -1;
    t.focus({ preventScroll: true });
  }
}

function toast(message: string, opts: ToastOpts = {}): void {
  const box = $('toast');
  clearTimeout(toastTimer);
  const close = (): void => box.replaceChildren();
  const actions = (opts.actions ?? []).map((a) => h('button', { type: 'button', onclick: () => { close(); a.run(); } }, a.label));
  box.replaceChildren(
    h('div', {}, h('span', {}, message), ...actions, opts.undo ? h('button', { type: 'button', onclick: () => { const u = opts.undo; close(); void u?.(); } }, 'Undo') : null),
  );
  toastTimer = window.setTimeout(close, opts.ms ?? 6000);
}

let backOn = false;
function syncBack(): void {
  const want = S.tab !== 'today' || sheetOpen();
  if (want === backOn) return;
  backOn = want;
  void sa.app.handleBack(want).catch(() => undefined);
}

function onBack(): void {
  if (closeTopSheet()) return;
  if (S.tab !== 'today') go('today');
}

/** Deep links only navigate or prefill an unsaved form: the route is untrusted text, matched against a fixed list, ids are checked against local records, and nothing is written (T-66). */
function openRoute(route: string): void {
  const [rawPath = '', rawQuery = ''] = route.split('#')[0]!.split('?');
  const path = rawPath.replace(/\/+$/, '');
  const lower = path.toLowerCase();
  const hit = TABS.find((t) => t.path === lower || t.alias === lower);
  if (hit) return go(hit.id);
  const idOk = (v: string | null | undefined): v is string => !!v && /^[A-Za-z0-9_-]{1,40}$/.test(v);
  const detail = /^\/(?:assets|appliances)\/([^/]+)$/i.exec(path);
  if (detail) {
    go('assets');
    const id = detail[1];
    if (idOk(id) && assetById(id)) openAssetDetail(id);
    else toast("We couldn't find that item.");
    return;
  }
  if (lower === '/flag') {
    go('assets');
    const id = new URLSearchParams(rawQuery).get('asset');
    if (id === null || id === '') return openFlagIssue();
    if (idOk(id) && assetById(id)) return openFlagIssue({ assetId: id });
    toast("We couldn't find that item.");
  }
}

// ---------------------------------------------------------------- live sync

/** Only collections that changed are re-read; the echo of our own writes is ignored (the state is already updated). */
function subscribeLive(): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let loading: Promise<void> = Promise.resolve();
  const dirty = new Set<string>();
  const flush = (): void => {
    timer = null;
    const which = [...dirty];
    dirty.clear();
    loading = loading.then(async () => {
      await loadCollections(which);
      render();
    }).catch(() => undefined);
  };
  for (const c of LIVE) {
    void sa.data.subscribe(c, () => {
      if (consumeOwnEcho(c)) return;
      dirty.add(c);
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, 80);
    }, {}).catch(() => undefined);
  }
}

async function main(): Promise<void> {
  ui.render = render;
  ui.toast = toast;
  ui.syncBack = syncBack;
  ui.go = go;
  initEditingMode();
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sheetOpen()) $('toast').replaceChildren();
  });
  render();
  const ctx = await sa.ready;
  applyTheme(document.documentElement, ctx);
  await sa.app.setTitle('Home Director');
  sa.app.onBack(onBack);
  sa.app.onNavigate((e) => openRoute(e.route));
  sa.data.onSyncFailed(() => toast('A change needs attention. Open the Sync centre.'));
  const start = await sa.app.getContext().catch(() => null);
  // Family names from Settings, if this shell passes them (see family.ts); the defaults otherwise.
  setFamilyLabels((start as { familyLabels?: unknown } | null)?.familyLabels);
  // T-66: an inbound link or cross-app open writes nothing (not even the glance) until the user acts.
  deferWrites = start !== null && start.openedBy !== undefined && start.openedBy !== 'shell';
  if (deferWrites) {
    const undefer = (): void => {
      deferWrites = false;
      queuePublish();
    };
    document.addEventListener('pointerdown', undefer, { capture: true, once: true });
    document.addEventListener('keydown', undefer, { capture: true, once: true });
  }
  await loadCapabilities();
  await loadAll();
  subscribeLive();
  if (start && start.route !== '/') openRoute(start.route);
  else render();
  await sa.app.ready();
  logCount('home.ready', { tasks: S.items.length, assets: S.assets.length });
  window.setInterval(() => {
    const now = new Date();
    const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (ymd !== S.today) void loadAll().then(() => render());
  }, 60_000);
}

main().catch(() => {
  $('main').replaceChildren(h('p', { role: 'alert' }, 'Home Director could not start. Close it and open it again.'));
});
