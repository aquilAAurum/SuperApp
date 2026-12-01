<script lang="ts">
  /**
   * Settings → Digest (ADR-014, Refresh R2 S3): the news sources the mini PC reads. A source is a
   * feed or homepage (the feed is found automatically) or a YouTube channel / @handle. Each shows
   * whether it is working, so a dead source is visible rather than silent.
   */
  import { onMount } from 'svelte';
  import type { Shell } from '../shell.ts';
  import type { DigestSource } from '../server/ServerClient.ts';
  import { showToast } from './store.ts';

  const { shell }: { shell: Shell } = $props();
  let sources = $state<DigestSource[]>([]);
  let loaded = $state(false);
  let offline = $state(false);
  let name = $state('');
  let input = $state('');
  let busy = $state(false);

  const STATUS: Record<string, string> = { working: 'Working', pending: 'Not checked yet', no_feed: 'No feed found', failing: 'Failing' };
  const kindOf = (s: string): 'feed' | 'youtube' => (/^@|youtube\.com\//i.test(s.trim()) ? 'youtube' : 'feed');

  async function load() {
    try {
      sources = await shell.server.digestSources();
      offline = false;
    } catch {
      offline = true;
    } finally {
      loaded = true;
    }
  }
  onMount(() => void load());

  async function run(fn: () => Promise<unknown>, ok?: string) {
    if (busy) return;
    busy = true;
    try {
      await fn();
      if (ok) showToast(ok);
      await load();
    } catch (err) {
      showToast((err as Error).message || 'That did not work.', 'error');
    } finally {
      busy = false;
    }
  }

  function add(e: SubmitEvent) {
    e.preventDefault();
    const v = input.trim();
    if (!name.trim() || !(/^https:\/\//i.test(v) || /^@[\w.-]{3,}$/.test(v))) {
      showToast('Enter a name and an https address or a YouTube @handle.', 'error');
      return;
    }
    void run(async () => {
      await shell.server.addDigestSource({ name: name.trim().slice(0, 100), kind: kindOf(v), input: v.slice(0, 500), sort: sources.length });
      name = '';
      input = '';
    }, 'Source added. It is checked on the next refresh.');
  }

  const refresh = () => run(async () => {
    const r = await shell.server.digestRefresh();
    showToast(`Checked ${r.sources} source${r.sources === 1 ? '' : 's'}: ${r.working} working.`);
    await shell.sync.refresh('core_glances').catch(() => []);
  });
</script>

<section class="section" aria-labelledby="digest-h" data-testid="settings-digest">
  <h2 id="digest-h">Digest</h2>
  <p class="muted">Local news on Today: the two newest headlines, one per source, from the last 48 hours. Your server fetches these every 30 minutes from 07:00 to 22:00.</p>
  {#if !loaded}
    <p class="muted">Loading…</p>
  {:else if offline}
    <p class="muted">Sources are kept on your server. Connect to it to change them.</p>
  {:else}
    {#if sources.length}
      <ul class="list" data-testid="digest-sources">
        {#each sources as s (s.id)}
          <li class="src">
            <div class="srcmain">
              <span class="name">{s.name}</span>
              <span class="detail">{s.kind === 'youtube' ? 'YouTube' : 'Feed'} · <span class="status st-{s.status || 'pending'}">{STATUS[s.status || 'pending']}</span>{s.status === 'working' ? ` · ${s.items ?? 0} items` : ''}</span>
              {#if s.last_error && s.status !== 'working'}<span class="detail err">{s.last_error}</span>{/if}
            </div>
            <button type="button" class="link" aria-label={`Remove ${s.name}`} onclick={() => run(() => shell.server.removeDigestSource(s.id), `Removed ${s.name}.`)}>Remove</button>
          </li>
        {/each}
      </ul>
      <button type="button" onclick={refresh} disabled={busy} data-testid="digest-refresh">Refresh now</button>
    {:else}
      <p class="muted">No sources yet.</p>
      <button type="button" class="primary" disabled={busy} onclick={() => run(() => shell.server.digestStarters(), 'Added the Milford starter list.')} data-testid="digest-starters">Add the Milford starter list</button>
    {/if}
    <form class="addsrc" onsubmit={add} aria-label="Add a news source">
      <label for="dg-name">Name</label>
      <input id="dg-name" bind:value={name} maxlength="100" autocomplete="off" placeholder="e.g. Milford Free Press" />
      <label for="dg-input">Feed, homepage or YouTube channel</label>
      <input id="dg-input" bind:value={input} maxlength="500" autocomplete="off" inputmode="url" placeholder="https://… or @handle" />
      <button type="submit" disabled={busy}>Add source</button>
    </form>
  {/if}
</section>

<style>
  .section {
    padding: var(--space-4);
    border-bottom: 1px solid var(--color-border);
  }
  h2 {
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
    margin: 0 0 var(--space-3);
  }
  label {
    font-weight: 600;
  }
  .muted {
    color: var(--color-text-muted);
  }
  .list {
    list-style: none;
    margin: 0 0 var(--space-3);
    padding: 0;
  }
  .src {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--tap-target);
    padding: var(--space-2) 0;
    border-bottom: 1px solid var(--color-border);
  }
  .srcmain {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .name {
    font-weight: var(--weight-medium);
  }
  .detail {
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
    overflow-wrap: anywhere;
  }
  .status.st-working {
    color: var(--color-success);
  }
  .status.st-failing,
  .status.st-no_feed {
    color: var(--color-text);
    font-weight: var(--weight-semibold);
  }
  .link {
    border: 0;
    background: none;
    color: var(--color-accent);
  }
  .addsrc {
    display: grid;
    gap: var(--space-1);
    margin-top: var(--space-3);
  }
  .addsrc button {
    justify-self: start;
    margin-top: var(--space-2);
  }
</style>
