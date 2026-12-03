<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Shell } from '../shell.ts';
  import type { AppManagerRow } from '../host/app-manager.ts';
  import { formatBytes } from '../host/app-manager.ts';
  import { DEPRECATED_APPS } from '../host/deprecated.ts';
  import { API_VERSION } from '@superapp/contracts';
  import { showToast } from './store.ts';

  // SA-2026-005 S2, D03 §C.1–C.3: Settings → System → App manager and App detail (M5-20..M5-23).
  // Rollback is reachable only from here: no bridge method or link calls it (T-71, T-74).
  const { shell, onBack }: { shell: Shell; onBack: () => void } = $props();
  // svelte-ignore state_referenced_locally
  const shellState = shell.state;

  let rows = $state<AppManagerRow[]>([]);
  let loaded = $state(false);
  let selected = $state<string | null>(null);
  let rollingBack = $state(false);
  let toggling = $state(false);
  let checking = $state(false);
  let heading = $state<HTMLElement | null>(null);
  let toggleBtn = $state<HTMLElement | null>(null);
  const current = $derived(rows.find((r) => r.appId === selected) ?? null);
  const offline = $derived($shellState.reachability.state !== 'online');
  const mainRows = $derived(rows.filter((r) => !DEPRECATED_APPS.has(r.appId)));
  const testRows = $derived(rows.filter((r) => DEPRECATED_APPS.has(r.appId)));

  async function load() {
    rows = await shell.appManager();
    loaded = true;
  }

  onMount(() => {
    void tick().then(() => heading?.focus());
    // States change while the page is open (an app crashes, an update lands).
    return shell.statuses(() => void load());
  });

  async function openApp(id: string) {
    selected = id;
    await tick();
    heading?.focus();
  }

  async function back() {
    if (selected === null) return onBack();
    const id = selected;
    selected = null;
    await tick();
    document.querySelector<HTMLElement>(`[data-manager-app="${id}"]`)?.focus();
  }

  async function checkUpdates() {
    if (checking) return;
    if (offline) return showToast('Needs your server.', 'error');
    checking = true;
    try {
      const res = await shell.checkForUpdatesNow();
      const rejected = res.filter((r) => r.outcome === 'rejected');
      if (rejected.length) showToast(`Update rejected: ${rejected.map((r) => `${r.appId} ${r.version} (${r.reason})`).join('; ')}`, 'error', 8000);
      else if (!res.length) showToast('All subapps are up to date.');
    } catch (err) {
      showToast(`Couldn't check for updates: ${(err as Error).message}`, 'error');
    } finally {
      checking = false;
      await load();
    }
  }

  async function rollBack(r: AppManagerRow) {
    if (rollingBack || toggling) return;
    // A published target needs the server (Q-3 (a)); the built-in copy does not (D03 A-1).
    if (offline && !r.builtinRollbackTo) return showToast('Needs your server. Roll back when you are connected.', 'error');
    rollingBack = true;
    try {
      const res = await shell.rollbackApp(r.appId);
      showToast(res.message, res.ok ? 'info' : 'error', res.ok ? 5000 : 8000);
    } catch (err) {
      showToast(`Couldn't roll back: ${(err as Error).message}`, 'error');
    } finally {
      rollingBack = false;
      await load();
      // The rollback button may be gone: keep focus on the next control, never on body.
      await tick();
      toggleBtn?.focus();
    }
  }

  async function toggle(r: AppManagerRow) {
    if (rollingBack || toggling) return;
    toggling = true;
    try {
      await shell.setAppDisabled(r.appId, !r.disabled);
      showToast(r.disabled ? `${r.name} is on.` : `${r.name} is off. It's hidden from Apps and links to it won't open.`);
    } finally {
      toggling = false;
      await load();
    }
  }

  const sourceLabel = (r: AppManagerRow) => (r.source === 'published' ? 'published' : r.source === 'dev' ? 'dev' : 'built-in');
  const stateLabel = (r: AppManagerRow) => (r.disabled ? 'Off' : r.state === 'disabled' ? 'Off (safe mode)' : r.state === 'active' ? 'Running' : r.state === 'installed' ? 'Ready' : r.state[0]!.toUpperCase() + r.state.slice(1));
  const notes = (r: AppManagerRow) => [r.lastError ? 'Last error' : '', r.disabled ? 'Off' : '', r.sdkOk ? '' : 'Needs a newer Supra'].filter(Boolean).join(' · ');
</script>

<header class="bar">
  <button type="button" onclick={back} aria-label={current ? 'Back to App manager' : 'Back to Settings'}>←</button>
  <h1 tabindex="-1" bind:this={heading}>{current ? current.name : 'App manager'}</h1>
</header>

{#if $shellState.safeMode}
  <p class="banner" role="status">Safe mode is on, so every app is off. Turn it off in Settings.</p>
{/if}

{#if current}
  <section class="section" data-testid="app-detail" data-app-id={current.appId}>
    <dl class="kv">
      <dt>State</dt><dd data-testid="detail-state">{stateLabel(current)}</dd>
      <dt>Running</dt><dd data-testid="detail-running">{current.version} · {sourceLabel(current)}</dd>
      <dt>Built-in</dt><dd>{current.builtinVersion ?? '–'}</dd>
      <dt>Previous</dt><dd data-testid="detail-previous">{current.rollbackTo ?? 'None kept'}</dd>
      <dt>Size</dt><dd>{formatBytes(current.bytes)}</dd>
      <dt>Needs SDK</dt>
      <dd data-testid="detail-sdk">
        {current.sdk}
        {#if current.sdkOk}· OK{:else}<span class="warn"><span aria-hidden="true">⚠</span> Needs a newer Supra (this Supra has {API_VERSION})</span>{/if}
      </dd>
      <dt>Last error</dt><dd class="wrap" class:warn={!!current.lastError}>{current.lastError ?? '—'}</dd>
      <dt>Never offered again</dt><dd data-testid="detail-never">{current.neverAgain.length ? current.neverAgain.join(', ') : '—'}</dd>
      <dt>App id</dt><dd>{current.appId}</dd>
    </dl>
    <div class="actions">
      {#if current.rollbackTo}
        <div>
          <button
            type="button"
            data-testid="rollback"
            aria-disabled={offline || toggling || rollingBack ? 'true' : undefined}
            aria-busy={rollingBack ? 'true' : undefined}
            aria-describedby="rollback-note"
            onclick={() => rollBack(current!)}>{rollingBack ? 'Checking with your server…' : `Roll back to ${current.rollbackTo}`}</button
          >
          <p class="note" id="rollback-note">{offline ? 'Needs your server.' : 'Checks your server first.'}</p>
        </div>
      {:else if current.builtinRollbackTo}
        <div>
          <button
            type="button"
            data-testid="rollback"
            aria-disabled={toggling || rollingBack ? 'true' : undefined}
            aria-busy={rollingBack ? 'true' : undefined}
            aria-describedby="rollback-note"
            onclick={() => rollBack(current!)}>{rollingBack ? 'Rolling back…' : `Roll back to built-in ${current.builtinRollbackTo}`}</button
          >
          <p class="note" id="rollback-note">Uses the copy built into Supra. Works offline.</p>
        </div>
      {/if}
      <div>
        <button type="button" bind:this={toggleBtn} data-testid="toggle-app" aria-disabled={toggling || rollingBack ? 'true' : undefined} aria-describedby="toggle-note" onclick={() => toggle(current!)}>{current.disabled ? 'Turn on' : 'Turn off'}</button>
        <p class="note" id="toggle-note">{current.disabled ? 'Shows it in Apps again and lets links open it.' : 'Hidden from Apps; links refused.'}</p>
      </div>
    </div>
  </section>
{:else}
  <section class="section">
    <button type="button" onclick={checkUpdates} aria-disabled={offline || checking ? 'true' : undefined} aria-describedby="check-note">{checking ? 'Checking…' : 'Check for updates'}</button>
    <p class="note" id="check-note">{offline ? 'Needs your server.' : 'Updates pull on open and every 6 hours, and apply the next time the app starts.'}</p>
  </section>
  <section class="section" aria-label="Installed apps" data-testid="settings-subapps">
    {#if loaded && rows.length === 0}
      <p class="muted">No apps installed yet.</p>
    {:else}
      <ul class="list">
        {#each mainRows as r (r.appId)}
          <li data-app-id={r.appId}>
            <button type="button" class="navrow" data-manager-app={r.appId} onclick={() => openApp(r.appId)}>
              <span class="nl">{r.name}<span class="nv">{r.version} · {sourceLabel(r)}</span></span>
              {#if notes(r)}<span class="flag"><span aria-hidden="true">⚠ </span>{notes(r)}</span>{/if}
            </button>
          </li>
        {/each}
      </ul>
      {#if testRows.length}
        <h2>Bridge test apps</h2>
        <ul class="list">
          {#each testRows as r (r.appId)}
            <li data-app-id={r.appId}>
              <button type="button" class="navrow" data-manager-app={r.appId} onclick={() => openApp(r.appId)}>
                <span class="nl">{r.name}<span class="nv">{r.version} · {sourceLabel(r)}</span></span>
                {#if notes(r)}<span class="flag"><span aria-hidden="true">⚠ </span>{notes(r)}</span>{/if}
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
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
  h1 {
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
    margin: 0;
  }
  h2 {
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
    margin: var(--space-4) 0 var(--space-2);
  }
  .banner {
    margin: 0;
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }
  .section {
    padding: var(--space-4);
    border-bottom: 1px solid var(--color-border);
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  .list li + li {
    border-top: 1px solid var(--color-border);
  }
  .navrow {
    width: 100%;
    display: grid;
    gap: var(--space-1);
    border: 0;
    border-radius: 0;
    background: var(--color-surface);
    text-align: left;
  }
  .nl {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .nv {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
  .flag {
    font-size: var(--font-size-xs);
    color: var(--color-warning);
  }
  .kv {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-2) var(--space-4);
    margin: 0 0 var(--space-4);
  }
  dt {
    color: var(--color-text-muted);
  }
  dd {
    margin: 0;
  }
  .wrap {
    overflow-wrap: anywhere;
  }
  .warn {
    color: var(--color-warning);
  }
  .actions {
    display: grid;
    gap: var(--space-3);
  }
  .note {
    margin: var(--space-1) 0 0;
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
  button[aria-disabled='true'] {
    opacity: 0.6;
  }
  .muted {
    color: var(--color-text-muted);
  }
</style>
