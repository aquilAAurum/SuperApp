<script lang="ts">
  /**
   * Settings → Calendars (ADR-013 #2, Refresh R3 S1). Turn phone calendars on (Android asks for
   * calendar access here, never at start) and give each calendar a category, or hide it. Events
   * show on Today and Week, read-only; they stay on this phone.
   */
  import { onMount } from 'svelte';
  import type { Shell } from '../shell.ts';
  import { CATEGORIES } from '../today/agenda.ts';
  import { showToast } from './store.ts';

  const { shell }: { shell: Shell } = $props();
  // svelte-ignore state_referenced_locally
  const calState = shell.calendars.state;
  // svelte-ignore state_referenced_locally
  const settings = shell.calendars.settings;
  // svelte-ignore state_referenced_locally
  const calendars = shell.calendars.calendars;
  let busy = $state(false);

  onMount(() => void shell.calendars.init());

  async function toggle(on: boolean) {
    busy = true;
    try {
      if (!on) return await shell.calendars.disable();
      const r = await shell.calendars.enable();
      if (r === 'denied') showToast('Calendar access is off for Supra. Turn it on in Android Settings → Apps → Supra → Permissions.', 'error');
      if (r === 'on') showToast(`Showing ${shell.calendars.calendars.get().length} phone calendars on Today.`);
    } finally {
      busy = false;
    }
  }
</script>

<section class="section" aria-labelledby="cal-h" data-testid="settings-calendars">
  <h2 id="cal-h">Calendars</h2>
  {#if $calState === 'unavailable'}
    <p class="muted" data-testid="calendars-unavailable">Phone calendars (Google, and Outlook synced through it) show in the Android app.</p>
  {:else}
    <label class="row">
      <input type="checkbox" checked={$calState === 'on'} disabled={busy} onchange={(e) => toggle((e.currentTarget as HTMLInputElement).checked)} />
      Show phone calendars on Today and Week
    </label>
    <p class="muted">Read only, kept on this phone. Declined invitations are hidden; tentative ones show as FYI.</p>
    {#if $calState === 'denied'}
      <p class="warn" role="alert">Calendar access is off for Supra in Android. Turn it on in Android Settings → Apps → Supra → Permissions, then switch this on again.</p>
    {/if}
    {#if $calState === 'on' && $calendars.length}
      <ul class="cals" data-testid="calendar-list">
        {#each $calendars as c (c.id)}
          <li>
            <label for={`cal-${c.id}`} class="cname">{c.name}{c.account && c.account !== c.name ? ` · ${c.account}` : ''}</label>
            <select id={`cal-${c.id}`} value={$settings.map[c.id] ?? 'you'} onchange={(e) => shell.calendars.setChoice(c.id, (e.currentTarget as HTMLSelectElement).value as never)}>
              {#each CATEGORIES as cat (cat.value)}<option value={cat.value}>{cat.label}</option>{/each}
              <option value="hidden">Hidden</option>
            </select>
          </li>
        {/each}
      </ul>
    {/if}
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
  .muted {
    color: var(--color-text-muted);
  }
  .warn {
    color: var(--color-text);
    font-weight: var(--weight-semibold);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--tap-target);
    font-weight: 600;
  }
  .cals {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .cals li {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--tap-target);
    border-bottom: 1px solid var(--color-border);
  }
  .cname {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
</style>
