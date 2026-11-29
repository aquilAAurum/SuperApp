<script lang="ts">
  /**
   * Permissions centre (SA-2026-004 §3, spec §Permissions). One card per app with every permission it
   * declares that needs the owner's consent, and what was decided. Revoking ends the app's session at
   * once, so the next use asks again (M4 acceptance: "revoking a scope ends the session").
   */
  import { CONSENT_SCOPES, declaredScopes } from '@superapp/contracts';
  import type { Shell } from '../shell.ts';
  import { isLauncherApp } from '../host/deprecated.ts';
  import { scopeLabel } from './consent-copy.ts';
  import { showToast } from './store.ts';

  const { shell, onBack }: { shell: Shell; onBack: () => void } = $props();

  type Row = { scope: string; decision: 'allow' | 'allow_once' | 'deny' | null };
  type Card = { appId: string; name: string; rows: Row[] };

  const build = (): Card[] =>
    [...shell.bundles.values()]
      .map((b) => {
        const scopes = [...declaredScopes(b.manifest)].filter((s) => CONSENT_SCOPES.has(s)).sort();
        return {
          appId: b.manifest.id,
          name: b.manifest.name + (isLauncherApp(b.manifest.id) ? '' : ' (test app)'),
          rows: scopes.map((scope) => ({ scope, decision: shell.grants.get(b.manifest.id, scope) ?? null })),
        };
      })
      .filter((c) => c.rows.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
  let cards = $state<Card[]>(build());
  $effect(() => shell.grants.onChange(() => (cards = build())));

  const STATE: Record<string, string> = { allow: 'Allowed', allow_once: 'This session only', deny: 'Denied' };

  function revoke(c: Card, r: Row) {
    shell.resetGrant(c.appId, r.scope);
    showToast(r.decision === 'deny' ? `${c.name} will ask again next time.` : `${scopeLabel(r.scope)} revoked for ${c.name}. It will ask again next time.`);
  }

  function resetAll(c: Card) {
    shell.resetAllGrants(c.appId);
    showToast(`All permissions reset for ${c.name}.`);
  }

  async function openHealth() {
    try {
      await shell.broker.openHealthSettings();
    } catch (err) {
      showToast(`Couldn't open Health Connect: ${(err as Error).message}`, 'error');
    }
  }
</script>

<header class="bar">
  <button type="button" onclick={onBack} aria-label="Back to Settings">←</button>
  <h1>Permissions</h1>
</header>

<p class="intro">What each app may use on this phone. Revoking takes effect at once: the app closes and asks again next time.</p>

{#if cards.length === 0}
  <p class="muted section">No app uses a permission that needs your consent.</p>
{:else}
  <ul class="cards" data-testid="permissions-centre">
    {#each cards as c (c.appId)}
      <li class="card" data-testid={`perm-${c.appId}`}>
        <div class="head">
          <h2>{c.name}</h2>
          {#if c.rows.some((r) => r.decision)}
            <button type="button" class="link" onclick={() => resetAll(c)} aria-label={`Reset all permissions for ${c.name}`}>Reset all</button>
          {/if}
        </div>
        <ul class="rows">
          {#each c.rows as r (r.scope)}
            <li class="row">
              <span class="what">{scopeLabel(r.scope)}</span>
              <span class="state" data-decision={r.decision ?? 'none'}>{r.decision ? STATE[r.decision] : 'Not asked yet'}</span>
              {#if r.decision}
                <button type="button" class="act" onclick={() => revoke(c, r)} aria-label={`${r.decision === 'deny' ? 'Ask again' : 'Revoke'}: ${c.name}, ${scopeLabel(r.scope)}`}>{r.decision === 'deny' ? 'Ask again' : 'Revoke'}</button>
              {/if}
            </li>
          {/each}
        </ul>
      </li>
    {/each}
  </ul>
{/if}

{#if shell.broker.isNative}
  <section class="section">
    <button type="button" onclick={openHealth}>Open Health Connect</button>
    <p class="muted">Choose exactly which health data Supra may read or write, or revoke it.</p>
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
    margin: 0;
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
  }
  .intro {
    margin: var(--space-3) var(--space-4);
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }
  .cards {
    list-style: none;
    margin: 0;
    padding: 0 var(--space-4) var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .card {
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    padding: var(--space-3) var(--space-3) var(--space-1);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font-size: var(--font-size-md);
    font-weight: var(--weight-semibold);
  }
  .link {
    min-height: 36px;
    padding: 0 var(--space-2);
    border: 0;
    background: none;
    color: var(--color-accent);
    font-weight: var(--weight-semibold);
  }
  .rows {
    list-style: none;
    margin: var(--space-2) 0 0;
    padding: 0;
  }
  .row {
    display: grid;
    grid-template-columns: 1fr auto auto;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--tap-target);
    border-top: 1px solid var(--color-border);
  }
  .what {
    font-weight: var(--weight-medium);
  }
  .state {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
  .state[data-decision='allow'] {
    color: var(--color-success);
  }
  .state[data-decision='deny'] {
    color: var(--color-danger);
  }
  .state[data-decision='allow_once'] {
    color: var(--color-warning);
  }
  .act {
    min-height: 36px;
    padding: 0 var(--space-3);
    font-size: var(--font-size-sm);
  }
  .section {
    padding: 0 var(--space-4) var(--space-4);
  }
  .muted {
    color: var(--color-text-muted);
  }
</style>
