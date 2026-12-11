<script lang="ts">
  import { onMount } from 'svelte';
  import type { Shell } from '../../shell.ts';
  import { addDays, categoryOf, FILTERS, fmtClock, fmtDuration, isFyi, isOpen, matchesFilter, parseWhen, weekOf, ymd, type AgendaFilter } from '../../today/agenda.ts';
  import { catLabel as labelOf, labelNames } from '../../today/labels.ts';
  import Glyph from '../Glyph.svelte';

  const { shell, day, onDay, onOpenDay }: { shell: Shell; day: string; onDay: (d: string) => void; onOpenDay: (d: string) => void } = $props();
  // svelte-ignore state_referenced_locally
  const items = shell.today.items;
  // svelte-ignore state_referenced_locally
  const now = shell.today.now;
  let filter = $state<AgendaFilter>('all');

  onMount(() => shell.today.start());

  const week = $derived(weekOf($items, day, $now));
  // Fade only when the week changes after first paint.
  let animated = $state(false);
  // svelte-ignore state_referenced_locally
  let prevWeek = week[0]?.day;
  $effect.pre(() => {
    const w = week[0]?.day;
    if (w !== prevWeek) {
      animated = true;
      prevWeek = w;
    }
  });
  const today = $derived(ymd($now));
  const toDate = (d: string) => {
    const [y, m, dd] = d.split('-').map(Number) as [number, number, number];
    return new Date(y, m - 1, dd);
  };
  const label = (d: string) => toDate(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
  const short = (d: string) => toDate(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const onDay_ = (d: string) =>
    $items
      .filter((i) => !i.deleted && parseWhen(i.start)?.day === d && matchesFilter(i, filter))
      .sort((a, b) => (parseWhen(a.start)?.min ?? -1) - (parseWhen(b.start)?.min ?? -1));
  const range = $derived(`${short(week[0]!.day)} – ${short(week[6]!.day)}`);
  const totalFocus = $derived(week.reduce((s, w) => s + w.focusMinutes, 0));
  const catLabel = (c: string) => labelOf(c, $labelNames);
</script>

<header class="bar">
  <button type="button" class="nav" onclick={() => onDay(addDays(day, -7))} aria-label="Previous week"><span class="flip"><Glyph name="chevron" /></span></button>
  <div class="h">
    <h1>Week</h1>
    <p class="range num">{range}</p>
  </div>
  <button type="button" class="nav" onclick={() => onDay(addDays(day, 7))} aria-label="Next week"><Glyph name="chevron" /></button>
</header>

<div class="tools">
  <div class="filters" role="group" aria-label="Show">
    {#each FILTERS as f (f.value)}
      <button type="button" class="fchip" aria-pressed={filter === f.value} onclick={() => (filter = f.value)} data-testid={`filter-${f.value}`}>{f.label}</button>
    {/each}
  </div>
  <p class="summary" data-testid="week-focus">Focus <strong class="num">{totalFocus ? fmtDuration(totalFocus) : 'none yet'}</strong></p>
</div>

{#key week[0]?.day}
<ol class="days" class:anim={animated} data-testid="week-days">
  {#each week as w (w.day)}
    {@const list = onDay_(w.day)}
    <li class="day" class:today={w.day === today}>
      <button type="button" class="dayhead" onclick={() => onOpenDay(w.day)}>
        <span class="dl">{label(w.day)}{#if w.day === today}<span class="badge now">Today</span>{/if}<span class="visually-hidden">, show this day</span></span>
        <span class="dm num">{w.count || ''}{w.focusMinutes ? ` · ${fmtDuration(w.focusMinutes)} focus` : ''}</span>
      </button>
      {#if list.length}
        <ul class="items" data-testid="week-items">
          {#each list as i (i.id)}
            {@const when = parseWhen(i.start)}
            <li class="cat-{categoryOf(i)}" class:fyi={isFyi(i)} class:done={!isOpen(i)}>
              <span class="time num">{when?.min === null || when?.min === undefined ? 'All day' : fmtClock(when.min)}</span>
              <span class="t">{i.title}</span>
              {#if categoryOf(i) !== 'you'}<span class="cat">{catLabel(categoryOf(i))}</span>{/if}
            </li>
          {/each}
        </ul>
      {/if}
    </li>
  {/each}
</ol>
{/key}

<style>
  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    height: calc(var(--header-height) + var(--space-3));
    padding: 0 var(--space-2);
    background: var(--color-bg);
  }
  .nav {
    min-width: var(--tap-target);
    padding: 0;
    border: 0;
    background: none;
    color: var(--color-text-muted);
    display: grid;
    place-items: center;
  }
  .flip {
    display: inline-flex;
    transform: scaleX(-1);
  }
  .h {
    text-align: center;
  }
  h1 {
    margin: 0;
    font-size: var(--font-size-lg);
    font-weight: var(--weight-bold);
  }
  .range {
    margin: 0;
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
  .tools {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-4) var(--space-3);
    border-bottom: 1px solid var(--color-border);
  }
  .filters {
    display: flex;
    gap: var(--space-1);
    flex: 1;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .fchip {
    min-height: 36px;
    padding: 0 var(--space-3);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-sm);
    background: transparent;
    color: var(--color-text-muted);
  }
  .fchip[aria-pressed='true'] {
    background: var(--color-accent-fill);
    border-color: var(--color-accent-fill);
    color: var(--color-accent-text);
  }
  .summary {
    margin: 0;
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
    white-space: nowrap;
  }
  .summary strong {
    color: var(--color-domain-health);
    font-weight: var(--weight-semibold);
  }
  /* Week paging fades (opacity only, --motion-duration = 0s under reduced motion; D03 §C.4). */
  .days.anim {
    animation: week-in var(--motion-duration) var(--motion-ease) both;
  }
  @keyframes week-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  .days {
    list-style: none;
    margin: 0;
    padding: var(--space-2) var(--space-4) var(--space-6);
    display: flex;
    flex-direction: column;
  }
  .day {
    border-bottom: 1px solid var(--color-border);
    padding-bottom: var(--space-2);
  }
  .dayhead {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    text-align: left;
  }
  .dl {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-weight: var(--weight-semibold);
  }
  .badge.now {
    --hue: var(--color-accent);
  }
  .dm {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
    font-weight: 400;
  }
  .items {
    list-style: none;
    margin: 0;
    padding: 0 0 var(--space-1);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  /* Channel 1 (spec §3.1): a solid 3px category bar for hard commitments, a dashed 2px bar on a recessed fill for FYI. */
  .items li {
    display: grid;
    grid-template-columns: 3.5rem 1fr auto;
    align-items: center;
    gap: var(--space-2);
    min-height: 36px;
    padding: 0 var(--space-2);
    border-left: 3px solid var(--cat);
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
    background: var(--color-surface);
  }
  .items li.fyi {
    border-left: 2px dashed var(--cat);
    background: var(--color-bg);
  }
  .items li.fyi .t {
    color: color-mix(in srgb, var(--color-text) 75%, var(--color-bg));
  }
  .items li.done .t {
    text-decoration: line-through;
    color: var(--color-text-muted);
  }
  .time {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
  .t {
    font-size: var(--font-size-md);
    overflow: hidden;
    text-overflow: clip;
    white-space: nowrap;
  }
  .cat {
    font-size: var(--font-size-xs);
    color: var(--cat);
    font-weight: var(--weight-semibold);
  }
  .cat-you {
    --cat: var(--color-cat-you);
  }
  .cat-partner {
    --cat: var(--color-cat-partner);
  }
  .cat-kid1 {
    --cat: var(--color-cat-kid1);
  }
  .cat-kid2 {
    --cat: var(--color-cat-kid2);
  }
  .cat-family {
    --cat: var(--color-cat-family);
  }
  .cat-fyi {
    --cat: var(--color-cat-fyi);
  }
</style>
