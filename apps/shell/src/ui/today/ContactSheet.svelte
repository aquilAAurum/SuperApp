<script lang="ts">
  /**
   * Today's contact sheet (ADR-012 #3, #4; Refresh R2 "One-tap resolution"). Opened from People to
   * reach: hand off to the contact's preferred channel, then log the touch, without opening Contacts.
   * Supra reads no messages; the hand-off opens the phone's own app with the address filled in.
   */
  import { onMount, tick } from 'svelte';
  import { newRecordId } from '../../core/ids.ts';
  import type { ContactSheet, Shell } from '../../shell.ts';
  import { handOffs, kindFor, TOUCH_KINDS, type CorePerson, type HandOff, type TouchKind } from '../../today/people.ts';
  import { addDays, initialsOf, scheduledLabel, ymd } from '../../today/agenda.ts';
  import { showToast } from '../store.ts';
  import Glyph from '../Glyph.svelte';

  const { shell, sheet, onOpenContacts }: { shell: Shell; sheet: ContactSheet; onOpenContacts: (personId: string) => void } = $props();

  let person = $state<CorePerson | null>(null);
  let card = $state<Awaited<ReturnType<Shell['contactCard']>>>(null);
  let loading = $state(true);
  // CA-14c: an upcoming meeting upgrades health to Strong; last_touch is never rewritten, so it reverts if the meeting goes.
  // svelte-ignore state_referenced_locally
  const scheduled = sheet.scheduledMs ? scheduledLabel(sheet.scheduledMs) : null;
  // Model C relationship health from the days to the next reach-out (overdue / due / soon / on track).
  const healthText = $derived.by(() => {
    if (scheduled) return scheduled;
    const d = card?.dueDays;
    if (d === null || d === undefined) return sheet.status;
    return d < 0 ? `Overdue · ${-d} day${d === -1 ? '' : 's'}` : d === 0 ? 'Due today' : d <= 7 ? `Soon · ${d} day${d === 1 ? '' : 's'}` : 'On track';
  });
  const strong = $derived(!!scheduled || (card?.dueDays ?? -1) > 7);
  const lastText = $derived(card?.lastTouch ? new Date(`${card.lastTouch}T12:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : 'None logged');
  let kind = $state<TouchKind>('Message');
  let note = $state('');
  let saving = $state(false);
  let handedOff = $state<HandOff | null>(null);
  // One opId per sheet: a second tap of Save after a lost reply is recognised by the server.
  const opId = crypto.randomUUID();
  const options = $derived(person ? handOffs(person) : []);
  const glyph = (h: HandOff) => (h.channel === 'call' ? 'phone' : h.channel === 'email' ? 'mail' : 'message');

  onMount(() => {
    void shell.contactCard(sheet.personId).then((c) => (card = c));
    void shell.person(sheet.personId).then((p) => {
      person = p;
      loading = false;
      const first = p ? handOffs(p)[0] : undefined;
      if (first) kind = kindFor(first.channel);
    });
  });

  const close = () => shell.contactSheet.set(null);

  // Focus: the heading on open; back to the chip that opened the sheet on close (D03 §C.3).
  let heading = $state<HTMLElement | null>(null);
  let sheetEl = $state<HTMLElement | null>(null);
  const opener = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  onMount(() => {
    heading?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
      else document.getElementById('reach-h')?.focus?.();
    };
  });

  // P23-U3: Schedule reach-out. One all-day reminder per tap, linked to the person; Undo deletes it.
  const first = $derived(sheet.name.split(/\s+/)[0] ?? sheet.name);
  const dayLabel = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const quick = $derived.by(() => {
    const today = ymd(new Date());
    const toMonday = ((8 - new Date(`${today}T12:00`).getDay()) % 7) || 7; // next Monday, never today
    return [
      { label: 'Today', day: today },
      { label: 'Tomorrow', day: addDays(today, 1) },
      { label: 'In 3 days', day: addDays(today, 3) },
      { label: 'Next week', day: addDays(today, toMonday) },
    ];
  });
  let scheduling = $state(false);
  let picking = $state(false);
  let picked = $state('');
  let pickInput = $state<HTMLInputElement | null>(null);
  let pickBtn = $state<HTMLButtonElement | null>(null);

  async function schedule(day: string, label: string) {
    if (scheduling || !day) return;
    scheduling = true;
    try {
      const id = await shell.today.scheduleReachOut(sheet.personId, sheet.name, day, newRecordId());
      if (day > ymd(new Date())) void shell.today.dismissSuggestion(`reach:${sheet.personId}`).catch(() => undefined);
      showToast(`Reach-out for ${first} set for ${label}.`, 'info', 6000, { label: 'Undo', run: () => void shell.today.cancelReachOut(id).catch(() => undefined) });
      close();
    } catch {
      showToast('Could not set the reminder.', 'error');
    } finally {
      scheduling = false;
    }
  }

  async function openPicker() {
    picking = true;
    await tick();
    pickInput?.focus();
  }

  async function keys(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (picking) {
        picking = false;
        await tick();
        pickBtn?.focus();
      } else close();
    } else if (e.key === 'Tab' && sheetEl) {
      const f = [...sheetEl.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex="-1"]#cs-h')].filter((x) => x.offsetParent !== null);
      const a = f[0];
      const z = f[f.length - 1];
      if (a && z && e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        z.focus();
      } else if (a && z && !e.shiftKey && document.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    }
  }

  async function go(h: HandOff) {
    kind = kindFor(h.channel);
    handedOff = h;
    if (!(await shell.handOff(h.url))) showToast(`Could not open ${h.label}.`, 'error');
  }

  async function save(ev: SubmitEvent) {
    ev.preventDefault();
    if (saving) return;
    saving = true;
    try {
      await shell.logTouch(sheet.personId, kind, note, opId);
      showToast(`${kind} with ${sheet.name} logged.`);
      close();
    } catch (err) {
      showToast((err as Error).message || 'Could not log the touch.', 'error');
    } finally {
      saving = false;
    }
  }
</script>

<div class="scrim" role="presentation" onclick={close}></div>
<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="cs-h" data-testid="contact-sheet" tabindex="-1" bind:this={sheetEl} onkeydown={keys}>
  <span class="grab" aria-hidden="true"></span>
  <div class="who">
    <span class="avatar" aria-hidden="true">{initialsOf(sheet.name)}</span>
    <div>
      <!-- CA-14: the name opens the full Contact card. -->
      <h2 id="cs-h" tabindex="-1" bind:this={heading}><button type="button" class="namelink" onclick={() => onOpenContacts(sheet.personId)} aria-label={`${sheet.name}, open full contact card`} data-testid="cs-name">{sheet.name}</button></h2>
      <p class="muted" data-testid="cs-health" data-strong={strong ? 'true' : undefined}>{healthText}</p>
    </div>
  </div>

  <details class="detail" data-testid="cs-details">
    <summary>About this contact</summary>
    <dl>
      <dt>Position</dt>
      <dd data-testid="cs-position">{card?.position || '—'}</dd>
      <dt>Company</dt>
      <dd data-testid="cs-company">
        {#if card?.org}<button type="button" class="link" onclick={() => (shell.contactSheet.set(null), shell.openLink(`superapp://contacts/org/${card!.org!.id}`))}>{card.org.title}</button>{:else}—{/if}
      </dd>
      <dt>Last touchpoint</dt>
      <dd data-testid="cs-last">{lastText}</dd>
      <dt>Relationship health</dt>
      <dd>{healthText}</dd>
    </dl>
  </details>

  {#if loading}
    <p class="muted">Loading…</p>
  {:else if options.length}
    <ul class="handoffs" aria-label="Reach out">
      {#each options as h, k (h.url)}
        <li>
          <button type="button" class="handoff" class:primary={k === 0} onclick={() => go(h)} data-testid={`handoff-${h.channel}`}>
            <Glyph name={glyph(h)} size={18} />
            <span class="hl">{h.label}{h.preferred ? ' · preferred' : ''}</span>
            <span class="hd num">{h.detail}</span>
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted" data-testid="no-handoffs">No phone number or email in Contacts yet.</p>
  {/if}

  <form id="cs-touch" onsubmit={save} aria-label="Log a touch" data-testid="touch-form">
    <fieldset>
      <legend>{handedOff ? `Done? Log it` : 'Log a touch'}</legend>
      <div class="kinds">
        {#each TOUCH_KINDS as k (k)}
          <button type="button" class="kind" aria-pressed={kind === k} onclick={() => (kind = k)}>{k}</button>
        {/each}
      </div>
    </fieldset>
    <label class="note" for="cs-note">Note (optional)</label>
    <textarea id="cs-note" rows="2" maxlength="2000" bind:value={note}></textarea>
  </form>

  <!-- P23-U3 (D03 §C.3): a sibling of the touch form, so Enter in the note never schedules anything. -->
  <section class="sched" aria-labelledby="cs-sched-h" data-testid="schedule-reachout">
    <h3 id="cs-sched-h">Schedule reach-out</h3>
    <p class="muted">Remind me to reach out:</p>
    <div class="pills" role="group" aria-label="Remind me to reach out" aria-busy={scheduling}>
      {#each quick as q (q.label)}
        <button type="button" class="pill" aria-label={`${q.label}, ${dayLabel(q.day)}`} data-testid={`sched-${q.label.toLowerCase().replace(/\s+/g, '-')}`} onclick={() => schedule(q.day, q.label)}>{q.label}</button>
      {/each}
      <button type="button" class="pill" bind:this={pickBtn} aria-expanded={picking} onclick={openPicker} data-testid="sched-pick">Pick date…</button>
    </div>
    {#if picking}
      <div class="pick">
        <label for="cs-date">Reach out on</label>
        <input id="cs-date" type="date" min={ymd(new Date())} bind:value={picked} bind:this={pickInput} />
        <button type="button" class="save" disabled={!picked || scheduling} onclick={() => schedule(picked, dayLabel(picked))} data-testid="sched-add">Add</button>
      </div>
    {/if}
  </section>

  <div class="actions">
    <button type="button" class="link" onclick={() => onOpenContacts(sheet.personId)}>Open in Contacts</button>
    <span class="grow"></span>
    <button type="button" onclick={close}>Close</button>
    <button type="submit" form="cs-touch" class="save" disabled={saving} data-testid="touch-save">Log {kind.toLowerCase()}</button>
  </div>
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
    max-height: 85%;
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
  .who {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin-bottom: var(--space-3);
  }
  .avatar {
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    font-weight: var(--weight-semibold);
    color: var(--color-domain-contacts);
    background: color-mix(in srgb, var(--color-domain-contacts) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-domain-contacts) 25%, transparent);
  }
  h2 {
    margin: 0;
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
    overflow-wrap: anywhere;
  }
  .muted {
    margin: 0;
    color: var(--color-text-muted);
  }
  .namelink {
    min-height: var(--tap-target);
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    text-decoration: underline;
    text-decoration-color: var(--color-border);
    text-underline-offset: 3px;
  }
  .detail {
    margin-bottom: var(--space-3);
  }
  .detail summary {
    min-height: var(--tap-target);
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: var(--weight-semibold);
  }
  .detail dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-1) var(--space-3);
    margin: 0;
  }
  .detail dt {
    color: var(--color-text-muted);
  }
  .detail dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .handoffs {
    list-style: none;
    margin: 0 0 var(--space-3);
    padding: 0;
    display: grid;
    gap: var(--space-2);
  }
  .handoff {
    width: 100%;
    min-height: 48px;
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: var(--space-3);
    text-align: left;
    border-radius: var(--radius-md);
  }
  .handoff.primary {
    color: var(--color-accent-text);
    background: var(--color-accent-fill);
    border-color: var(--color-accent-fill);
  }
  .hl {
    font-weight: var(--weight-semibold);
  }
  .hd {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: var(--weight-regular, 400);
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
  }
  legend {
    padding: 0;
    margin-bottom: var(--space-2);
    font-weight: var(--weight-semibold);
  }
  .kinds {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .kind {
    min-height: 40px;
    border-radius: 999px;
  }
  .kind[aria-pressed='true'] {
    color: var(--color-accent-text);
    background: var(--color-accent-fill);
    border-color: var(--color-accent-fill);
  }
  .note {
    display: block;
    margin: var(--space-3) 0 var(--space-1);
    color: var(--color-text-muted);
  }
  textarea {
    width: 100%;
    box-sizing: border-box;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-3);
  }
  .sched {
    margin-top: var(--space-4);
  }
  .sched h3 {
    margin: 0 0 var(--space-1);
    font-size: var(--font-size-md);
    font-weight: var(--weight-semibold);
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  .pill {
    min-height: var(--tap-target);
    min-width: 48px;
    padding: 0 var(--space-4);
    font-size: var(--font-size-md);
    border-radius: var(--radius-pill);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border-control, var(--color-border));
  }
  .pick {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-3);
  }
  .pick input {
    min-height: var(--tap-target);
  }
  .grow {
    flex: 1;
  }
  .link {
    border: 0;
    background: none;
    color: var(--color-accent);
    padding-inline: 0;
  }
  .save {
    color: var(--color-accent-text);
    background: var(--color-accent-fill);
    border-color: var(--color-accent-fill);
  }
</style>
