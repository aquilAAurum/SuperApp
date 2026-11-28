<script lang="ts">
  import type { Shell, ShellState } from '../shell.ts';
  import { SHELL_VERSION } from '../shell.ts';
  import { showToast } from './store.ts';
  import { scopeLabel } from './consent-copy.ts';

  const { shell, onBack, onSignedOut, onNavigate }: { shell: Shell; onBack: () => void; onSignedOut: () => void; onNavigate: (v: 'sync' | 'diagnostics') => void } = $props();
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

  type Grant = { appId: string; appName: string; scope: string; decision: string };
  const grantRows = (): Grant[] =>
    shell.grants
      .entries()
      .map((g) => ({ ...g, appName: shell.bundles.get(g.appId)?.manifest.name ?? g.appId }))
      .sort((a, b) => a.appName.localeCompare(b.appName) || a.scope.localeCompare(b.scope));
  let grants = $state<Grant[]>(grantRows());
  $effect(() => shell.grants.onChange(() => (grants = grantRows())));
  const DECISION: Record<string, string> = { allow: 'Allowed', allow_once: 'Allowed this session', deny: 'Not allowed' };

  function reset(g: Grant) {
    shell.resetGrant(g.appId, g.scope);
    showToast(`${g.appName} will ask again next time it needs this.`);
  }

  async function openHealth() {
    try {
      await shell.broker.openHealthSettings();
    } catch (err) {
      showToast(`Couldn't open Health Connect: ${(err as Error).message}`, 'error');
    }
  }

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

<section class="section" aria-labelledby="perm-heading">
  <h2 id="perm-heading">Permissions</h2>
  {#if grants.length === 0}
    <p class="muted">No app has asked for a permission yet.</p>
  {:else}
    <ul class="apps" data-testid="settings-permissions">
      {#each grants as g (g.appId + g.scope)}
        <li class="grant">
          <span>{g.appName}: {scopeLabel(g.scope)} <span class="muted">· {DECISION[g.decision] ?? g.decision}</span></span>
          <button type="button" onclick={() => reset(g)} aria-label={`Reset ${g.appName} ${scopeLabel(g.scope)}`}>Reset</button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if shell.broker.isNative}
    <button type="button" onclick={openHealth}>Open Health Connect</button>
    <p class="muted">Choose exactly which health data Supra may read or write, or revoke it.</p>
  {/if}
</section>

<section class="section">
  <h2>About</h2>
  <p>~Supra~ shell {SHELL_VERSION}</p>
</section>

<style>
  .grant {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }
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
