<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Shell } from '../shell.ts';
  import type { InboxItem } from '../notify/inbox.ts';
  import { showToast } from './store.ts';

  // SA-2026-005 M5-25: notifications apps posted, newest first, from the local mirror (works offline).
  const { shell, onBack }: { shell: Shell; onBack: () => void } = $props();
  // svelte-ignore state_referenced_locally
  const changed = shell.inboxChanged;

  let items = $state<InboxItem[]>([]);
  let loaded = $state(false);
  let heading = $state<HTMLElement | null>(null);
  const unread = $derived(items.filter((i) => !i.read).length);

  async function load() {
    items = await shell.inbox.items();
    loaded = true;
  }

  onMount(() => {
    void tick().then(() => heading?.focus());
  });
  $effect(() => {
    void $changed;
    void load();
  });

  const appName = (id: string) => shell.bundles.get(id)?.manifest.name ?? id;
  function when(d: Date): string {
    const now = new Date();
    const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return time;
    const y = new Date(now);
    y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `yesterday ${time}`;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  async function open(i: InboxItem) {
    if (!(await shell.openInboxItem(i))) {
      showToast(`${appName(i.appId)} is not available. Enable it in Settings → App manager.`, 'error');
      await load();
    }
  }

  async function markAll() {
    const n = await shell.inbox.markAllRead();
    await load();
    showToast(n ? `Marked ${n} as read.` : 'Nothing unread.');
  }
</script>

<header class="bar">
  <button type="button" onclick={onBack} aria-label="Back to Settings">←</button>
  <h1 tabindex="-1" bind:this={heading}>Inbox</h1>
  <button type="button" class="mark" onclick={markAll} disabled={unread === 0}>Mark all read</button>
</header>

<section class="section" aria-label="Notifications">
  {#if loaded && items.length === 0}
    <p class="muted" data-testid="inbox-empty">Nothing yet. Apps' notifications appear here.</p>
  {:else}
    <ul class="list" data-testid="inbox">
      {#each items as i (i.id)}
        <li>
          <button type="button" class="row" data-testid="inbox-item" data-read={i.read} onclick={() => open(i)}>
            <span class="head">
              {#if !i.read}<span class="dot" aria-hidden="true">●</span><span class="sr">Unread:</span>{/if}
              <span class="app">{appName(i.appId)}</span> · <time datetime={i.at.toISOString()}>{when(i.at)}</time>
            </span>
            <span class="title">{i.title}</span>
            {#if i.body}<span class="body">{i.body}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
    <p class="muted small">Kept for 30 days.</p>
  {/if}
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
  .bar > button:first-child {
    border: 0;
    background: none;
    min-width: var(--tap-target);
    padding: 0;
  }
  h1 {
    flex: 1;
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
    margin: 0;
  }
  .section {
    padding: var(--space-4);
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
  .row {
    width: 100%;
    display: grid;
    gap: var(--space-1);
    border: 0;
    border-radius: 0;
    background: var(--color-surface);
    text-align: left;
    padding: var(--space-3);
  }
  .head {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
  .dot {
    color: var(--color-accent);
    margin-right: var(--space-1);
  }
  .row[data-read='false'] .title {
    font-weight: var(--weight-semibold);
  }
  .body {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }
  .title {
    overflow-wrap: anywhere;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .muted {
    color: var(--color-text-muted);
  }
  .small {
    font-size: var(--font-size-xs);
  }
</style>
