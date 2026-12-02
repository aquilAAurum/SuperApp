<script lang="ts">
  import type { Shell, ShellState } from '../shell.ts';
  import { SHELL_VERSION } from '../shell.ts';
  import { showToast } from './store.ts';
  import DigestSettings from './DigestSettings.svelte';
  import CalendarSettings from './CalendarSettings.svelte';

  const { shell, onBack, onSignedOut, onNavigate }: { shell: Shell; onBack: () => void; onSignedOut: () => void; onNavigate: (v: 'sync' | 'diagnostics' | 'permissions') => void } = $props();
  // svelte-ignore state_referenced_locally
  const syncState = shell.sync.status;
  // `shell` is a constant composition root and is never reassigned.
  // svelte-ignore state_referenced_locally
  const shellState = shell.state;
  // svelte-ignore state_referenced_locally
  const todayHealth = shell.today.healthEnabled;

  async function changeTheme(e: Event) {
    await shell.setTheme((e.currentTarget as HTMLSelectElement).value as ShellState['theme']);
  }

  async function toggleTodayHealth(e: Event) {
    const on = (e.currentTarget as HTMLInputElement).checked;
    await shell.today.setHealthEnabled(on);
    showToast(on ? 'Steps and active calories will show on Today.' : 'Health is no longer shown on Today.');
  }

  async function toggleSafeMode(e: Event) {
    const on = (e.currentTarget as HTMLInputElement).checked;
    await shell.setSafeMode(on);
    showToast(on ? 'Safe mode on: all subapps disabled.' : 'Safe mode off.');
  }

  type Row = { id: string; name: string; version: string; source: string };
  const rows = (): Row[] =>
    [...shell.bundles.values()]
      .map((b) => ({ id: b.manifest.id, name: b.manifest.name, version: b.manifest.version, source: b.source === 'server' ? 'from server' : 'built in' }))
      .sort((a, b) => a.name.localeCompare(b.name));
  let apps = $state<Row[]>(rows());
  let checking = $state(false);

  async function checkUpdates() {
    checking = true;
    try {
      const res = await shell.checkForUpdates();
      const rejected = res.filter((r) => r.outcome === 'rejected');
      if (rejected.length) showToast(`Update rejected: ${rejected.map((r) => `${r.appId} ${r.version} (${r.reason})`).join('; ')}`, 'error', 8000);
      else if (!res.length) showToast('All subapps are up to date.');
    } catch (err) {
      showToast(`Couldn't check for updates: ${(err as Error).message}`, 'error');
    } finally {
      checking = false;
      apps = rows();
    }
  }

  // svelte-ignore state_referenced_locally
  const quiet = shell.quietHours;
  // svelte-ignore state_referenced_locally
  const reach = shell.reachReminder;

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
    showToast('Signed out.');
    onSignedOut();
  }
</script>

<header class="bar">
  <button type="button" onclick={onBack} aria-label="Back to launcher">←</button>
  <h1>Settings</h1>
</header>

<section class="section" aria-labelledby="system-h">
  <h2 id="system-h">System</h2>
  <ul class="nav">
    <li>
      <button type="button" class="navrow" onclick={() => onNavigate('sync')} aria-describedby="sync-row-state">
        <span class="nl">Sync centre</span><span class="nv" id="sync-row-state" aria-hidden="true" data-state={$syncState.label}>{$syncState.label === 'Pending' ? `Pending (${$syncState.queued})` : $syncState.label}</span>
      </button>
    </li>
    <li>
      <button type="button" class="navrow" onclick={() => onNavigate('permissions')} aria-describedby="perm-row-state"><span class="nl">Permissions</span><span class="nv" id="perm-row-state" aria-hidden="true">{grantCount} decided</span></button>
    </li>
    <li>
      <button type="button" class="navrow" onclick={() => onNavigate('diagnostics')}><span class="nl">Diagnostics</span></button>
    </li>
  </ul>
</section>

<section class="section">
  <h2>Server</h2>
  <p data-testid="settings-server">{$shellState.serverUrl ?? 'Not configured'}</p>
  <p class="muted">Signed in as {$shellState.user?.email ?? '—'}</p>
  <button type="button" onclick={signOut}>Sign out</button>
</section>

<CalendarSettings {shell} />

<DigestSettings {shell} />

<section class="section" aria-labelledby="notify-h" data-testid="settings-notifications">
  <h2 id="notify-h">Notifications</h2>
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

<section class="section">
  <label for="theme">Theme</label>
  <select id="theme" value={$shellState.theme} onchange={changeTheme}>
    <option value="system">System</option>
    <option value="light">Light</option>
    <option value="dark">Dark</option>
  </select>
</section>

<section class="section">
  <div class="row">
    <input id="today-health" type="checkbox" checked={$todayHealth} onchange={toggleTodayHealth} aria-describedby="today-health-note" />
    <label for="today-health">Show steps and active calories on Today</label>
  </div>
  <p class="muted" id="today-health-note">Read live from Health Connect when Today opens; never stored, synced or logged. Needs the Android app and Health Connect access.</p>
</section>

<section class="section">
  <div class="row">
    <input id="safe-mode" type="checkbox" checked={$shellState.safeMode} onchange={toggleSafeMode} />
    <label for="safe-mode">Safe mode (start with all subapps disabled)</label>
  </div>
</section>

<section class="section" aria-labelledby="subapps-heading">
  <h2 id="subapps-heading">Subapps</h2>
  <ul class="apps" data-testid="settings-subapps">
    {#each apps as a (a.id)}
      <li data-app-id={a.id}>{a.name} <span class="muted">{a.version} · {a.source}</span></li>
    {/each}
  </ul>
  <button type="button" onclick={checkUpdates} disabled={checking}>{checking ? 'Checking…' : 'Check for updates'}</button>
  <p class="muted">Updates are pulled from your server when Supra opens and every 6 hours. An update applies the next time that app starts.</p>
</section>


<section class="section">
  <h2>About</h2>
  <p>~Supra~ shell {SHELL_VERSION}</p>
</section>

<style>
  .apps {
    list-style: none;
    margin: 0 0 var(--space-3);
    padding: 0;
    display: grid;
    gap: var(--space-1);
  }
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
  .nav {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  .nav li + li {
    border-top: 1px solid var(--color-border);
  }
  .navrow {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border: 0;
    border-radius: 0;
    background: var(--color-surface);
    text-align: left;
  }
  .nv {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
  .nv[data-state='Error'] {
    color: var(--color-danger);
  }
  .nv[data-state='Offline'] {
    color: var(--color-warning);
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
</style>
