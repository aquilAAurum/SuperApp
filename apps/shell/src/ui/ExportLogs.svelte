<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Shell } from '../shell.ts';
  import type { ExportBundle } from '../diagnostics/export.ts';
  import { showToast } from './store.ts';

  // SA-2026-005 M5-28, M5-30; D03 §C.1 (4), §C.3, §C.5. Diagnostics → Export logs.
  const { shell, onBack }: { shell: Shell; onBack: () => void } = $props();
  // svelte-ignore state_referenced_locally
  const shellState = shell.state;
  // svelte-ignore state_referenced_locally
  const logs = shell.logs;

  let heading = $state<HTMLElement | null>(null);
  let shareBtn = $state<HTMLElement | null>(null);
  let uploading = $state(false);
  let uploaded = $state<{ id: string; bundle: ExportBundle; at: string } | null>(null);
  let rejected = $state(0);
  let inspected = $state(0);
  let lines = $state(0);
  const offline = $derived($shellState.reachability.state !== 'online');

  onMount(() => {
    void tick().then(() => heading?.focus());
    const offs = [shell.router.rejections.subscribe((r) => (rejected = r.length)), shell.router.inspector.subscribe((r) => (inspected = r.length)), logs.subscribe((r) => (lines = r.length))];
    return () => offs.forEach((o) => o());
  });

  async function upload() {
    if (uploading) return;
    if (offline) return showToast('Needs your server.', 'error');
    uploading = true;
    try {
      const r = await shell.exportLogs();
      uploaded = { ...r, at: new Date().toTimeString().slice(0, 5) };
      showToast(`Logs uploaded to your server (record ${r.id}).`);
      await tick();
      shareBtn?.focus();
    } catch (err) {
      showToast(`Couldn't upload: ${(err as Error).message} Nothing was shared.`, 'error', 8000);
    } finally {
      uploading = false;
    }
  }

  async function share() {
    if (!uploaded) return;
    if (!(await shell.shareLogExport(uploaded.id, uploaded.bundle))) showToast('Nothing on this phone can share text.', 'error');
  }
</script>

<header class="bar">
  <button type="button" onclick={onBack} aria-label="Back to Diagnostics">←</button>
  <h1 tabindex="-1" bind:this={heading}>Export logs</h1>
</header>

<section class="section" aria-labelledby="included-h">
  <h2 id="included-h">Included</h2>
  <ul class="dots" data-testid="export-contents">
    <li>Shell log (last {lines} lines)</li>
    <li>Rejected calls ({rejected})</li>
    <li>Bridge inspector ({inspected})</li>
    <li>Versions and app states</li>
  </ul>
  <p class="muted">Never included: tokens, web and app links, email addresses, phone numbers, health values.</p>
  <div class="actions">
    <button type="button" data-testid="export-upload" aria-disabled={offline || uploading ? 'true' : undefined} aria-busy={uploading ? 'true' : undefined} aria-describedby="upload-note" onclick={upload}>{uploading ? 'Uploading…' : 'Upload to my server'}</button>
    <p class="note" id="upload-note">{offline ? 'Needs your server.' : 'Creates one diagnostics record on your server. The file stays there.'}</p>
    {#if uploaded}
      <p class="muted" data-testid="export-done">Uploaded {uploaded.at} · record {uploaded.id}</p>
      <button type="button" bind:this={shareBtn} data-testid="export-share" aria-describedby="share-note" onclick={share}>Share summary</button>
      <p class="note" id="share-note">Shares a short text summary, not the file.</p>
    {/if}
  </div>
</section>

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
    margin: 0 0 var(--space-2);
  }
  .section {
    padding: var(--space-4);
  }
  .dots {
    margin: 0 0 var(--space-3);
    padding-left: var(--space-4);
  }
  .actions {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
  }
  .note {
    margin: 0;
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
  .muted {
    color: var(--color-text-muted);
  }
  button[aria-disabled='true'] {
    opacity: 0.6;
  }
</style>
