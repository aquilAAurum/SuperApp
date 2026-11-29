<script lang="ts">
  /** "Share to Supra" from Android: pick which app gets it (SA-2026-004 S4). */
  import type { Shell } from '../shell.ts';
  import type { SharedItem } from '../files/rules.ts';
  import Glyph from './Glyph.svelte';

  const { shell, item, onOpen }: { shell: Shell; item: SharedItem; onOpen: (appId: string) => void } = $props();
  const targets = $derived(shell.shareTargetsFor(item));
  const what = $derived(item.files.length ? `${item.files.length} file${item.files.length === 1 ? '' : 's'}` : 'Text');

  function choose(appId: string) {
    shell.sendShareTo(appId);
    onOpen(appId);
  }
</script>

<div class="scrim" role="presentation" onclick={() => shell.dismissShare()}></div>
<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="share-h" data-testid="share-target">
  <span class="grab" aria-hidden="true"></span>
  <h2 id="share-h">Share to…</h2>
  <p class="muted">{what}{item.subject ? `: ${item.subject}` : item.text ? `: ${item.text.slice(0, 80)}` : ''}</p>
  {#if targets.length}
    <ul>
      {#each targets as m (m.id)}
        <li>
          <button type="button" class="row" onclick={() => choose(m.id)}>
            <span class="well" aria-hidden="true"><Glyph name={m.id} /></span>
            <span>{m.name}</span>
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">None of your apps accepts this yet.</p>
  {/if}
  <div class="actions"><button type="button" onclick={() => shell.dismissShare()}>Cancel</button></div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: rgb(0 0 0 / 0.55);
  }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    max-height: 80%;
    overflow-y: auto;
    padding: var(--space-2) var(--space-4) calc(var(--space-4) + var(--inset-bottom));
    background: var(--color-surface);
    border-top: 1px solid var(--color-border);
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  }
  .grab {
    display: block;
    width: 36px;
    height: 4px;
    margin: 0 auto var(--space-3);
    border-radius: 2px;
    background: var(--color-border);
  }
  h2 {
    margin: 0 0 var(--space-1);
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
  }
  .muted {
    color: var(--color-text-muted);
    margin: 0 0 var(--space-3);
    overflow-wrap: anywhere;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    text-align: left;
  }
  .well {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius-sm);
    color: var(--color-accent);
    background: var(--color-accent-soft);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: var(--space-2);
  }
</style>
