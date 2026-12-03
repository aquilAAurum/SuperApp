<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Shell } from '../shell.ts';
  import type { AppManagerRow } from '../host/app-manager.ts';
  import { formatBytes } from '../host/app-manager.ts';
  import { showToast } from './store.ts';

  // SA-2026-005 S2: Settings → App manager (M5-20..M5-23).
  const { shell, onBack }: { shell: Shell; onBack: () => void } = $props();
  // svelte-ignore state_referenced_locally
  const shellState = shell.state;

  let rows = $state<AppManagerRow[]>([]);
  let selected = $state<string | null>(null);
  let busy = $state(false);
  let checking = $state(false);
  let heading = $state<HTMLElement | null>(null);
  let opener: HTMLElement | null = null;
  const current = $derived(rows.find((r) => r.appId === selected) ?? null);
  const offline = $derived($shellState.reachability.state !== 'online');

  async function load() {
    rows = await shell.appManager();
  }

  onMount(() => {
    void load();
    // States change while the page is open (an app crashes, an update lands).
    return shell.statuses(() => void load());
  });

  async function focusHeading() {
    await tick();
    heading?.focus();
  }

  function openApp(id: string, e: Event) {
    opener = e.currentTarget as HTMLElement;
    selected = id;
    void focusHeading();
  }

  async function back() {
    if (selected === null) return onBack();
    const id = selected;
    selected = null;
    await tick();
    (opener?.isConnected ? opener : document.querySelector<HTMLElement>(`[data-manager-app="${id}"]`))?.focus();
  }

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
      await load();
    }
  }

  async function rollBack(r: AppManagerRow) {
    busy = true;
    try {
      const res = await shell.rollbackApp(r.appId);
      showToast(res.message, res.ok ? 'info' : 'error', res.ok ? 5000 : 8000);
    } catch (err) {
      showToast(`Couldn't roll back: ${(err as Error).message}`, 'error');
    } finally {
      busy = false;
      await load();
    }
  }

  async function toggle(r: AppManagerRow) {
    busy = true;
    try {
      await shell.setAppDisabled(r.appId, !r.disabled);
      showToast(r.disabled ? `${r.name} enabled.` : `${r.name} disabled. It is hidden from Today and Apps until you enable it.`);
    } finally {
      busy = false;
      await load();
    }
  }

  const sourceLabel = (r: AppManagerRow) => (r.source === 'published' ? 'published' : r.source === 'dev' ? 'dev' : 'built-in');
  const stateLabel = (r: AppManagerRow) => (r.disabled ? 'disabled' : r.state === 'disabled' ? 'off (safe mode)' : r.state);
</script>

<header class="bar">
  <button type="button" onclick={back} aria-label={current ? 'Back to App manager' : 'Back to Settings'}>←</button>
  <h1 tabindex="-1" bind:this={heading}>{current ? current.name : 'App manager'}</h1>
</header>

{#if current}
  <section class="section" data-testid="app-detail" data-app-id={current.appId}>
    <dl class="kv">
      <dt>App id</dt><dd>{current.appId}</dd>
      <dt>State</dt><dd data-testid="detail-state">{stateLabel(current)}</dd>
      <dt>Running</dt><dd data-testid="detail-running">{current.version} · {sourceLabel(current)}</dd>
      <dt>Built-in</dt><dd>{current.builtinVersion ?? '–'}</dd>
      <dt>Previous</dt><dd data-testid="detail-previous">{current.rollbackTo ? `${current.rollbackTo} (roll back to)` : '–'}</dd>
      <dt>Size</dt><dd>{formatBytes(current.bytes)}</dd>
      <dt>Needs SDK</dt><dd data-testid="detail-sdk">{current.sdk} {current.sdkOk ? '· this Supra meets it' : '· needs a newer Supra'}</dd>
      <dt>Last error</dt><dd class="wrap">{current.lastError ?? '–'}</dd>
      <dt>Never offered again</dt><dd data-testid="detail-never">{current.neverAgain.length ? current.neverAgain.join(', ') : '–'}</dd>
    </dl>
    <div class="buttons">
      {#if current.rollbackTo}
        <button type="button" onclick={() => rollBack(current!)} disabled={busy || offline} aria-describedby={offline ? 'rollback-offline' : undefined}>Roll back to {current.rollbackTo}</button>
      {/if}
      <button type="button" onclick={() => toggle(current!)} disabled={busy}>{current.disabled ? 'Enable' : 'Disable'}</button>
    </div>
    {#if current.rollbackTo && offline}
      <p class="muted" id="rollback-offline">Needs your server: rolling back checks that your server still lists {current.rollbackTo}.</p>
    {/if}
    {#if $shellState.safeMode}
      <p class="muted">Safe mode is on, so every app is disabled until you turn it off in Settings.</p>
    {/if}
  </section>
{:else}
  <section class="section">
    <button type="button" onclick={checkUpdates} disabled={checking}>{checking ? 'Checking…' : 'Check for updates'}</button>
    <p class="muted">Updates are pulled from your server when Supra opens and every 6 hours. An update applies the next time that app starts.</p>
  </section>
  <section class="section" aria-label="Installed apps">
    <ul class="list" data-testid="app-manager">
      {#each rows as r (r.appId)}
        <li>
          <button type="button" class="navrow" data-manager-app={r.appId} onclick={(e) => openApp(r.appId, e)}>
            <span class="nl">{r.name}</span>
            <span class="nv">{r.version} · {sourceLabel(r)}{r.disabled ? ' · disabled' : ''}{r.lastError ? ' · last error' : ''}</span>
          </button>
        </li>
      {/each}
    </ul>
    <p class="muted" data-testid="disabled-summary">Disabled: {rows.filter((r) => r.disabled).map((r) => r.name).join(', ') || '–'}</p>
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
  .section {
    padding: var(--space-4);
    border-bottom: 1px solid var(--color-border);
  }
  .list {
    list-style: none;
    margin: 0 0 var(--space-3);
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
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    border: 0;
    border-radius: 0;
    background: var(--color-surface);
    text-align: left;
  }
  .nv {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
    text-align: right;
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
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .muted {
    color: var(--color-text-muted);
  }
</style>
