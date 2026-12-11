<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Shell } from './shell.ts';
  import Setup from './ui/Setup.svelte';
  import Apps from './ui/Apps.svelte';
  import Today from './ui/today/Today.svelte';
  import Week from './ui/today/Week.svelte';
  import QuickAdd from './ui/today/QuickAdd.svelte';
  import { ymd } from './today/agenda.ts';
  import Diagnostics from './ui/Diagnostics.svelte';
  import Settings from './ui/Settings.svelte';
  import SyncCentre from './ui/SyncCentre.svelte';
  import Permissions from './ui/Permissions.svelte';
  import AppManager from './ui/AppManager.svelte';
  import Inbox from './ui/Inbox.svelte';
  import ExportLogs from './ui/ExportLogs.svelte';
  import ShareTarget from './ui/ShareTarget.svelte';
  import ContactSheet from './ui/today/ContactSheet.svelte';
  import EventSheet from './ui/today/EventSheet.svelte';
  import Toasts from './ui/Toasts.svelte';
  import ConsentSheet from './ui/ConsentSheet.svelte';
  import { showToast } from './ui/store.ts';
  import Glyph from './ui/Glyph.svelte';
  import { isDarkTheme } from './core/theme.ts';

  const { shell }: { shell: Shell } = $props();

  type View = 'loading' | 'setup' | 'home' | 'week' | 'apps' | 'app' | 'diagnostics' | 'settings' | 'sync' | 'permissions' | 'appmanager' | 'inbox' | 'exportlogs';
  let view = $state<View>('loading');
  let selectedDay = $state(ymd(new Date()));
  // First frame of Today (snapshot or live), for Diagnostics → Start-up.
  $effect(() => {
    if (view === 'home') requestAnimationFrame(() => shell.markPainted());
  });
  // Phone calendars (ADR-013 #2): read around the day being viewed, and every 5 minutes.
  $effect(() => {
    void shell.calendars.load(selectedDay);
    const t = setInterval(() => void shell.calendars.load(selectedDay), 5 * 60_000);
    return () => clearInterval(t);
  });
  let adding = $state(false);
  // Settings sub-screens (D03 §C.7): Android Back closes the open one before leaving Settings (SA-U4).
  let settingsBack: (() => boolean) | null = null;
  const tabbed = $derived(view === 'home' || view === 'week' || view === 'apps' || view === 'settings');
  let activeApp = $state<string | null>(null);
  // Sync centre and Diagnostics live in Settings (spec §5); Back returns to where they were opened from.
  let returnTo = $state<View>('home');
  function navigate(v: 'sync' | 'diagnostics' | 'settings' | 'permissions' | 'appmanager' | 'inbox' | 'exportlogs', from: View) {
    returnTo = from;
    view = v;
  }
  /** Back from a sub-screen (D03 §C.2): return to where it was opened from, focus on its opener. */
  async function backFrom(v: View, to: View = returnTo) {
    view = to;
    await tick();
    document.querySelector<HTMLElement>(`[data-nav="${v}"]`)?.focus();
  }
  let host: HTMLElement;
  // `shell` is a constant composition root and is never reassigned.
  // svelte-ignore state_referenced_locally
  const shellState = shell.state;
  // `shell` is a constant composition root and is never reassigned.
  // svelte-ignore state_referenced_locally
  const titles = shell.titles;
  // svelte-ignore state_referenced_locally
  const pendingShare = shell.pendingShare;
  // svelte-ignore state_referenced_locally
  const contactSheet = shell.contactSheet;
  // svelte-ignore state_referenced_locally
  const eventSheet = shell.eventSheet;

  $effect(() => {
    const t = $shellState.theme;
    if (t === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.dataset.theme = t;
    // P2-1: light status-bar icons over the black bars of the dark theme, and the reverse.
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const applyBars = () => void shell.broker.setSystemBarsDark(isDarkTheme(t, mq.matches)).catch(() => undefined);
    applyBars();
    mq.addEventListener('change', applyBars);
    return () => mq.removeEventListener('change', applyBars);
  });

  function goHome() {
    if (activeApp) shell.lifecycle.suspend(activeApp);
    activeApp = null;
    view = 'home';
  }

  /**
   * Opens an app: plainly (launcher, Apps, Diagnostics, share), or on a route when a link opened it
   * (`openedBy`, SA-2026-005); a running app is then told with `app.navigate` instead of restarting.
   */
  async function open(appId: string, route = '/', openedBy?: string) {
    activeApp = appId;
    view = 'app';
    shell.routeTo(appId, route, openedBy);
    const st = await shell.lifecycle.launch(appId);
    if (st.state === 'crashed') {
      showToast(`${appId} could not start: ${st.lastError}`, 'error');
      goHome();
    }
  }

  onMount(() => {
    shell.mountHost(host);
    shell.onLinkOpen = (appId, route, openedBy) => void open(appId, route, openedBy);
    shell.onShowView = async (v) => {
      goHome();
      if (v === 'settings') view = 'settings';
      else if (v === 'appmanager') {
        // D03 §C.4: the "<App> is off" toast opens the App manager list (fresh, even from an App
        // detail: render Today first so it remounts); Back returns to Settings, its parent.
        await tick();
        navigate('appmanager', 'settings');
      }
    };
    shell.onAppClosed = (appId) => {
      if (activeApp === appId) {
        activeApp = null;
        view = 'home';
      }
    };
    const offStatus = shell.statuses((all) => {
      const cur = all.find((s) => s.appId === activeApp);
      if (cur && cur.state === 'crashed' && view === 'app') {
        showToast(`${cur.appId} stopped: ${cur.lastError}`, 'error');
        activeApp = null;
        view = 'home';
      }
    });
    let offBack = () => {};
    let offResume = () => {};
    // SA-U4: Back closes the topmost surface; an open consent sheet counts as "not now".
    void shell.broker
      .onBackButton(() => {
        if (shell.consent.get()) shell.decideConsent('dismiss');
        else if (shell.pendingShare.get()) shell.dismissShare();
        else if (shell.contactSheet.get()) shell.contactSheet.set(null);
        else if (shell.eventSheet.get()) shell.eventSheet.set(null);
        else if (adding) adding = false;
        else if (view === 'app' && activeApp && shell.backToApp(activeApp)) return; // the app goes back one of its own screens
        else if (view === 'settings' && settingsBack?.()) return; // a Settings sub-screen closes to the hub
        else if (view !== 'home') goHome();
      })
      .then((f) => (offBack = f));
    void shell.broker
      .onResume(() => {
        void shell.refreshReachability();
        void shell.calendars.load(selectedDay);
      })
      .then((f) => (offResume = f));
    // R3 S2: paint Today from the snapshot while boot runs; boot's answer still wins (e.g. setup).
    void shell.paintSnapshot().then((ok) => {
      if (ok && view === 'loading') view = 'home';
    });
    shell
      .boot()
      .then((v) => {
        view = v;
        // A link that arrived during start-up opens now that Today is shown (SA-2026-005 §5.3).
        if (v === 'home') shell.linksReady();
        else shell.linksSignedOut();
      })
      .catch((err: Error) => {
        showToast(`Startup failed: ${err.message}`, 'error');
        view = 'setup';
      });
    return () => {
      offStatus();
      offBack();
      offResume();
      shell.lifecycle.destroyAll();
    };
  });
</script>

<div class="shell">
  {#if view === 'app' && activeApp}
    <header class="app-bar">
      <button type="button" onclick={goHome} aria-label="Back to launcher">←</button>
      <h1>{$titles[activeApp] ?? shell.bundles.get(activeApp)?.manifest.name ?? activeApp}</h1>
    </header>
  {/if}

  <main class="content" hidden={view === 'app'}>
    {#if view === 'loading'}
      <p class="loading" role="status">Starting…</p>
    {:else if view === 'setup'}
      <Setup {shell} onDone={() => { view = 'home'; shell.linksReady(); }} />
    {:else if view === 'home'}
      <Today {shell} day={selectedDay} onDay={(d) => (selectedDay = d)} onOpen={open} onNavigate={(v) => navigate(v, 'home')} onQuickAdd={() => (adding = true)} />
    {:else if view === 'week'}
      <Week {shell} day={selectedDay} onDay={(d) => (selectedDay = d)} onOpenDay={(d) => { selectedDay = d; view = 'home'; }} />
    {:else if view === 'apps'}
      <Apps {shell} onOpen={open} />
    {:else if view === 'sync'}
      <SyncCentre {shell} onBack={() => (view = returnTo)} />
    {:else if view === 'permissions'}
      <Permissions {shell} onBack={() => (view = returnTo)} />
    {:else if view === 'appmanager'}
      <AppManager {shell} onBack={() => backFrom('appmanager')} />
    {:else if view === 'inbox'}
      <Inbox {shell} onBack={() => backFrom('inbox')} />
    {:else if view === 'exportlogs'}
      <ExportLogs {shell} onBack={() => backFrom('exportlogs', 'diagnostics')} />
    {:else if view === 'diagnostics'}
      <Diagnostics {shell} onBack={() => (view = returnTo)} onOpen={open} onExport={() => (view = 'exportlogs')} />
    {:else if view === 'settings'}
      <Settings {shell} onBack={() => (view = 'home')} onSignedOut={() => (view = 'setup')} onNavigate={(v) => navigate(v, 'settings')} registerBack={(h) => (settingsBack = h)} />
    {/if}
  </main>

  <section class="host" bind:this={host} hidden={view !== 'app'} aria-label="Running app" data-testid="subapp-host"></section>
  {#if tabbed}
    <nav class="tabs" aria-label="Main">
      <button type="button" aria-current={view === 'home' ? 'page' : undefined} onclick={() => { view = 'home'; }}><Glyph name="focus" /><span>Today</span></button>
      <button type="button" aria-current={view === 'week' ? 'page' : undefined} onclick={() => (view = 'week')}><Glyph name="calendar" /><span>Week</span></button>
      <button type="button" class="add" aria-label="Add to agenda" data-testid="add-button" onclick={() => (adding = true)}><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" /></svg></button>
      <button type="button" aria-current={view === 'apps' ? 'page' : undefined} onclick={() => (view = 'apps')}><Glyph name="apps" /><span>Apps</span></button>
      <button type="button" aria-current={view === 'settings' ? 'page' : undefined} onclick={() => (view = 'settings')}><Glyph name="settings" /><span>Settings</span></button>
    </nav>
  {/if}
  {#if adding}
    <QuickAdd {shell} day={selectedDay} onClose={() => (adding = false)} />
  {/if}
  {#if $contactSheet}
    {#key $contactSheet.personId}
      <ContactSheet
        {shell}
        sheet={$contactSheet}
        onOpenContacts={(id) => {
          shell.contactSheet.set(null);
          shell.openLink(`superapp://contacts/person/${id}`);
        }}
      />
    {/key}
  {/if}
  {#if $eventSheet}
    {#key $eventSheet.id}
      <EventSheet {shell} item={$eventSheet} onOpenApp={(appId, route) => void shell.openLink(`superapp://${appId}${route}`)} />
    {/key}
  {/if}
  {#if $pendingShare}
    <ShareTarget {shell} item={$pendingShare} onOpen={(appId) => void open(appId)} />
  {/if}
  <ConsentSheet {shell} />
  <Toasts />
</div>

<style>
  .tabs {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    align-items: center;
    height: var(--nav-height);
    background: var(--color-bg);
    border-top: 1px solid var(--color-border);
  }
  .tabs button {
    min-height: var(--tap-target);
    padding: 0;
    border: 0;
    background: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    font-size: var(--font-size-xs);
    font-weight: var(--weight-medium);
    color: var(--color-text-muted);
  }
  .tabs button[aria-current='page'] {
    color: var(--color-accent);
    font-weight: var(--weight-semibold);
  }
  .tabs .add {
    justify-self: center;
    width: 52px;
    height: 52px;
    border-radius: 50%;
    background: var(--color-accent-fill);
    color: var(--color-accent-text);
  }
  .shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }
  .app-bar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: var(--header-height);
    padding: 0 var(--space-2);
    background: var(--color-bg);
    border-bottom: 1px solid var(--color-border);
  }
  .app-bar button {
    border: 0;
    background: none;
    min-width: var(--tap-target);
    padding: 0;
  }
  .app-bar h1 {
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior-y: contain;
  }
  .content[hidden],
  .host[hidden] {
    display: none;
  }
  .host {
    flex: 1;
    min-height: 0;
  }
  .loading {
    padding: var(--space-6);
    color: var(--color-text-muted);
  }
</style>
