<script module lang="ts">
  // Last known hub summaries (D03 §C.7): shown immediately on the next visit and updated in place.
  let lastDigest = $state<string | null>(null);
  let lastPush = $state<boolean | null>(null);
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Shell, ShellState } from '../shell.ts';
  import { SHELL_VERSION } from '../shell.ts';
  import { showToast } from './store.ts';
  import DigestSettings from './DigestSettings.svelte';
  import CalendarSettings from './CalendarSettings.svelte';
  import Glyph from './Glyph.svelte';
  import EyeToggle from './EyeToggle.svelte';
  import { customNames, labelNames } from '../today/labels.ts';

  type Sub = 'calendars' | 'digest' | 'notifications' | 'server';
  const TITLES: Record<Sub, string> = { calendars: 'Calendars & Labels', digest: 'Local news & Digest', notifications: 'Notifications', server: 'Server & Account' };

  const {
    shell,
    onBack,
    onSignedOut,
    onNavigate,
    registerBack,
  }: {
    shell: Shell;
    onBack: () => void;
    onSignedOut: () => void;
    onNavigate: (v: 'sync' | 'diagnostics' | 'permissions' | 'appmanager' | 'inbox') => void;
    /** Lets the shell's Android Back handler close a sub-screen before leaving Settings (SA-U4). */
    registerBack?: (handler: (() => boolean) | null) => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const syncState = shell.sync.status;
  // `shell` is a constant composition root and is never reassigned.
  // svelte-ignore state_referenced_locally
  const shellState = shell.state;
  // svelte-ignore state_referenced_locally
  const todayHealth = shell.today.healthEnabled;

  // --- Hub ⇄ sub-screen (D03 §C.7): one `sub` state; Back restores the opener row and scroll. ---
  let sub = $state<Sub | null>(null);
  let h1El = $state<HTMLElement | null>(null);
  let opener: Sub | null = null;
  let hubScroll = 0;
  const scroller = () => document.querySelector<HTMLElement>('main.content');

  async function openSub(s: Sub) {
    hubScroll = scroller()?.scrollTop ?? 0;
    opener = s;
    sub = s;
    await tick();
    if (scroller()) scroller()!.scrollTop = 0;
    h1El?.focus();
  }

  async function closeSub(): Promise<boolean> {
    if (!sub) return false;
    const row = opener;
    sub = null;
    await tick();
    if (scroller()) scroller()!.scrollTop = hubScroll;
    if (row) document.querySelector<HTMLElement>(`[data-nav="${row}"]`)?.focus({ preventScroll: true });
    return true;
  }

  $effect(() => {
    registerBack?.(() => {
      if (!sub) return false;
      void closeSub();
      return true;
    });
    return () => registerBack?.(null);
  });

  async function changeTheme(e: Event) {
    await shell.setTheme((e.currentTarget as HTMLSelectElement).value as ShellState['theme']);
  }

  async function toggleTodayHealth(e: Event) {
    const on = (e.currentTarget as HTMLInputElement).checked;
    await shell.today.setHealthEnabled(on);
    showToast(on ? 'Steps and active calories will show on Today.' : 'Health is no longer shown on Today.');
  }

  // CA-20: which weather categories Today's agenda shows (phone-local `weather.agenda.v1`). Exact D03 §D.4 words.
  // svelte-ignore state_referenced_locally
  const wxPrefs = shell.today.wxPrefs;
  let wxAnnounce = $state('');
  const WX_ROWS = [
    { key: 'precipStarts', label: 'Precipitation starts', name: 'precipitation starts', note: '' },
    { key: 'severeWeather', label: 'Severe weather alerts', name: 'severe weather alerts', note: "You won't see severe weather alerts on Today." },
    { key: 'astroEvents', label: 'Astronomical & environmental events', name: 'astronomical and environmental events', note: '' },
  ] as const;
  async function toggleWx(row: (typeof WX_ROWS)[number], hide: boolean) {
    try {
      await shell.today.setWxPref(row.key, !hide);
      wxAnnounce = `${row.label} ${hide ? 'hidden' : 'shown'}.`;
    } catch {
      showToast("Couldn't save weather settings.");
    }
    await tick();
    document.getElementById(`wx-eye-${row.key}`)?.focus();
  }

  async function toggleSafeMode(e: Event) {
    const on = (e.currentTarget as HTMLInputElement).checked;
    await shell.setSafeMode(on);
    showToast(on ? 'Safe mode on: all subapps disabled.' : 'Safe mode off.');
  }

  // SA-2026-005 S2 (D03 §C.1): the inbox's unread count and the App manager's attention count.
  // svelte-ignore state_referenced_locally
  const inboxUnread = shell.inboxUnread;
  let appsValue = $state('');
  $effect(() => {
    void shell.appManager().then((rows) => {
      const look = rows.filter((r) => r.lastError || !r.sdkOk || r.state === 'crashed').length;
      appsValue = look ? `${look} needs a look` : `${rows.length} apps`;
    });
  });

  // svelte-ignore state_referenced_locally
  const quiet = shell.quietHours;
  // svelte-ignore state_referenced_locally
  const reach = shell.reachReminder;
  // svelte-ignore state_referenced_locally
  const calState = shell.calendars.state;
  // svelte-ignore state_referenced_locally
  const calSettings = shell.calendars.settings;
  // svelte-ignore state_referenced_locally
  const calList = shell.calendars.calendars;

  // Hub summaries from local state first; server-backed ones keep their last known value.
  const calSummary = $derived.by(() => {
    if ($calState === 'unavailable') return 'Not available here';
    if ($calState !== 'on') return 'Off';
    const shown = $calList.filter((c) => ($calSettings.map[c.id] ?? 'you') !== 'hidden').length;
    const names = customNames($labelNames).slice(0, 2);
    return names.length ? `${shown} shown · ${names.join(', ')}` : `${shown} shown`;
  });
  const notifySummary = $derived(`${lastPush === null ? '' : lastPush ? 'Push on · ' : 'Push off · '}Quiet ${$quiet.start}–${$quiet.end}`);
  const serverHost = $derived.by(() => {
    const u = $shellState.serverUrl;
    if (!u) return 'Not configured';
    try {
      return new URL(u).host || u;
    } catch {
      return u;
    }
  });

  onMount(() => {
    void shell.calendars.init();
    void shell.today.loadWxPrefs();
    void shell.server
      .digestSources()
      .then((rows) => {
        const failing = rows.filter((s) => s.status === 'failing' || s.status === 'no_feed').length;
        const working = rows.filter((s) => s.status === 'working').length;
        lastDigest = rows.length ? `${rows.length} source${rows.length === 1 ? '' : 's'} · ${failing ? `${failing} failing` : `${working} working`}` : 'No sources yet';
      })
      .catch(() => undefined);
    void shell
      .notifySubscription()
      .then((s) => {
        if (s) lastPush = s.configured;
      })
      .catch(() => undefined);
  });

  // Departure alerts (D03 §A.3): exact timing is re-read on open and when the app returns from the system page.
  let exactOn = $state<boolean | null>(null);
  $effect(() => {
    if (sub !== 'notifications') return;
    const read = () => void shell.exactAlarmsAllowed().then((v) => (exactOn = v));
    read();
    const onVisible = () => document.visibilityState === 'visible' && read();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  });

  // Status-bar next-up chip (ADR-021 #6, T-97): off by default; phone-local.
  let chipOn = $state(false);
  $effect(() => {
    if (sub !== 'notifications') return;
    void shell.statusChipEnabled().then((v) => (chipOn = v));
  });
  async function changeChip(e: Event) {
    const el = e.currentTarget as HTMLInputElement;
    const want = el.checked;
    const ok = await shell.setStatusChip(want);
    if (!ok) {
      el.checked = chipOn = !want;
      showToast(want ? 'Notifications are off for Supra in Android Settings.' : "Couldn't change the status-bar chip.", 'error');
      return;
    }
    chipOn = want;
    showToast(want ? 'Status-bar next-up chip on.' : 'Status-bar next-up chip off.');
  }

  async function changeReach(patch: { on?: boolean; time?: string }) {
    const ok = await shell.setReachReminder({ ...shell.reachReminder.get(), ...patch });
    if (!ok) showToast('Notifications are off for Supra in Android Settings.', 'error');
    else if (patch.on !== undefined) showToast(patch.on ? `Daily reach-out reminder at ${shell.reachReminder.get().time}.` : 'Daily reach-out reminder off.');
  }
  let subscription = $state<{ url: string | null; configured: boolean } | null>(null);
  let pushBusy = $state(false);

  async function changeQuiet(which: 'start' | 'end', e: Event) {
    const v = (e.currentTarget as HTMLInputElement).value;
    if (!/^\d{2}:\d{2}$/.test(v)) return;
    await shell.setQuietHours({ ...$quiet, [which]: v });
    showToast(`Quiet hours ${which === 'start' ? 'start' : 'end'} at ${v}.`);
  }

  async function testLocal() {
    try {
      const r = await shell.testLocalNotification();
      if (!r.shown) showToast('Notifications are off for Supra in Android Settings.', 'error');
      else if (r.heldUntil) showToast(`Quiet hours: the test notification will arrive at ${r.heldUntil.toTimeString().slice(0, 5)}.`);
    } catch (err) {
      showToast(`Couldn't show a notification: ${(err as Error).message}`, 'error');
    }
  }

  async function showSubscription() {
    try {
      subscription = await shell.notifySubscription();
      if (!subscription) showToast('Sign in first.', 'error');
      else lastPush = subscription.configured;
    } catch (err) {
      showToast(`Couldn't reach the server: ${(err as Error).message}`, 'error');
    }
  }

  async function copySubscription() {
    if (!subscription?.url) return;
    try {
      await navigator.clipboard.writeText(subscription.url);
      showToast('Copied. Paste it into the ntfy app.');
    } catch {
      showToast('Copy failed. Select the address and copy it by hand.', 'error');
    }
  }

  async function testPush() {
    pushBusy = true;
    try {
      const r = await shell.sendTestPush();
      showToast(r.limited ? 'Too many pushes just now. Try again later.' : r.sent > 0 ? `Test push sent to ${r.sent} of ${r.devices} device(s).` : `No push sent (${r.error ?? 'ntfy is not set up on the server'}).`, r.sent > 0 ? 'info' : 'error');
    } catch (err) {
      showToast(`Couldn't reach the server: ${(err as Error).message}`, 'error');
    } finally {
      pushBusy = false;
    }
  }

  // svelte-ignore state_referenced_locally
  let grantCount = $state(shell.grants.entries().length);
  $effect(() => shell.grants.onChange(() => (grantCount = shell.grants.entries().length)));

  async function signOut() {
    await shell.signOut();
    lastDigest = null;
    lastPush = null;
    showToast('Signed out.');
    onSignedOut();
  }
</script>

{#if sub}
  <header class="bar">
    <button type="button" onclick={closeSub} aria-label="Back to Settings">←</button>
    <h1 tabindex="-1" bind:this={h1El}>{TITLES[sub]}</h1>
  </header>

  {#if sub === 'calendars'}
    <CalendarSettings {shell} />
  {:else if sub === 'digest'}
    <DigestSettings {shell} />
  {:else if sub === 'notifications'}
    <section class="section" aria-labelledby="notify-h" data-testid="settings-notifications">
      <h2 id="notify-h">Quiet hours</h2>
      <p class="muted">During quiet hours only urgent alerts come through; nudges and briefs wait until the end.</p>
      <div class="two">
        <div>
          <label for="quiet-start">Quiet from</label>
          <input id="quiet-start" type="time" value={$quiet.start} onchange={(e) => changeQuiet('start', e)} />
        </div>
        <div>
          <label for="quiet-end">Until</label>
          <input id="quiet-end" type="time" value={$quiet.end} onchange={(e) => changeQuiet('end', e)} />
        </div>
      </div>
      <div class="buttons">
        <button type="button" onclick={testLocal}>Send a test notification</button>
      </div>
      <h3 id="departure-h">Departure alerts</h3>
      <p data-testid="departure-exact">{exactOn === null ? 'Exact timing: checking…' : exactOn ? 'Exact timing: On' : 'Exact timing: Off · may arrive up to 10 minutes late'}</p>
      {#if exactOn === false}
        <div class="buttons">
          <button type="button" data-testid="allow-exact" onclick={() => void shell.openExactAlarmSettings()}>Allow exact timing</button>
        </div>
      {/if}
      <p class="muted small">Departure alerts ignore quiet hours.</p>
      <h3 id="chip-h">Status-bar next-up chip</h3>
      <label class="checkrow" data-testid="status-chip" style="min-height: 48px">
        <input type="checkbox" role="switch" checked={chipOn} aria-describedby="chip-note" onchange={changeChip} />
        Show my next event in the status bar
      </label>
      <p id="chip-note" class="muted small">Off by default. On a locked phone it shows only a time, like "Leave 2:35 PM" or "Next at 3:00 PM", never the event name. The home-screen widget shows the event name to anyone who can see your home screen.</p>
      <h3>Daily reach-out reminder</h3>
      <label class="checkrow" data-testid="reach-reminder">
        <input type="checkbox" checked={$reach.on} onchange={(e) => changeReach({ on: (e.currentTarget as HTMLInputElement).checked })} />
        Remind me who to reach out to
      </label>
      {#if $reach.on}
        <div class="two">
          <div>
            <label for="reach-time">At</label>
            <input id="reach-time" type="time" value={$reach.time} onchange={(e) => changeReach({ time: (e.currentTarget as HTMLInputElement).value })} />
          </div>
        </div>
      {/if}
      <p class="muted small">Names whoever has waited longest. <strong>Logged it</strong> logs the touch from the notification; <strong>Message</strong> opens their contact sheet.</p>
      <h3>Push from your server</h3>
      <p class="muted">Alerts from the mini PC (weather warnings, the evening brief) arrive through the ntfy app, even when Supra is closed. Install ntfy from the Play Store, then subscribe to this device's address.</p>
      {#if subscription}
        {#if subscription.url}
          <p class="sub"><code data-testid="ntfy-subscription">{subscription.url}</code></p>
          <div class="buttons">
            <button type="button" onclick={copySubscription}>Copy address</button>
            <button type="button" onclick={testPush} disabled={pushBusy}>{pushBusy ? 'Sending…' : 'Send a test push'}</button>
          </div>
          <p class="muted small">In ntfy: + → Subscribe to topic → paste the address (it includes your server). Keep it private: anyone with it could read these pushes.</p>
        {:else}
          <p class="muted" data-testid="ntfy-not-configured">Push isn't set up on the server yet. Re-run tools\install-windows.ps1 on the mini PC (it installs ntfy), then come back here.</p>
        {/if}
      {:else}
        <button type="button" onclick={showSubscription}>Set up push</button>
      {/if}
    </section>
  {:else}
    <section class="section" aria-labelledby="server-h">
      <h2 id="server-h">Server</h2>
      <p data-testid="settings-server">{$shellState.serverUrl ?? 'Not configured'}</p>
    </section>
    <section class="section" aria-labelledby="account-h">
      <h2 id="account-h">Account</h2>
      <p class="muted">Signed in as {$shellState.user?.email ?? '—'}</p>
      <button type="button" onclick={signOut}>Sign out</button>
    </section>
    <section class="section" aria-labelledby="about-h">
      <h2 id="about-h">About</h2>
      <p>~Supra~ shell {SHELL_VERSION}</p>
    </section>
  {/if}
{:else}
  <header class="bar">
    <button type="button" onclick={onBack} aria-label="Back to launcher">←</button>
    <h1>Settings</h1>
  </header>

  <section class="section" aria-labelledby="supra-h">
    <h2 id="supra-h">Your Supra</h2>
    <ul class="nav">
      <li>
        <button type="button" class="navrow" data-nav="calendars" data-testid="settings-nav-calendars" onclick={() => openSub('calendars')} aria-describedby="cal-row-state">
          <span class="nt"><span class="nl">Calendars &amp; Labels</span><span class="nv" id="cal-row-state" aria-hidden="true">{calSummary}</span></span><span class="chev" aria-hidden="true"><Glyph name="chevron" size={20} /></span>
        </button>
      </li>
      <li>
        <button type="button" class="navrow" data-nav="digest" data-testid="settings-nav-digest" onclick={() => openSub('digest')} aria-describedby={lastDigest ? 'digest-row-state' : undefined}>
          <span class="nt"><span class="nl">Local news &amp; Digest</span><span class="nv" id="digest-row-state" aria-hidden="true">{lastDigest ?? '…'}</span></span><span class="chev" aria-hidden="true"><Glyph name="chevron" size={20} /></span>
        </button>
      </li>
      <li>
        <button type="button" class="navrow" data-nav="notifications" data-testid="settings-nav-notifications" onclick={() => openSub('notifications')} aria-describedby="notify-row-state">
          <span class="nt"><span class="nl">Notifications</span><span class="nv" id="notify-row-state" aria-hidden="true">{notifySummary}</span></span><span class="chev" aria-hidden="true"><Glyph name="chevron" size={20} /></span>
        </button>
      </li>
    </ul>
  </section>

  <section class="section" aria-labelledby="display-h">
    <h2 id="display-h">Display</h2>
    <ul class="plain">
      <li>
        <label for="theme">Theme</label>
        <select id="theme" value={$shellState.theme} onchange={changeTheme} aria-describedby="theme-note">
          <option value="system">System (Veridian)</option>
          <option value="veridian">Veridian</option>
          <option value="dark">Dark (Obsidian)</option>
          <option value="light">Light</option>
        </select>
        <p class="muted" id="theme-note">Apps you add keep their own dark colours.</p>
      </li>
      <li>
        <div class="row">
          <input id="today-health" type="checkbox" checked={$todayHealth} onchange={toggleTodayHealth} aria-describedby="today-health-note" />
          <label for="today-health">Show steps and active calories on Today</label>
        </div>
        <p class="muted" id="today-health-note">Read live from Health Connect when Today opens; never stored, synced or logged. Needs the Android app and Health Connect access.</p>
      </li>
      <li>
        <div class="row">
          <input id="safe-mode" type="checkbox" checked={$shellState.safeMode} onchange={toggleSafeMode} />
          <label for="safe-mode">Safe mode (start with all subapps disabled)</label>
        </div>
      </li>
    </ul>
  </section>

  <section class="section" aria-labelledby="wx-h" data-testid="settings-weather-today">
    <h2 id="wx-h">Weather on Today</h2>
    <p class="muted" id="wx-note">Show on Today's agenda</p>
    <ul class="plain" aria-describedby="wx-note">
      {#each WX_ROWS as row (row.key)}
        {@const hidden = !$wxPrefs[row.key]}
        <li class="wxrow">
          <div class="wxline">
            <span class="wxlabel" class:dim={hidden}>{row.label}{#if hidden} · Hidden{/if}</span>
            <EyeToggle id={`wx-eye-${row.key}`} testid={`wx-eye-${row.key}`} name={row.name} {hidden} onToggle={() => toggleWx(row, !hidden)} />
          </div>
          {#if hidden && row.note}<p class="muted">{row.note}</p>{/if}
        </li>
      {/each}
    </ul>
    <p class="visually-hidden" role="status" aria-live="polite">{wxAnnounce}</p>
  </section>

  <section class="section" aria-labelledby="system-h">
    <h2 id="system-h">Apps &amp; System</h2>
    <ul class="nav">
      <li>
        <button type="button" class="navrow" data-nav="appmanager" onclick={() => onNavigate('appmanager')} aria-describedby="apps-row-state"><span class="nt"><span class="nl">App manager</span><span class="nv" id="apps-row-state" aria-hidden="true">{appsValue}</span></span><span class="chev" aria-hidden="true"><Glyph name="chevron" size={20} /></span></button>
      </li>
      <li>
        <button type="button" class="navrow" data-nav="inbox" data-testid="settings-inbox" onclick={() => onNavigate('inbox')} aria-describedby="inbox-row-state"><span class="nt"><span class="nl">Inbox</span><span class="nv" id="inbox-row-state" aria-hidden="true">{$inboxUnread ? `${$inboxUnread} unread` : 'Nothing new'}</span></span><span class="chev" aria-hidden="true"><Glyph name="chevron" size={20} /></span></button>
      </li>
      <li>
        <button type="button" class="navrow" data-nav="sync" onclick={() => onNavigate('sync')} aria-describedby="sync-row-state">
          <span class="nt"><span class="nl">Sync centre</span><span class="nv" id="sync-row-state" aria-hidden="true" data-state={$syncState.label}>{$syncState.label === 'Pending' ? `Pending (${$syncState.queued})` : $syncState.label}</span></span><span class="chev" aria-hidden="true"><Glyph name="chevron" size={20} /></span>
        </button>
      </li>
      <li>
        <button type="button" class="navrow" data-nav="permissions" onclick={() => onNavigate('permissions')} aria-describedby="perm-row-state"><span class="nt"><span class="nl">Permissions</span><span class="nv" id="perm-row-state" aria-hidden="true">{grantCount} decided</span></span><span class="chev" aria-hidden="true"><Glyph name="chevron" size={20} /></span></button>
      </li>
      <li>
        <button type="button" class="navrow" data-nav="diagnostics" onclick={() => onNavigate('diagnostics')}><span class="nt"><span class="nl">Diagnostics</span></span><span class="chev" aria-hidden="true"><Glyph name="chevron" size={20} /></span></button>
      </li>
      <li>
        <button type="button" class="navrow" data-nav="server" data-testid="settings-nav-server" onclick={() => openSub('server')} aria-describedby="server-row-state"><span class="nt"><span class="nl">Server &amp; Account</span><span class="nv" id="server-row-state" aria-hidden="true">{serverHost}</span></span><span class="chev" aria-hidden="true"><Glyph name="chevron" size={20} /></span></button>
      </li>
    </ul>
  </section>
{/if}

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: var(--header-height);
    padding: 0 var(--space-2);
    background: var(--color-bg);
    border-bottom: 1px solid var(--color-border);
  }
  .bar button {
    border: 0;
    background: none;
    min-width: var(--tap-target);
    padding: 0;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3);
    margin-bottom: var(--space-3);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  h3 {
    margin: var(--space-4) 0 var(--space-1);
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
  }
  .sub code {
    display: block;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    word-break: break-all;
  }
  .small {
    font-size: var(--font-size-xs);
  }
  .nav,
  .plain {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .nav {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  .nav li + li {
    border-top: 1px solid var(--color-border);
  }
  .plain li + li {
    margin-top: var(--space-3);
  }
  .navrow {
    width: 100%;
    min-height: var(--tap-target);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    border: 0;
    border-radius: 0;
    background: var(--color-surface);
    text-align: left;
  }
  .nt {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .nl {
    font-size: var(--font-size-lg);
  }
  .nv {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nv[data-state='Error'] {
    color: var(--color-danger);
  }
  .nv[data-state='Offline'] {
    color: var(--color-warning);
  }
  .chev {
    flex: none;
    display: inline-flex;
    color: var(--color-text-muted);
  }
  h1 {
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
    margin: 0;
  }
  h2 {
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
    margin: 0 0 var(--space-3);
  }
  .checkrow {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--tap-target);
  }
  .checkrow input {
    flex: none;
    width: 22px;
    height: 22px;
    min-height: 0;
    padding: 0;
    margin: 0;
  }
  .section {
    padding: var(--space-4);
    border-bottom: 1px solid var(--color-border);
  }
  .muted {
    color: var(--color-text-muted);
  }
  label {
    display: block;
    font-weight: 600;
    margin-bottom: var(--space-2);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .row input {
    width: var(--space-6);
    min-height: var(--space-6);
  }
  .row label {
    margin: 0;
  }
  .wxline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 56px;
  }
  .wxlabel {
    flex: 1;
    min-width: 0;
    font-weight: 600;
  }
  .wxlabel.dim {
    color: var(--color-text-muted);
  }
</style>
