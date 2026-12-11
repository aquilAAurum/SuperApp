<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Shell } from '../../shell.ts';
  import type { QuickAddInput } from '../../today/service.ts';
  import { showToast } from '../store.ts';
  import { CATEGORIES, MAX_EXTRA_PEOPLE, reachPiles, shortName, withExtras, type AgendaCategory } from '../../today/agenda.ts';
  import { catLabel, labelNames } from '../../today/labels.ts';
  import { clock, parseQuickAdd, type Person } from '../../today/grammar.ts';
  import { appLink } from '../../links/links.ts';

  const { shell, day, onClose }: { shell: Shell; day: string; onClose: () => void } = $props();

  type Kind = QuickAddInput['kind'];
  const KINDS: { value: Kind; label: string }[] = [
    { value: 'event', label: 'Event' },
    { value: 'task', label: 'Task' },
    { value: 'reminder', label: 'Reminder' },
    { value: 'focus', label: 'Focus' },
  ];
  let title = $state('');
  let kind = $state<Kind>('event');
  // svelte-ignore state_referenced_locally
  let date = $state(day);
  let time = $state('');
  let duration = $state(60);
  // CA-9: more than one "whose" chip can be on (Nick + Kaylin); the first is the primary category.
  let cats = $state<AgendaCategory[]>(['you']);
  const category = $derived<AgendaCategory>(cats[0] ?? 'you');
  let fyi = $state(false);
  let busy = $state(false);
  let error = $state('');
  let input: HTMLInputElement;
  let people = $state<Person[]>([]);
  // CA-10: people added from Contacts (core_people), searched on the phone.
  let extra = $state<Person[]>([]);
  let adding = $state(false);
  let query = $state('');
  let queryInput = $state<HTMLInputElement | null>(null);
  const matches = $derived(
    query.trim().length === 0
      ? []
      : people.filter((p) => !extra.some((x) => x.id === p.id) && p.displayName.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6),
  );
  const toggleCat = (c: AgendaCategory) => {
    touched.category = true;
    cats = cats.includes(c) ? (cats.length > 1 ? cats.filter((x) => x !== c) : cats) : [...cats, c];
  };
  async function openAdd() {
    adding = true;
    await tick();
    queryInput?.focus();
  }
  function addPerson(p: Person) {
    if (extra.length < MAX_EXTRA_PEOPLE) extra = [...extra, p];
    query = '';
    queryInput?.focus();
  }
  // Fields the owner set by hand: the grammar no longer fills them (R2 S2, I-14).
  const touched = $state({ kind: false, date: false, time: false, duration: false, category: false });
  const parsed = $derived(parseQuickAdd(title, new Date(), people));
  // SA-2026-005 M5-13/M5-15 (D03 §5): calories open EatWell prefilled; nothing is logged here.
  const cal = $derived(parsed.calories);
  const eatwellBlocked = $derived(cal ? shell.linkBlocked('eatwell') : null);

  function openInEatWell() {
    if (!cal) return;
    if (eatwellBlocked) return showToast(`${eatwellBlocked}.`, 'error');
    const link = appLink('eatwell', '/add', { name: cal.description, kcal: String(cal.kcal), meal: cal.meal });
    // The sheet closes only once the shell accepted the open; on a refusal it stays, with a toast.
    if (shell.openLink(link).ok) onClose();
  }

  // Fill untouched fields from what was typed, so the form always shows what will be saved.
  $effect(() => {
    const p = parsed;
    if (!touched.kind && p.kind) kind = p.kind;
    if (!touched.date && p.day) date = p.day;
    if (!touched.time && p.timeMin !== null) time = clock(p.timeMin);
    if (!touched.duration && p.durationMin !== null) duration = p.durationMin;
    if (!touched.category && p.category) cats = [p.category];
    if (p.fyi) fyi = true;
  });

  // Context chips while the box is empty: who is waiting, lunch, a focus block.
  // svelte-ignore state_referenced_locally
  const piles = reachPiles(shell.today.items.get(), new Date());
  const waiting = [...piles.stale, ...piles.aging].slice(0, 2);
  const starters = [
    ...waiting.map((e) => {
      const name = e.item.title.replace(/^Reach out to /, '');
      return { label: `Call ${shortName(name)}`, text: `call ${name}` };
    }),
    { label: 'Lunch', text: 'Lunch noon for 30m' },
    { label: 'Focus 1 h', text: 'focus 1h' },
  ];

  onMount(() => {
    input.focus();
    void shell.quickAddPeople().then((list) => (people = list));
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    const m = /^(\d{2}):(\d{2})$/.exec(time);
    if ((kind === 'event' || kind === 'focus' || kind === 'reminder') && !m) {
      error = 'Choose a time for events, reminders and focus blocks.';
      return;
    }
    busy = true;
    try {
      const p = parsed;
      await shell.today.quickAdd({
        title: p.title || title,
        kind,
        day: date,
        timeMin: m ? Number(m[1]) * 60 + Number(m[2]) : null,
        durationMin: duration,
        category,
        commitment: fyi || cats.includes('fyi') ? 'fyi' : 'hard',
        ...(cats.length > 1 || extra.length ? { notes: withExtras('', cats.slice(1), extra.map((x) => x.id)) } : {}),
        ...(p.person ? { person: p.person.id, deepLink: `superapp://contacts/person/${p.person.id}` } : {}),
        ...(p.buffer ? { buffer: p.buffer } : {}),
      });
      showToast(`${KINDS.find((k) => k.value === kind)!.label} added.`);
      onClose();
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="scrim" role="presentation" onclick={onClose}></div>
<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="qa-h" data-testid="quick-add">
  <span class="grab" aria-hidden="true"></span>
  <h2 id="qa-h">Add to your agenda</h2>
  <form onsubmit={save}>
    <label for="qa-title">What</label>
    <input id="qa-title" bind:this={input} bind:value={title} maxlength="200" autocomplete="off" required aria-describedby="qa-hint" />
    <p id="qa-hint" class="hint">Try "Dentist tomorrow 3:30pm for 45m +15m drive" or "call Ava friday".</p>
    {#if title.trim() === ''}
      <div class="chips" role="group" aria-label="Quick starts" data-testid="qa-starters">
        {#each starters as c (c.label)}
          <button type="button" class="chip" onclick={() => ((title = c.text), input.focus())}>{c.label}</button>
        {/each}
      </div>
    {:else}
      <p class="understood" aria-live="polite" data-testid="qa-understood">
        {#if parsed.chips.length}
          {#each parsed.chips as c (c)}<span class="chip static">{c}</span>{/each}
        {/if}
      </p>
    {/if}
    {#if cal}
      <div class="cal" data-testid="qa-calories">
        <span class="chip static">EatWell · {cal.kcal} kcal{cal.meal ? ` · ${cal.meal}` : ''}</span>
        <button type="button" class="primary" aria-disabled={eatwellBlocked ? 'true' : undefined} aria-describedby={eatwellBlocked ? 'qa-cal-why' : undefined} onclick={openInEatWell}>Open in EatWell</button>
        {#if eatwellBlocked}<p id="qa-cal-why" class="hint">{eatwellBlocked}</p>{/if}
      </div>
    {/if}

    <fieldset>
      <legend>Type</legend>
      <div class="seg">
        {#each KINDS as k (k.value)}
          <label class="opt" class:on={kind === k.value}>
            <input type="radio" name="qa-kind" value={k.value} bind:group={kind} onchange={() => (touched.kind = true)} />
            {k.label}
          </label>
        {/each}
      </div>
    </fieldset>

    <div class="two">
      <div>
        <label for="qa-date">Day</label>
        <input id="qa-date" type="date" bind:value={date} required oninput={() => (touched.date = true)} />
      </div>
      <div>
        <label for="qa-time">Time{kind === 'task' ? ' (optional)' : ''}</label>
        <input id="qa-time" type="time" bind:value={time} oninput={() => (touched.time = true)} />
      </div>
    </div>

    <fieldset>
      <legend>For</legend>
      <div class="cats" role="group" aria-label="Whose item (choose one or more)">
        {#each CATEGORIES as c (c.value)}
          <button type="button" class="cat cat-{c.value}" class:on={cats.includes(c.value)} aria-pressed={cats.includes(c.value)} data-testid={`qa-cat-${c.value}`} onclick={() => toggleCat(c.value)}>
            <span class="sw" aria-hidden="true"></span>{catLabel(c.value, $labelNames)}
          </button>
        {/each}
      </div>
    </fieldset>

    <fieldset>
      <legend>People</legend>
      <div class="cats" data-testid="qa-people">
        {#each extra as x (x.id)}
          <button type="button" class="cat on" aria-label={`Remove ${x.displayName}`} onclick={() => (extra = extra.filter((y) => y.id !== x.id))}>{x.displayName} <span aria-hidden="true">×</span></button>
        {/each}
        {#if !adding}
          <button type="button" class="cat" data-testid="qa-add-person" onclick={openAdd}>+ Add person</button>
        {/if}
      </div>
      {#if adding}
        <label for="qa-person">Search Contacts</label>
        <input id="qa-person" type="search" autocomplete="off" bind:value={query} bind:this={queryInput} data-testid="qa-person-search" />
        {#if matches.length}
          <ul class="results" aria-label="Contacts matching your search">
            {#each matches as m (m.id)}<li><button type="button" class="cat" onclick={() => addPerson(m)}>{m.displayName}</button></li>{/each}
          </ul>
        {:else if query.trim()}<p class="hint" role="status">No one in Contacts matches.</p>{/if}
      {/if}
    </fieldset>
    <label class="check">
      <input type="checkbox" bind:checked={fyi} disabled={cats.includes('fyi')} />
      FYI only (not a commitment)
    </label>

    {#if kind === 'event' || kind === 'focus'}
      <label for="qa-dur">Length</label>
      <select id="qa-dur" bind:value={duration} onchange={() => (touched.duration = true)}>
        {#each [...new Set([15, 30, 45, 60, 90, 120, 180, duration])].sort((a, b) => a - b) as d (d)}<option value={d}>{d < 60 ? `${d} min` : d % 60 ? `${Math.floor(d / 60)} h ${d % 60} min` : `${d / 60} h`}</option>{/each}
      </select>
    {/if}

    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" onclick={onClose}>Cancel</button>
      <button type="submit" class:primary={!cal} disabled={busy}>{busy ? 'Saving…' : cal ? 'Add to agenda' : 'Add'}</button>
    </div>
  </form>
</div>

<style>
  .hint {
    margin: var(--space-1) 0 0;
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }
  .chips,
  .understood {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: var(--space-2) 0 0;
    min-height: 32px;
  }
  .chip {
    min-height: 40px;
    border-radius: 999px;
    padding: 0 var(--space-3);
  }
  .chip.static {
    display: inline-flex;
    align-items: center;
    min-height: 28px;
    font-size: var(--font-size-sm);
    color: var(--color-text);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-accent);
  }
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
    max-height: 90%;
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
    margin: 0 0 var(--space-3);
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
  }
  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  label,
  legend {
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
  }
  .seg {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 2px;
    margin-top: var(--space-1);
    padding: 2px;
    border-radius: var(--radius-md);
    background: var(--color-bg);
    border: 1px solid var(--color-border);
  }
  .opt {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 40px;
    border-radius: var(--radius-sm);
    font-weight: var(--weight-medium);
    color: var(--color-text-muted);
  }
  .opt.on {
    background: var(--color-accent-fill);
    color: var(--color-accent-text);
  }
  .opt input {
    position: absolute;
    opacity: 0;
    width: 1px;
    min-height: 0;
  }
  .results {
    list-style: none;
    margin: var(--space-1) 0 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
  .opt:has(input:focus-visible) {
    outline: var(--focus-ring);
    outline-offset: 2px;
  }
  .cats {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin-top: var(--space-1);
  }
  .cat {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 40px;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border-control, var(--color-border));
    border-radius: var(--radius-pill);
    font-weight: var(--weight-medium);
    color: var(--color-text);
  }
  .cat.on {
    border-color: var(--sw);
    background: color-mix(in srgb, var(--sw) var(--badge-fill), transparent);
  }
  .sw {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--sw);
  }
  .cat-you {
    --sw: var(--color-cat-you);
  }
  .cat-partner {
    --sw: var(--color-cat-partner);
  }
  .cat-kid1 {
    --sw: var(--color-cat-kid1);
  }
  .cat-kid2 {
    --sw: var(--color-cat-kid2);
  }
  .cat-family {
    --sw: var(--color-cat-family);
  }
  .cat-fyi {
    --sw: var(--color-cat-fyi);
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--tap-target);
    color: var(--color-text);
    font-weight: var(--weight-medium);
  }
  .check input {
    width: 20px;
    min-height: 20px;
    accent-color: var(--color-accent-fill);
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3);
  }
  .cal {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  .cal .hint {
    flex-basis: 100%;
  }
  .cal button[aria-disabled='true'] {
    opacity: 0.6;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  .actions .primary {
    min-width: 96px;
  }
  .error {
    color: var(--color-danger);
    margin: 0;
  }
</style>
