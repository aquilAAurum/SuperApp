<script lang="ts">
  /**
   * Settings → Calendars & Labels (ADR-013 #2, Refresh R3 S1; P2-3 S2b, D03 §C.5/§C.6). Turn phone
   * calendars on (Android asks for calendar access here, never at start), show or hide each calendar
   * with one switch, give each shown calendar a category, and rename the family categories. Events
   * show on Today and Week, read-only; they stay on this phone, and so do the names.
   */
  import { onMount, tick } from 'svelte';
  import type { Shell } from '../shell.ts';
  import { CATEGORIES } from '../today/agenda.ts';
  import { hexColor, type DeviceCalendar } from '../calendar/device.ts';
  import { DEFAULT_LABELS, EDITABLE, MAX_LABEL, catLabel, duplicateMessage, labelNames, type EditableCategory } from '../today/labels.ts';
  import { showToast } from './store.ts';

  const { shell }: { shell: Shell } = $props();
  // svelte-ignore state_referenced_locally
  const calState = shell.calendars.state;
  // svelte-ignore state_referenced_locally
  const settings = shell.calendars.settings;
  // svelte-ignore state_referenced_locally
  const calendars = shell.calendars.calendars;
  // svelte-ignore state_referenced_locally
  const colorsSeen = shell.calendars.colorsSeen;
  let busy = $state(false);
  let announce = $state('');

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

  // --- Show / Hide (D03 §C.6): shown calendars first, then a "Hidden (N)" group; DOM order matches. ---
  const isHidden = (id: string) => ($settings.map[id] ?? 'you') === 'hidden';
  const shown = $derived($calendars.filter((c) => !isHidden(c.id)));
  const hidden = $derived($calendars.filter((c) => isHidden(c.id)));

  async function setShown(c: DeviceCalendar, on: boolean) {
    const now = await shell.calendars.setCalendarShown(c.id, on);
    const text = now === 'hidden' ? `${c.name} hidden.` : `${c.name} shown as ${catLabel(now, $labelNames)}.`;
    showToast(text);
    announce = now === 'hidden' ? `${c.name} hidden. Moved to the Hidden group.` : `${c.name} shown. Moved to the shown calendars.`;
    // The row moves between groups and is re-created: put focus back on the same switch.
    await tick();
    document.getElementById(`cal-sw-${c.id}`)?.focus();
  }

  // --- Names (D03 §C.5) ---
  const draft = $state<Record<EditableCategory, string>>(Object.fromEntries(EDITABLE.map((k) => [k, catLabel(k, shell.labels.names.get())])) as Record<EditableCategory, string>);
  const problem = $state<Record<EditableCategory, string>>({ you: '', partner: '', kid1: '', kid2: '', family: '' });
  // The names load at boot; follow the store when it changes from anywhere else (e.g. Reset).
  $effect(() => {
    for (const k of EDITABLE) draft[k] = catLabel(k, $labelNames);
  });

  let savedTimer: ReturnType<typeof setTimeout> | null = null;
  /** One "Names saved." toast per burst of edits. */
  function toastSaved() {
    if (savedTimer) clearTimeout(savedTimer);
    savedTimer = setTimeout(() => showToast('Names saved.'), 600);
  }

  async function saveName(k: EditableCategory) {
    const before = catLabel(k, shell.labels.names.get());
    const r = await shell.labels.setName(k, draft[k]);
    if (!r.ok) {
      problem[k] = r.reason === 'duplicate' ? duplicateMessage(r.usedBy) : 'Names can’t contain control characters.';
      draft[k] = catLabel(k, shell.labels.names.get()); // keep the previous value
      return;
    }
    problem[k] = '';
    draft[k] = catLabel(k, shell.labels.names.get());
    if (draft[k] !== before) toastSaved();
  }

  async function resetNames() {
    await shell.labels.reset();
    for (const k of EDITABLE) problem[k] = '';
    if (savedTimer) clearTimeout(savedTimer);
    showToast('Names reset.');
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
      <div data-testid="calendar-list">
        {#snippet row(c: DeviceCalendar, isShown: boolean)}
          <li data-cal={c.id} data-shown={isShown}>
            <div class="head">
              <div class="who">
                <span class="cname">{c.name}</span>
                {#if c.account && c.account !== c.name}<span class="acct">{c.account}</span>{/if}
              </div>
              <div class="swbox">
                <input
                  id={`cal-sw-${c.id}`}
                  class="sw"
                  type="checkbox"
                  role="switch"
                  checked={isShown}
                  aria-label={`Show ${c.name} on Today and Week`}
                  onchange={(e) => setShown(c, (e.currentTarget as HTMLInputElement).checked)}
                />
                <span class="state" aria-hidden="true">{isShown ? 'Shown' : 'Hidden'}</span>
              </div>
            </div>
            {#if isShown}
              <div class="pick">
                <label for={`cal-${c.id}`}>Events are</label>
                <select id={`cal-${c.id}`} value={$settings.map[c.id] ?? 'you'} onchange={(e) => shell.calendars.setChoice(c.id, (e.currentTarget as HTMLSelectElement).value as never)}>
                  {#each CATEGORIES as cat (cat.value)}<option value={cat.value}>{catLabel(cat.value, $labelNames)}</option>{/each}
                </select>
              </div>
              {#if ($colorsSeen[c.id]?.length ?? 0) > 1}
                <p class="hint">By event colour (for a shared calendar colour-coded by person):</p>
                {#each $colorsSeen[c.id] ?? [] as color (color)}
                  <div class="pick">
                    <span class="swatch" style:background={hexColor(color)} aria-hidden="true"></span>
                    <label for={`cal-${c.id}-${color}`}>Colour {hexColor(color)}</label>
                    <select id={`cal-${c.id}-${color}`} value={$settings.colors[c.id]?.[String(color)] ?? ''} onchange={(e) => shell.calendars.setColorChoice(c.id, color, ((e.currentTarget as HTMLSelectElement).value || null) as never)}>
                      <option value="">Same as calendar</option>
                      {#each CATEGORIES as cat (cat.value)}<option value={cat.value}>{catLabel(cat.value, $labelNames)}</option>{/each}
                      <option value="hidden">Hidden</option>
                    </select>
                  </div>
                {/each}
              {/if}
            {/if}
          </li>
        {/snippet}
        {#if shown.length}
          <ul class="cals" aria-label="Shown calendars">
            {#each shown as c (c.id)}{@render row(c, true)}{/each}
          </ul>
        {/if}
        {#if hidden.length}
          <h3 id="cal-hidden-h" data-testid="cal-hidden-h">Hidden ({hidden.length})</h3>
          <ul class="cals" aria-labelledby="cal-hidden-h">
            {#each hidden as c (c.id)}{@render row(c, false)}{/each}
          </ul>
        {/if}
        <p class="visually-hidden" role="status" aria-live="polite" data-testid="cal-announce">{announce}</p>
      </div>
    {/if}
  {/if}
</section>

<section class="section" aria-labelledby="names-h" data-testid="settings-names">
  <h2 id="names-h">Names</h2>
  <p class="muted">These names show on Today, Week, Quick add and Calendars.</p>
  {#each EDITABLE as k (k)}
    <div class="name">
      <label for={`name-${k}`}><i class="cdot cat-{k}" aria-hidden="true"></i>{DEFAULT_LABELS[k]}</label>
      <input
        id={`name-${k}`}
        type="text"
        maxlength={MAX_LABEL}
        autocomplete="off"
        enterkeyhint="done"
        bind:value={draft[k]}
        aria-describedby={`name-${k}-count name-${k}-msg`}
        onchange={() => saveName(k)}
      />
      <span class="count" id={`name-${k}-count`} aria-live="off">{draft[k].length} / {MAX_LABEL}</span>
      <p class="msg" id={`name-${k}-msg`} role="status">{problem[k]}</p>
    </div>
  {/each}
  <button type="button" class="secondary" data-testid="names-reset" onclick={resetNames}>Reset to defaults</button>
  <p class="hint">Tap an event on Today to change just that one, or to see who is invited.</p>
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
  h3 {
    margin: var(--space-4) 0 var(--space-1);
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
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
  /* base.css makes inputs and selects full width; a checkbox and these selects must not be. */
  .row input[type='checkbox'] {
    flex: none;
    width: 22px;
    height: 22px;
    min-height: 0;
    padding: 0;
    margin: 0;
  }
  .pick {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  .pick label {
    flex: 1;
    min-width: 0;
    color: var(--color-text-muted);
  }
  .pick select {
    flex: none;
    width: auto;
    min-width: 9rem;
  }
  .swatch {
    flex: none;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1px solid var(--color-border);
  }
  .acct {
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
    overflow-wrap: anywhere;
  }
  .hint {
    margin: var(--space-2) 0 0;
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }
  .cals {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .cals li {
    display: flex;
    flex-direction: column;
    padding: var(--space-3) 0;
    border-bottom: 1px solid var(--color-border);
  }
  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .who {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .cname {
    font-weight: var(--weight-semibold);
    overflow-wrap: anywhere;
  }
  /* The switch: a real checkbox drawn as a 48 × 32 track inside a 48 px hit area. */
  .swbox {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: var(--tap-target);
  }
  .sw {
    appearance: none;
    position: relative;
    width: 48px;
    height: 32px;
    min-height: 32px;
    margin: var(--space-2) 0 0;
    padding: 0;
    border: 2px solid var(--color-text-muted);
    border-radius: var(--radius-pill);
    background: var(--color-surface);
    cursor: pointer;
    transition: background var(--motion-duration) var(--motion-ease);
  }
  /* Extend the touch target to 48 px tall without changing the drawn track. */
  .sw::after {
    content: '';
    position: absolute;
    inset: -8px 0;
  }
  .sw::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 4px;
    width: 18px;
    height: 18px;
    margin-top: -9px;
    border-radius: 50%;
    background: var(--color-text-muted);
    transition: transform var(--motion-duration) var(--motion-ease);
  }
  .sw:checked {
    background: var(--color-accent-fill);
    border-color: var(--color-accent-fill);
  }
  .sw:checked::before {
    transform: translateX(16px);
    background: var(--color-accent-text);
  }
  .state {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
  .name {
    display: grid;
    grid-template-columns: 1fr auto;
    column-gap: var(--space-2);
    align-items: center;
    margin-top: var(--space-3);
  }
  .name label {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0 0 var(--space-1);
    font-weight: var(--weight-semibold);
  }
  .name input {
    min-height: var(--tap-target);
  }
  .count {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
    white-space: nowrap;
  }
  .msg {
    grid-column: 1 / -1;
    margin: var(--space-1) 0 0;
    font-size: var(--font-size-sm);
    color: var(--color-text);
  }
  .msg:empty {
    margin: 0;
  }
  .cdot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--cat, var(--color-cat-you));
  }
  .cat-you { --cat: var(--color-cat-you); }
  .cat-partner { --cat: var(--color-cat-partner); }
  .cat-kid1 { --cat: var(--color-cat-kid1); }
  .cat-kid2 { --cat: var(--color-cat-kid2); }
  .cat-family { --cat: var(--color-cat-family); }
  .secondary {
    margin-top: var(--space-4);
    min-height: var(--tap-target);
  }
</style>
