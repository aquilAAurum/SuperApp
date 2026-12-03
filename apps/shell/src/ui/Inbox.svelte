<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Shell } from '../shell.ts';
  import type { InboxItem } from '../notify/inbox.ts';
  import { showToast } from './store.ts';

  // SA-2026-005 M5-25, D03 §C.1–C.3: notifications apps posted, newest first, from the local mirror
  // (works offline; read marks sync later).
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
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  // D03 §C.3: "Unread. EatWell, 12:31. Lunch not logged yet." (state, app, time, title, then body).
  const label = (i: InboxItem) => `${i.read ? '' : 'Unread. '}${appName(i.appId)}, ${time(i.at)}. ${i.title}${/[.!?]$/.test(i.title) ? '' : '.'}${i.body ? ` ${i.body}` : ''}`;
  function dayLabel(d: Date): string {
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return 'Today';
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  }
  const groups = $derived.by(() => {
    const out: { label: string; items: InboxItem[] }[] = [];
    for (const i of items) {
      const label = dayLabel(i.at);
      if (out.at(-1)?.label === label) out.at(-1)!.items.push(i);
      else out.push({ label, items: [i] });
    }
    return out;
  });

  async function open(i: InboxItem) {
    // Refused links already show the D03 toast (shell.openLink).
    if (!(await shell.openInboxItem(i))) await shell.refreshInbox();
  }

  async function markAll() {
    // A keyboard or D-pad press can land before the mirror read finishes (K-1 Tab-order test).
    if (!loaded) await load();
    if (unread === 0) return showToast('Nothing unread.');
    const n = await shell.inbox.markAllRead();
    await shell.refreshInbox();
    showToast(`Marked ${n} as read.`);
  }
</script>

<header class="bar">
  <button type="button" onclick={onBack} aria-label="Back">←</button>
  <h1 tabindex="-1" bind:this={heading}>Inbox</h1>
  <button type="button" class="mark" onclick={markAll} aria-disabled={loaded && unread === 0 ? 'true' : undefined}>Mark all read</button>
</header>

<section class="section" aria-label="Notifications">
  {#if !loaded}
    <p class="muted" role="status">Loading…</p>
  {:else if items.length === 0}
    <p class="muted" data-testid="inbox-empty">Nothing yet. Apps' notifications appear here.</p>
  {:else}
    {#each groups as g (g.label)}
      <h2>{g.label}</h2>
      <ul class="list" data-testid="inbox">
        {#each g.items as i (i.id)}
          <li>
            <button type="button" class="row" data-testid="inbox-item" data-read={i.read} aria-label={label(i)} onclick={() => open(i)}>
              <span class="head">
                {#if !i.read}<span class="dot" aria-hidden="true">●</span>{/if}
                <span class="app">{appName(i.appId)}</span> · <time datetime={i.at.toISOString()}>{time(i.at)}</time>
              </span>
              <span class="title">{i.title}</span>
              {#if i.body}<span class="body">{i.body}</span>{/if}
            </button>
          </li>
        {/each}
      </ul>
    {/each}
    <p class="muted small">Items are removed after 30 days.</p>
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
  .mark[aria-disabled='true'] {
    opacity: 0.6;
  }
  h1 {
    flex: 1;
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
    margin: 0;
  }
  h2 {
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
    margin: var(--space-3) 0 var(--space-2);
  }
  .section {
    padding: 0 var(--space-4) var(--space-4);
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
  .muted {
    color: var(--color-text-muted);
  }
  .small {
    font-size: var(--font-size-xs);
  }
</style>
