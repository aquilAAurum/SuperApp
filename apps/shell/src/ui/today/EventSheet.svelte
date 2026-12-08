<script lang="ts">
  /**
   * A phone-calendar event on Today (R3 S1.1, Nick 2026-12-01): set this event's category (a shared
   * calendar colour-coded per person can still be off for one event), see who is invited, and link
   * them to Contacts: open a card, log a meeting, or add someone new. Read-only for the calendar;
   * attendees are read when the sheet opens and never stored.
   */
  import { onMount } from 'svelte';
  import type { Shell } from '../../shell.ts';
  import { CATEGORIES, categoryOf, fmtClock, parseWhen, type AgendaItem, type AgendaCategory } from '../../today/agenda.ts';
  import { eventRef } from '../../calendar/device.ts';
  import { matchAttendees, newContactRoute, addEmailRoute, type AttendeeRow } from '../../calendar/attendees.ts';
  import { forecastFor } from '../../today/forecast.ts';
  import { catLabel, labelNames } from '../../today/labels.ts';
  import { showToast } from '../store.ts';
  import Glyph from '../Glyph.svelte';

  const { shell, item, onOpenApp }: { shell: Shell; item: AgendaItem; onOpenApp: (appId: string, route: string) => void } = $props();

  let rows = $state<AttendeeRow[] | null>(null);
  let logged = $state<Set<string>>(new Set());
  // svelte-ignore state_referenced_locally
  const settings = shell.calendars.settings;
  // svelte-ignore state_referenced_locally
  const ref = eventRef(item);
  const own = $derived(ref ? $settings.events[ref.eventId] : undefined);
  const current = $derived<AgendaCategory>(categoryOf(item));
  // S2 (D03 §C.1): the same weather as the Today row, fuller; matched on the phone, never stored.
  // svelte-ignore state_referenced_locally
  const forecast = shell.today.forecast;
  // svelte-ignore state_referenced_locally
  const allItems = shell.today.items;
  // svelte-ignore state_referenced_locally
  const clock = shell.today.now;
  const wx = $derived(forecastFor(item, $forecast, $allItems, $clock));

  const when = $derived.by(() => {
    const s = parseWhen(item.start);
    const e = parseWhen(item.end);
    if (!s) return '';
    const day = new Date(`${s.day}T12:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    if (s.min === null) return `${day} · all day`;
    return `${day} · ${fmtClock(s.min)}${e && e.min !== null ? `–${fmtClock(e.min)}` : ''}`;
  });

  let headingEl = $state<HTMLElement | null>(null);

  onMount(() => {
    headingEl?.focus();
    void Promise.all([shell.calendars.attendees(item), shell.quickAddPeople()]).then(([a, people]) => {
      rows = matchAttendees(a, people, [shell.state.get().user?.email ?? '']);
    });
  });

  const close = () => shell.eventSheet.set(null);

  async function setCategory(c: AgendaCategory | null) {
    if (!ref) return;
    await shell.calendars.setEventChoice(ref.eventId, c);
    showToast(c ? `This event is now ${catLabel(c, $labelNames)}.` : 'This event follows its calendar again.');
    close();
  }

  // D03 §C.6: hide the whole calendar this event is on, with an Undo that restores its category.
  // svelte-ignore state_referenced_locally
  const deviceCalendars = shell.calendars.calendars;
  const calId = ref?.calendarId || '';
  const calName = $derived($deviceCalendars.find((c) => c.id === calId)?.name ?? 'This calendar');

  async function hideCalendar() {
    if (!calId) return; // aria-disabled: the reason is on screen
    const name = calName;
    await shell.calendars.setCalendarShown(calId, false);
    close();
    showToast(`${name} hidden.`, 'info', 6000, {
      label: 'Undo',
      run: () => void shell.calendars.setCalendarShown(calId, true),
    });
  }

  async function logMeeting(r: AttendeeRow) {
    if (!r.contact) return;
    try {
      await shell.logTouch(r.contact.id, 'Meeting', item.title);
      logged = new Set([...logged, r.contact.id]);
      showToast(`Meeting with ${r.contact.displayName} logged.`);
    } catch (err) {
      showToast((err as Error).message || 'Could not log the meeting.', 'error');
    }
  }

  function openContacts(route: string) {
    close();
    onOpenApp('contacts', route);
  }

  async function openInCalendar() {
    if (!(await shell.calendars.open(item))) showToast('Could not open the calendar app.', 'error');
  }
</script>

<div class="scrim" role="presentation" onclick={close}></div>
<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="ev-h" data-testid="event-sheet">
  <span class="grab" aria-hidden="true"></span>
  <h2 id="ev-h" tabindex="-1" bind:this={headingEl}>{item.title}</h2>
  <p class="muted">{when}{item.commitment === 'fyi' ? ' · FYI' : ''}</p>

  {#if wx}
    <section class="wx" aria-labelledby="ev-wx-h" data-testid="event-weather">
      <h3 id="ev-wx-h" class="visually-hidden">Weather</h3>
      <p class="wxline"><Glyph name={wx.card.glyph} size={20} /><span>{wx.card.condition}</span></p>
      {#if wx.card.asOf}<p class="wxmuted">Forecast as of {wx.card.asOf}</p>{/if}
      {#if wx.card.drive}
        <p class="wxdrive" class:warn={wx.card.drive.warn} data-testid="event-drive">
          {#if wx.card.drive.warn}<Glyph name="warning" size={18} />{/if}<span><strong>Drive:</strong> {wx.card.drive.text}</span>
        </p>
      {/if}
    </section>
  {/if}

  <fieldset>
    <legend>Whose event</legend>
    <div class="chips">
      {#each CATEGORIES as c (c.value)}
        <button type="button" class="chip cat-{c.value}" aria-pressed={current === c.value} onclick={() => setCategory(c.value)}>{catLabel(c.value, $labelNames)}</button>
      {/each}
    </div>
    {#if own}<button type="button" class="link" onclick={() => setCategory(null)}>Use the calendar's colour rule again</button>{/if}
  </fieldset>

  <h3>Who's invited</h3>
  {#if rows === null}
    <p class="muted">Loading…</p>
  {:else if rows.length === 0}
    <p class="muted">No other attendees.</p>
  {:else}
    <ul class="people" data-testid="attendees">
      {#each rows as r (r.email || r.name)}
        <li>
          <div class="who">
            <span class="name">{r.name}{r.organizer ? ' · organiser' : ''}</span>
            <span class="muted small">{r.matchedBy === 'name' ? `In Contacts by name${r.email ? ` · ${r.email}` : ''}` : r.contact ? 'In Contacts' : r.email}{r.status ? ` · ${r.status}` : ''}</span>
          </div>
          {#if r.contact}
            <!-- Matched by name: the card offers to add this address (Contacts 0.7.0). -->
            <button type="button" class="small-btn" onclick={() => openContacts(r.matchedBy === 'name' && r.email ? addEmailRoute({ email: r.email, contact: r.contact! }) : `/person/${r.contact!.id}`)}>Card</button>
            <button type="button" class="small-btn" disabled={logged.has(r.contact.id)} onclick={() => logMeeting(r)}>{logged.has(r.contact.id) ? 'Logged' : 'Log meeting'}</button>
          {:else if r.email}
            <button type="button" class="small-btn" onclick={() => openContacts(newContactRoute(r))}>Add or update</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  <p class="muted calrow" data-testid="event-calendar">Calendar: {calId ? calName : 'unknown'}</p>
  <button type="button" class="hide-cal" data-testid="hide-calendar" aria-disabled={calId ? undefined : 'true'} aria-describedby={calId ? undefined : 'hide-cal-why'} onclick={hideCalendar}>Hide this calendar</button>
  {#if !calId}<p class="muted small" id="hide-cal-why">Can't tell which calendar this is</p>{/if}

  <div class="actions">
    <button type="button" onclick={openInCalendar}>Open in Calendar</button>
    <span class="grow"></span>
    <button type="button" onclick={close}>Close</button>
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
  h2 {
    margin: 0;
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
    overflow-wrap: anywhere;
  }
  h3 {
    margin: var(--space-4) 0 var(--space-2);
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
  }
  .muted {
    margin: 0;
    color: var(--color-text-muted);
  }
  .small {
    font-size: var(--font-size-sm);
  }
  .wx {
    margin-top: var(--space-3);
    padding: var(--space-3);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }
  .wx p {
    margin: 0;
  }
  .wxline {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--color-text);
  }
  .wxline :global(svg) {
    flex: none;
    color: var(--color-domain-news);
  }
  .wxmuted {
    margin-top: var(--space-1);
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }
  .wxdrive {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin-top: var(--space-2);
    color: var(--color-text);
  }
  .wxdrive.warn {
    padding-left: var(--space-2);
    border-left: 3px solid var(--color-warning);
  }
  .wxdrive.warn :global(svg) {
    flex: none;
    color: var(--color-warning);
  }
  fieldset {
    border: 0;
    margin: var(--space-3) 0 0;
    padding: 0;
  }
  legend {
    padding: 0;
    margin-bottom: var(--space-2);
    font-weight: var(--weight-semibold);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .chip {
    min-height: var(--tap-target);
    border-radius: var(--radius-pill);
    border-left: 4px solid var(--cat, var(--color-cat-you));
    overflow-wrap: anywhere;
  }
  .calrow {
    margin-top: var(--space-4);
  }
  .hide-cal {
    min-height: var(--tap-target);
    margin-top: var(--space-2);
  }
  .hide-cal[aria-disabled='true'] {
    border-style: dashed;
    cursor: not-allowed;
  }
  .chip[aria-pressed='true'] {
    color: var(--color-accent-text);
    background: var(--color-accent-fill);
    border-color: var(--color-accent-fill);
  }
  .cat-you { --cat: var(--color-cat-you); }
  .cat-partner { --cat: var(--color-cat-partner); }
  .cat-kid1 { --cat: var(--color-cat-kid1); }
  .cat-kid2 { --cat: var(--color-cat-kid2); }
  .cat-family { --cat: var(--color-cat-family); }
  .cat-fyi { --cat: var(--color-cat-fyi); }
  .link {
    border: 0;
    background: none;
    color: var(--color-accent);
    padding-inline: 0;
    margin-top: var(--space-2);
  }
  .people {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .people li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--tap-target);
    border-bottom: 1px solid var(--color-border);
  }
  .who {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow-wrap: anywhere;
  }
  .name {
    font-weight: var(--weight-medium);
  }
  .small-btn {
    min-height: 40px;
    padding: 0 var(--space-3);
    white-space: nowrap;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-4);
  }
  .grow {
    flex: 1;
  }
</style>
