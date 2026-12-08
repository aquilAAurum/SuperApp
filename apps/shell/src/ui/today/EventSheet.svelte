<script lang="ts">
  /**
   * A phone-calendar event on Today (R3 S1.1, Nick 2026-12-01): set this event's category (a shared
   * calendar colour-coded per person can still be off for one event), see who is invited, and link
   * them to Contacts: open a card, log a meeting, or add someone new. Read-only for the calendar;
   * attendees are read when the sheet opens and never stored.
   */
  import { onMount, tick } from 'svelte';
  import type { Shell } from '../../shell.ts';
  import { CATEGORIES, categoriesOf, categoryOf, fmtClock, parseWhen, type AgendaItem, type AgendaCategory } from '../../today/agenda.ts';
  import { eventRef } from '../../calendar/device.ts';
  import { matchAttendees, newContactRoute, addEmailRoute, type AttendeeRow } from '../../calendar/attendees.ts';
  import { forecastFor } from '../../today/forecast.ts';
  import { catLabel, labelNames } from '../../today/labels.ts';
  import { cleanMinutes, fmtLeaveClock, totalMinutes, MAX_MINUTES, MIN_MINUTES, type LeaveTimes } from '../../today/leave.ts';
  import { isPhoneCalendar, startMsOf } from '../../today/leave-item.ts';
  import { navigateTargets } from '../../launcher/external.ts';
  import { showToast } from '../store.ts';
  import Glyph from '../Glyph.svelte';
  import EyeToggle from '../EyeToggle.svelte';

  const { shell, item, onOpenApp }: { shell: Shell; item: AgendaItem; onOpenApp: (appId: string, route: string) => void } = $props();

  let rows = $state<AttendeeRow[] | null>(null);
  let logged = $state<Set<string>>(new Set());
  // svelte-ignore state_referenced_locally
  const settings = shell.calendars.settings;
  // svelte-ignore state_referenced_locally
  const ref = eventRef(item);
  const own = $derived(ref ? $settings.events[ref.eventId] : undefined);
  // The sheet's `item` is a snapshot; the live copy follows the reload that saving an extra triggers.
  // svelte-ignore state_referenced_locally
  const allItems = shell.today.items;
  const live = $derived($allItems.find((i) => i.id === item.id) ?? item);
  const current = $derived<AgendaCategory>(categoryOf(live));
  // S2 (D03 §C.1): the same weather as the Today row, fuller; matched on the phone, never stored.
  // svelte-ignore state_referenced_locally
  const forecast = shell.today.forecast;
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

  // --- Leave on time (D03 §A.2): chips set the drive time, saved at once on this phone, with Undo ---
  const PRESETS = [10, 15, 25, 40] as const;
  // svelte-ignore state_referenced_locally
  const leaveTimes = shell.leaveTimes;
  // svelte-ignore state_referenced_locally
  const exactDeclined = shell.exactDeclined;
  // svelte-ignore state_referenced_locally
  const startMs = startMsOf(item);
  // svelte-ignore state_referenced_locally
  const phoneOnly = isPhoneCalendar(item);
  const times = $derived<LeaveTimes>($leaveTimes[leaveKey()] ?? { driveMin: 0, prepMin: 0 });
  const total = $derived(totalMinutes(times));
  const longDur = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
  const result = $derived.by(() => {
    if (total === null || startMs === null) return 'Set a drive time to see when to leave.';
    const parts = [times.driveMin > 0 ? `${longDur(times.driveMin)} drive` : '', times.prepMin > 0 ? `${longDur(times.prepMin)} prep` : ''].filter(Boolean);
    return `Leave ${fmtLeaveClock(startMs - total * 60_000, undefined, true)} · ${parts.join(' + ')} (fixed)`;
  });
  function leaveKey(): string {
    return ref?.eventId ?? item.id;
  }
  const isPreset = $derived((PRESETS as readonly number[]).includes(times.driveMin));
  let chipsEl = $state<HTMLElement | null>(null);
  let otherBtn = $state<HTMLButtonElement | null>(null);
  let otherInput = $state<HTMLInputElement | null>(null);
  let prepBtn = $state<HTMLButtonElement | null>(null);
  let prepInput = $state<HTMLInputElement | null>(null);
  let showOther = $state(false);
  let showPrep = $state(false);
  let otherVal = $state<string | number | null>('');
  let prepVal = $state<string | number | null>('');
  let otherErr = $state('');
  let prepErr = $state('');

  async function apply(next: LeaveTimes, message: string): Promise<boolean> {
    const prev = times;
    if (!(await shell.setLeave(item, next))) {
      showToast("Couldn't save the drive time.", 'error');
      return false;
    }
    showToast(message, 'info', 6000, { label: 'Undo', run: () => void shell.setLeave(item, prev) });
    return true;
  }
  const leaveClock = (t: LeaveTimes) => (startMs === null || totalMinutes(t) === null ? '' : fmtLeaveClock(startMs - totalMinutes(t)! * 60_000, startMs));

  const setDrive = (min: number) => apply({ ...times, driveMin: min }, `Drive time ${min} min. Leave ${leaveClock({ ...times, driveMin: min })}.`);

  async function removeDrive() {
    if (await apply({ ...times, driveMin: 0 }, 'Drive time removed.')) {
      showOther = false;
      chipsEl?.querySelector('button')?.focus(); // D03 §A.4: after Remove, focus goes to +10
    }
  }

  /** `1..240` whole minutes, else null (D03 §A.2). */
  function parseMin(v: string | number | null): number | null {
    const s = String(v ?? '').trim(); // a number input binds as a number (or null when empty)
    const n = Number(s);
    return s !== '' && Number.isInteger(n) && n >= MIN_MINUTES && n <= MAX_MINUTES ? cleanMinutes(n) : null;
  }

  async function revealOther() {
    showOther = true;
    otherErr = '';
    otherVal = times.driveMin > 0 && !isPreset ? String(times.driveMin) : '';
    await tick();
    otherInput?.focus();
  }
  async function saveOther() {
    const n = parseMin(otherVal);
    if (n === null) {
      otherErr = `Enter ${MIN_MINUTES} to ${MAX_MINUTES} minutes.`;
      return;
    }
    otherErr = '';
    if (await setDrive(n)) {
      showOther = false;
      await tick();
      otherBtn?.focus();
    }
  }
  async function revealPrep() {
    showPrep = true;
    prepErr = '';
    prepVal = times.prepMin > 0 ? String(times.prepMin) : '';
    await tick();
    prepInput?.focus();
  }
  async function savePrep() {
    const clearing = String(prepVal ?? '').trim() === '' && times.prepMin > 0;
    const n = clearing ? 0 : parseMin(prepVal);
    if (n === null) {
      prepErr = `Enter ${MIN_MINUTES} to ${MAX_MINUTES} minutes.`;
      return;
    }
    prepErr = '';
    const next = { ...times, prepMin: n };
    if (await apply(next, n === 0 ? 'Prep time removed.' : `Prep time ${n} min. Leave ${leaveClock(next)}.`)) {
      showPrep = false;
      await tick();
      prepBtn?.focus();
    }
  }
  /** Escape collapses the revealed input and returns focus to its opener (D03 §A.4). */
  function collapseOnEscape(e: KeyboardEvent, which: 'other' | 'prep') {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (which === 'other') {
      showOther = false;
      otherBtn?.focus();
    } else {
      showPrep = false;
      prepBtn?.focus();
    }
  }

  // Exact timing (ADR-020 #8): re-checked on open and whenever the app comes back from the system page.
  let exact = $state(true);
  async function checkExact() {
    const was = exact;
    exact = await shell.exactAlarmsAllowed();
    if (exact && !was) showToast('Exact timing on.');
  }
  async function notNow() {
    await shell.declineExactTiming();
  }

  const navTargets = $derived(navigateTargets(item.location ?? ''));
  async function navigate() {
    if (!navTargets) return; // aria-disabled: the reason is on screen
    if (!(await shell.navigateTo(item.location))) showToast("Couldn't open Maps.", 'error');
  }

  onMount(() => {
    headingEl?.focus();
    exact = true;
    void shell.exactAlarmsAllowed().then((v) => (exact = v));
    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkExact();
    };
    document.addEventListener('visibilitychange', onVisible);
    if (ref) {
      void Promise.all([shell.calendars.attendees(item), shell.quickAddPeople(), shell.ownerEmails()]).then(([a, people, mine]) => {
        directory = people;
        rows = matchAttendees(a, people, mine);
      });
    }
    return () => document.removeEventListener('visibilitychange', onVisible);
  });

  const close = () => shell.eventSheet.set(null);

  async function setCategory(c: AgendaCategory | null) {
    if (!ref) return;
    await shell.calendars.setEventChoice(ref.eventId, c);
    showToast(c ? `This event is now ${catLabel(c, $labelNames)}.` : 'This event follows its calendar again.');
    close();
  }

  // CA-9: the "Whose event" chips are a multi-select (Nick + Kaylin). The first is the primary category;
  // the rest are extras kept in the local calendar settings. The sheet stays open so several can be set.
  const extraCats = $derived(live.categories ?? []);
  const selected = $derived(categoriesOf(live));
  async function toggleCategory(c: AgendaCategory) {
    if (!ref) return;
    const people = live.people ?? [];
    if (!selected.includes(c)) {
      await shell.calendars.setEventExtras(ref.eventId, { categories: [...extraCats, c], people });
    } else if (c === current) {
      // Primary tapped: with extras, the first extra becomes the primary; alone, it stays.
      const next = extraCats[0];
      if (!next) return;
      await shell.calendars.setEventExtras(ref.eventId, { categories: extraCats.slice(1), people });
      await shell.calendars.setEventChoice(ref.eventId, next);
    } else {
      await shell.calendars.setEventExtras(ref.eventId, { categories: extraCats.filter((x) => x !== c), people });
    }
  }

  // CA-10: "+ Add person" searches Contacts (core_people) and attaches people to this event, on this phone only.
  let directory = $state<{ id: string; displayName: string }[]>([]);
  let adding = $state(false);
  let query = $state('');
  let queryInput = $state<HTMLInputElement | null>(null);
  const added = $derived(live.people ?? []);
  const nameOfId = (id: string) => directory.find((p) => p.id === id)?.displayName ?? 'Contact';
  const found = $derived(
    query.trim() ? directory.filter((p) => !added.includes(p.id) && p.displayName.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6) : [],
  );
  async function openAdd() {
    adding = true;
    await tick();
    queryInput?.focus();
  }
  async function addPerson(id: string) {
    if (!ref) return;
    await shell.calendars.setEventExtras(ref.eventId, { categories: extraCats, people: [...added, id] });
    query = '';
    queryInput?.focus();
  }
  async function removePerson(id: string) {
    if (!ref) return;
    await shell.calendars.setEventExtras(ref.eventId, { categories: extraCats, people: added.filter((x) => x !== id) });
  }

  // CA-12: over-cap meetings (more than 12 matched contacts) are logged with one tap.
  // svelte-ignore state_referenced_locally
  const manual = shell.manualMeetings;
  const manualCount = $derived(ref ? ($manual[ref.eventId] ?? 0) : 0);
  let loggingAll = $state(false);
  async function logAll() {
    loggingAll = true;
    try {
      const n = await shell.logMeetingForAll(item);
      showToast(n ? `Meeting logged for ${n} contact${n === 1 ? '' : 's'}.` : 'Nothing new to log.');
    } catch (err) {
      showToast((err as Error).message || 'Could not log the meeting.', 'error');
    } finally {
      loggingAll = false;
    }
  }

  // D03 §C.6: hide the whole calendar this event is on, with an Undo that restores its category.
  // svelte-ignore state_referenced_locally
  const deviceCalendars = shell.calendars.calendars;
  const calId = ref?.calendarId || '';
  const calName = $derived($deviceCalendars.find((c) => c.id === calId)?.name ?? 'This calendar');

  // CA-5: the eye flips in place and the sheet stays open.
  let calHidden = $state(false);
  async function hideCalendar() {
    if (!calId) return; // aria-disabled: the reason is on screen
    const name = calName;
    if (calHidden) {
      await shell.calendars.setCalendarShown(calId, true);
      calHidden = false;
      showToast(`${name} shown.`);
      return;
    }
    await shell.calendars.setCalendarShown(calId, false);
    calHidden = true;
    showToast(`${name} hidden.`, 'info', 6000, {
      label: 'Undo',
      run: () => {
        calHidden = false;
        void shell.calendars.setCalendarShown(calId, true);
      },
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
      {#if wx.card.drive}
        <p class="wxdrive" class:warn={wx.card.drive.warn} data-testid="event-drive">
          {#if wx.card.drive.warn}<Glyph name="warning" size={18} />{/if}<span><strong>Drive:</strong> {wx.card.drive.text}</span>
        </p>
      {/if}
    </section>
  {/if}

  {#if startMs !== null}
    <section class="leave" aria-labelledby="ev-leave-h" data-testid="event-leave">
      <h3 id="ev-leave-h">Leave on time</h3>
      <div class="pills" role="group" aria-label="Drive time" bind:this={chipsEl}>
        {#each PRESETS as p (p)}
          <button type="button" class="pill" aria-pressed={times.driveMin === p} aria-label={`Set drive time to ${p} minutes`} data-testid={`leave-chip-${p}`} onclick={() => setDrive(p)}>+{p}</button>
        {/each}
        <button type="button" class="pill" aria-pressed={times.driveMin > 0 && !isPreset} aria-expanded={showOther} aria-controls="ev-other" bind:this={otherBtn} data-testid="leave-other" onclick={revealOther}>
          {times.driveMin > 0 && !isPreset ? `Other: ${times.driveMin}` : 'Other…'}
        </button>
      </div>
      {#if showOther}
        <div class="minrow" id="ev-other">
          <label for="ev-other-in">Drive minutes</label>
          <div class="inrow">
            <input id="ev-other-in" type="number" inputmode="numeric" min={MIN_MINUTES} max={MAX_MINUTES} step="1" enterkeyhint="done" bind:value={otherVal} bind:this={otherInput} onkeydown={(e) => (e.key === 'Enter' ? (e.preventDefault(), void saveOther()) : collapseOnEscape(e, 'other'))} />
            <button type="button" class="pill" data-testid="leave-other-add" onclick={saveOther}>Add</button>
          </div>
          {#if otherErr}<p class="muted small" role="status">{otherErr}</p>{/if}
        </div>
      {/if}
      <p class="result num" class:muted={total === null} role="status" data-testid="leave-result">{result}</p>
      {#if phoneOnly}<p class="muted small" data-testid="leave-phone-only">Saved on this phone only.</p>{/if}
      {#if total !== null && !exact && !$exactDeclined}
        <div class="notice" role="note" data-testid="leave-exact-notice">
          <p>For exact timing, allow Alarms &amp; reminders for Supra.</p>
          <div class="noticebtns">
            <button type="button" class="pill" onclick={() => void shell.openExactAlarmSettings()}>Open settings</button>
            <button type="button" class="pill" onclick={notNow}>Not now</button>
          </div>
        </div>
      {/if}
      {#if total !== null && !exact}<p class="muted small" data-testid="leave-late-note">Alert may arrive up to 10 minutes late.</p>{/if}
      {#if times.driveMin > 0}
        <button type="button" class="pill wide" aria-label="Remove drive time and leave-by" data-testid="leave-remove" onclick={removeDrive}>Remove drive time</button>
      {/if}
      <button type="button" class="pill wide" aria-expanded={showPrep} aria-controls="ev-prep" bind:this={prepBtn} data-testid="leave-prep" onclick={revealPrep}>
        {times.prepMin > 0 ? `Prep: ${times.prepMin} min` : '+ Add prep time'}
      </button>
      {#if showPrep}
        <div class="minrow" id="ev-prep">
          <label for="ev-prep-in">Prep minutes</label>
          <div class="inrow">
            <input id="ev-prep-in" type="number" inputmode="numeric" min={MIN_MINUTES} max={MAX_MINUTES} step="1" enterkeyhint="done" bind:value={prepVal} bind:this={prepInput} onkeydown={(e) => (e.key === 'Enter' ? (e.preventDefault(), void savePrep()) : collapseOnEscape(e, 'prep'))} />
            <button type="button" class="pill" data-testid="leave-prep-add" onclick={savePrep}>Add</button>
          </div>
          {#if prepErr}<p class="muted small" role="status">{prepErr}</p>{/if}
        </div>
      {/if}
      <button type="button" class="pill wide nav" aria-disabled={navTargets ? undefined : 'true'} aria-describedby={navTargets ? undefined : 'ev-nav-why'} aria-label={navTargets ? `Navigate to ${item.location}` : undefined} data-testid="leave-navigate" onclick={navigate}>
        <Glyph name="compass" size={18} /><span class="navt">{navTargets ? `Navigate to ${item.location}` : 'Navigate'}</span>
      </button>
      {#if !navTargets}<p class="muted small" id="ev-nav-why">No place on this event.</p>{/if}
    </section>
  {/if}

  {#if ref}
  <fieldset>
    <legend>Whose event</legend>
    <div class="chips">
      {#each CATEGORIES as c (c.value)}
        <button type="button" class="chip cat-{c.value}" aria-pressed={selected.includes(c.value)} data-testid={`ev-cat-${c.value}`} onclick={() => toggleCategory(c.value)}>{catLabel(c.value, $labelNames)}</button>
      {/each}
    </div>
    {#if selected.length > 1}<p class="muted small" data-testid="ev-cat-combined">{selected.map((c) => catLabel(c, $labelNames)).join(' + ')}</p>{/if}
    {#if own || extraCats.length}<button type="button" class="link" onclick={() => (void shell.calendars.setEventExtras(ref.eventId, { categories: [], people: added }), setCategory(null))}>Use the calendar's colour rule again</button>{/if}
  </fieldset>

  <h3>People you added</h3>
  <div class="chips" data-testid="ev-added">
    {#each added as id (id)}
      <button type="button" class="chip" aria-label={`Remove ${nameOfId(id)}`} onclick={() => removePerson(id)}>{nameOfId(id)} <span aria-hidden="true">×</span></button>
    {/each}
    {#if !adding}<button type="button" class="chip" data-testid="ev-add-person" onclick={openAdd}>+ Add person</button>{/if}
  </div>
  {#if adding}
    <label class="small" for="ev-person">Search Contacts</label>
    <input id="ev-person" type="search" autocomplete="off" bind:value={query} bind:this={queryInput} data-testid="ev-person-search" />
    {#if found.length}
      <div class="chips" role="group" aria-label="Contacts matching your search">
        {#each found as p (p.id)}<button type="button" class="chip" onclick={() => addPerson(p.id)}>{p.displayName}</button>{/each}
      </div>
    {:else if query.trim()}<p class="muted small" role="status">No one in Contacts matches.</p>{/if}
  {/if}
  {#if manualCount > 0}
    <button type="button" class="pill wide" disabled={loggingAll} data-testid="log-meeting-all" onclick={logAll}>Log meeting for {manualCount} contacts</button>
  {/if}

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
            <span class="muted small">{r.contact ? r.email || 'In Contacts' : r.email}{r.status ? ` · ${r.status}` : ''}</span>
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
  <div class="hide-cal">
    <EyeToggle testid="hide-calendar" name={calName} hidden={calHidden} disabled={!calId} onToggle={hideCalendar} />
  </div>
  {#if !calId}<p class="muted small" id="hide-cal-why">Can't tell which calendar this is</p>{/if}
  {/if}

  <div class="actions">
    {#if ref}<button type="button" onclick={openInCalendar}>Open in Calendar</button>{/if}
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
  /* Leave on time (D03 §A.2). Every control is at least a tap target; chips wrap at large font scales. */
  .leave {
    margin-top: var(--space-3);
  }
  .leave h3 {
    margin-top: 0;
  }
  .pills,
  .inrow,
  .noticebtns {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .pill {
    min-height: var(--tap-target);
    min-width: var(--tap-target);
    padding: 0 var(--space-4);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-md);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border-control, var(--color-border));
    color: var(--color-text);
  }
  .pill[aria-pressed='true'] {
    font-weight: var(--weight-semibold);
    box-shadow: inset 0 -3px 0 var(--color-accent);
  }
  .pill.wide {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    width: 100%;
    margin-top: var(--space-2);
  }
  .pill.nav[aria-disabled='true'] {
    border-style: dashed;
    color: var(--color-text-muted);
    cursor: not-allowed;
  }
  .navt {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .minrow {
    margin-top: var(--space-2);
  }
  .minrow label {
    display: block;
    margin-bottom: var(--space-1);
    font-size: var(--font-size-sm);
  }
  .minrow input {
    width: 8rem;
    min-height: var(--tap-target);
  }
  .result {
    margin: var(--space-2) 0 0;
    font-weight: var(--weight-semibold);
  }
  .result.muted {
    font-weight: var(--weight-regular, 400);
  }
  .leave .muted {
    margin-top: var(--space-1);
  }
  .notice {
    margin-top: var(--space-2);
    padding: var(--space-3);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }
  .notice p {
    margin: 0 0 var(--space-2);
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
    display: flex;
    margin-top: var(--space-2);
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
