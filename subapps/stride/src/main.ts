// Stride shell integration: bottom nav, routing (deep links only navigate), theme, toasts and Android Back.
// Screens live in today.ts, checkin.ts, log.ts, plan.ts and trends.ts; text only reaches the DOM via dom.ts.

import { applyTheme } from './theme.ts';
import { checkinView, initCheckin } from './checkin.ts';
import { h } from './dom.ts';
import { publish } from './glance.ts';
import { logView } from './log.ts';
import { closeOnsetSheet } from './onset-sheet.ts';
import { planView } from './plan.ts';
import { startWorkout } from './strength-view.ts';
import { TABS, S, consumeOwnEcho, horizonNow, loadAll, loadCollections, openProposals, sa, todaySessions, ui, type LogTab, type Tab, type ToastOpts } from './store.ts';
import { todayView } from './today.ts';
import { trendsView } from './trends.ts';
import { skeleton } from './widgets.ts';

const $ = (id: string): HTMLElement => document.getElementById(id)!;
let toastTimer = 0;

function view(): HTMLElement[] {
  switch (S.tab) {
    case 'checkin': return checkinView();
    case 'log': return logView();
    case 'plan': return planView();
    case 'trends': return trendsView();
    default: return todayView();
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
  main.replaceChildren(...(S.ready ? view() : [h('h1', {}, 'Boston Marathon 2028'), ...skeleton()]));
  renderNav();
  if (keep) {
    const el = main.querySelector<HTMLElement>(`[data-k="${CSS.escape(keep)}"]`);
    if (el) el.focus({ preventScroll: true });
  }
  window.scrollTo(0, scroll);
  syncBack();
  if (S.ready) queuePublish();
}

// Glance + soft agenda: published after state changes, de-duplicated by content and serialised.
let lastSig = '';
let deferWrites = false;
let publishing: Promise<void> = Promise.resolve();
function queuePublish(): void {
  if (deferWrites) return;
  const hz = horizonNow();
  const input = { today: S.today, eventName: hz.eventName, weekN: hz.weekN, totalWeeks: hz.totalWeeks, plannedToday: todaySessions().filter((s) => s.status === 'planned' || s.status === undefined).length, openProposals: openProposals().length };
  const sessions = todaySessions();
  // The whole plan rides along so a session moved off (or onto) a day moves its Agenda row too (0.1.1).
  const plan = S.plan.map((s) => ({ ...s }));
  const sig = JSON.stringify([input, sessions.map((s) => [s.id, s.name, s.minutes, s.hour, s.status]), plan.filter((s) => s.date >= S.today).map((s) => [s.id, s.date])]);
  if (sig === lastSig) return;
  lastSig = sig;
  publishing = publishing.then(() => publish(sa.data, input, sessions, plan)).catch(() => {
    lastSig = '';
  });
}

function go(tab: Tab, log?: LogTab): void {
  if (tab === 'checkin' && S.tab !== 'checkin') initCheckin();
  S.tab = tab;
  if (log) S.logTab = log;
  S.swapOpenFor = null;
  render();
  window.scrollTo(0, 0);
  main_focus();
}

function main_focus(): void {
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
  box.replaceChildren(
    h('div', {}, h('span', {}, message), opts.undo ? h('button', { type: 'button', onclick: () => { const u = opts.undo; close(); u?.(); } }, 'Undo') : null),
  );
  toastTimer = window.setTimeout(close, opts.ms ?? 6000);
}

const overlayOpen = (): boolean => S.settingsOpen || S.importing !== null || document.getElementById('overlay-root')!.childElementCount > 0;
let backOn = false;
function syncBack(): void {
  const want = S.tab !== 'today' || overlayOpen();
  if (want === backOn) return;
  backOn = want;
  void sa.app.handleBack(want).catch(() => undefined);
}

function onBack(): void {
  if (closeOnsetSheet()) return;
  if (S.settingsOpen) S.settingsOpen = false;
  else if (S.importing) S.importing = null;
  else if (S.tab !== 'today') return go('today');
  render();
}

/** Deep links only navigate: the route is untrusted text, matched against a fixed list, and nothing is written (T-66). */
function openRoute(route: string): void {
  const path = route.split(/[?#]/)[0]!.replace(/\/+$/, '').toLowerCase();
  const query = new URLSearchParams(route.split('?')[1] ?? '');
  const hit = TABS.find((t) => t.path === path);
  if (!hit) return;
  const log = query.get('tab');
  go(hit.id, hit.id === 'log' && (log === 'strength' || log === 'endurance' || log === 'weighin') ? log : undefined);
}

const LIVE = ['stride_activities', 'stride_workouts', 'stride_readiness', 'stride_body_comp', 'stride_goals', 'stride_settings', 'core_nutrition_day', 'core_forecast'];

/** A workout opened before the first pull finished has no history and no user input: rebuild its rows from synced data. */
function refreshPristineWorkout(): void {
  const w = S.workout;
  if (!w || w.summary || w.sessionId !== null) return;
  if (!w.rows.every((r) => r.from === null && r.sets.every((s) => !s.done))) return;
  if (w.rows.some((r) => r.sets.length > 0 || r.onsets.length > 0)) return;
  startWorkout(w.template.id);
}

/** Live sync: the local mirror fills asynchronously after the first list(), so reload (debounced) when records arrive. Drafts (cardio, check-in, import) live outside loadAll's state and are untouched. */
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
      refreshPristineWorkout();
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
  render();
  const ctx = await sa.ready;
  applyTheme(document.documentElement, ctx);
  await sa.app.setTitle('Stride');
  sa.app.onBack(onBack);
  sa.app.onNavigate((e) => openRoute(e.route));
  sa.data.onSyncFailed(() => toast('A change needs attention. Open the Sync centre.'));
  const start = await sa.app.getContext().catch(() => null);
  // T-66: an inbound link or cross-app open writes nothing until the user acts.
  deferWrites = start !== null && start.openedBy !== undefined && start.openedBy !== 'shell';
  if (deferWrites) {
    const undefer = (): void => { deferWrites = false; };
    document.addEventListener('pointerdown', undefer, { capture: true, once: true });
    document.addEventListener('keydown', undefer, { capture: true, once: true });
  }
  await loadAll();
  subscribeLive();
  if (start && start.route !== '/') openRoute(start.route);
  else render();
  await sa.app.ready();
  window.setInterval(() => {
    const now = new Date();
    const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (ymd !== S.today) void loadAll().then(() => render());
  }, 60_000);
}

main().catch(() => {
  $('main').replaceChildren(h('p', { role: 'alert' }, 'Stride could not start. Close it and open it again.'));
});
