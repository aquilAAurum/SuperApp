<script lang="ts">
  import { onMount } from 'svelte';
  import type { Shell } from '../shell.ts';
  import type { AppStatus } from '../host/lifecycle.ts';
  import { isLauncherApp } from '../host/deprecated.ts';
  import Glyph from './Glyph.svelte';
  import type { ExternalApp } from '../launcher/external.ts';
  import { showToast } from './store.ts';

  const { shell, onOpen }: { shell: Shell; onOpen: (id: string) => void } = $props();
  // `shell` is a constant composition root and is never reassigned.
  // svelte-ignore state_referenced_locally
  const shellState = shell.state;
  // svelte-ignore state_referenced_locally
  const disabledApps = shell.disabledApps;
  let statuses = $state<readonly AppStatus[]>([]);

  // Phone apps from the allowlist that are installed (SA-2026-004 §4.3). None in the browser build.
  let phoneApps = $state<ExternalApp[]>([]);

  onMount(() => {
    void shell.refreshReachability();
    void shell.phoneApps().then((a) => (phoneApps = a));
    return shell.statuses((s) => (statuses = s));
  });

  async function openPhoneApp(a: ExternalApp) {
    try {
      if (!(await shell.openPhoneApp(a.id))) showToast(`Couldn't open ${a.name}.`, 'error');
    } catch (err) {
      showToast(`Couldn't open ${a.name}: ${(err as Error).message}`, 'error');
    }
  }

  // Deprecated subapps (ADR-012 #6) are reachable only from Settings → Diagnostics.
  const apps = $derived(
    statuses
      .filter((s) => isLauncherApp(s.appId) && !$disabledApps.includes(s.appId)) // turned off in App manager: hidden (M5-23)
      .map((s) => ({ status: s, bundle: shell.bundles.get(s.appId) }))
      .filter((x) => x.bundle)
      .sort((a, b) => a.bundle!.manifest.name.localeCompare(b.bundle!.manifest.name)),
  );
  const domainOf = (app: string) => (app === 'contacts' ? 'contacts' : app === 'eatwell' ? 'health' : app === 'weather' || app === 'news' || app === 'aerie' ? 'news' : 'accent');
</script>

<header class="bar">
  <h1>Apps</h1>
</header>

{#if $shellState.safeMode}
  <p class="banner" role="status">Safe mode is on. All subapps are disabled. Turn it off in Settings.</p>
{/if}

<section aria-label="Installed apps" class="section">
  {#if apps.length === 0}
    <p class="muted">No apps installed yet.</p>
  {:else}
    <ul class="grid">
      {#each apps as { status, bundle } (status.appId)}
        <li>
          <button
            type="button"
            class="tile dom-{domainOf(status.appId)}"
            data-testid={`tile-${status.appId}`}
            data-state={status.state}
            disabled={status.state === 'disabled'}
            onclick={() => onOpen(status.appId)}
          >
            <span class="well" aria-hidden="true"><Glyph name={status.appId} size={24} /></span>
            <span class="name">{bundle!.manifest.name}</span>
            <span class="state">{status.state === 'installed' ? `v${bundle!.manifest.version}` : status.state}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

{#if phoneApps.length}
  <section aria-labelledby="phone-h" class="section">
    <h2 id="phone-h">On this phone</h2>
    <ul class="grid" data-testid="phone-apps">
      {#each phoneApps as a (a.id)}
        <li>
          <button type="button" class="tile phone" data-testid={`phone-${a.id}`} onclick={() => openPhoneApp(a)}>
            <span class="well letter" aria-hidden="true">{a.name.slice(0, 1)}</span>
            <span class="name">{a.name}</span>
            <span class="state">Opens app</span>
          </button>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  h2 {
    margin: 0 0 var(--space-3);
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
  }
  .letter {
    font-size: var(--font-size-lg);
    font-weight: var(--weight-bold);
  }
  .tile.phone {
    --hue: var(--color-text-muted);
  }
  .bar {
    display: flex;
    align-items: center;
    height: var(--header-height);
    padding: 0 var(--space-4);
    background: var(--color-bg);
  }
  h1 {
    font-size: var(--font-size-lg);
    font-weight: var(--weight-bold);
    margin: 0;
  }
  .banner {
    margin: 0 var(--space-4) var(--space-3);
    padding: var(--space-3);
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--color-warning) var(--badge-fill), transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) var(--badge-border), transparent);
    /* --color-warning text on its own 12% tint is 3.97:1 in the light theme (WCAG 1.4.3 needs 4.5:1). */
    color: var(--color-text);
  }
  .section {
    padding: var(--space-2) var(--space-4) var(--space-6);
  }
  .grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: var(--space-2);
  }
  .tile {
    --hue: var(--color-accent);
    width: 100%;
    height: auto;
    padding: var(--space-3) var(--space-2);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
  }
  .tile.dom-contacts {
    --hue: var(--color-domain-contacts);
  }
  .tile.dom-health {
    --hue: var(--color-domain-health);
  }
  .tile.dom-news {
    --hue: var(--color-domain-news);
  }
  .well {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: var(--radius-md);
    color: var(--hue);
    background: color-mix(in srgb, var(--hue) var(--badge-fill), transparent);
  }
  .name {
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
  }
  .state {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
    font-weight: 400;
  }
  .muted {
    color: var(--color-text-muted);
  }
</style>
