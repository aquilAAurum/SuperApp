<script lang="ts">
  /**
   * Today v2 (ADR-012, SA-2026-010 R1 "Clean field"). A compact header and four zones, built for a
   * five-second scan: (1) Now / Free time, (2) Exceptions (People to reach, open items), (3) Agenda,
   * (4) Apps dock with live metrics. Empty zones collapse to one line.
   */
  import { onMount, tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { Shell } from '../../shell.ts';
  import type { AppStatus } from '../../host/lifecycle.ts';
  import { isLauncherApp } from '../../host/deprecated.ts';
  import {
    appOfLink,
    categoriesOf,
    categoryOf,
    peopleOf,
    upcomingMeetingMap,
    fmtClock,
    fmtDuration,
    glanceProgress,
    initialsOf,
    isFyi,
    routeOfLink,
    isOpen,
    mealSlots,
    minutesOf,
    nowNext,
    openSummary,
    parseWhen,
    planDay,
    reachPiles,
    addDays,
    weekOf,
    ymd,
    type AgendaItem,
    type Glance,
    type ReachEntry,
  } from '../../today/agenda.ts';
  import { catLabel as labelOf, labelNames } from '../../today/labels.ts';
  import { chipName, personIdOf } from '../../today/people.ts';
  import { forecastFor } from '../../today/forecast.ts';
  import { hasSevere, wxDay, WEATHER_LINK, type WxMarker } from '../../today/weather-events.ts';
  import { describeTimes, fmtDuration as fmtMin, formatDriveVerdict, formatLeaveLine, leaveSpoken, totalMinutes } from '../../today/leave.ts';
  import { canLeave, leaveStoreKey, startMsOf } from '../../today/leave-item.ts';
  import { daySwipe, swipeResolve } from '../swipe.ts';
  import { suggestBlocks, type Suggestion } from '../../today/suggest.ts';
  import { showToast } from '../store.ts';
  import Glyph from '../Glyph.svelte';

  const {
    shell,
    day,
    onDay,
    onOpen,
    onNavigate,
    onQuickAdd,
  }: {
    shell: Shell;
    day: string;
    onDay: (d: string) => void;
    onOpen: (appId: string, route?: string) => void;
    onNavigate: (v: 'sync' | 'inbox') => void;
    onQuickAdd: () => void;
  } = $props();

  // `shell` is a constant composition root and is never reassigned.
  // svelte-ignore state_referenced_locally
  const inboxUnread = shell.inboxUnread;
  // svelte-ignore state_referenced_locally
  const disabledApps = shell.disabledApps;
  // svelte-ignore state_referenced_locally
  const items = shell.today.items;
  // svelte-ignore state_referenced_locally
  const glances = shell.today.glances;
  // svelte-ignore state_referenced_locally
  const health = shell.today.health;
  // svelte-ignore state_referenced_locally
  const now = shell.today.now;
  // svelte-ignore state_referenced_locally
  const dismissed = shell.today.dismissed;
  // svelte-ignore state_referenced_locally
  const forecast = shell.today.forecast;
  // svelte-ignore state_referenced_locally
  const wxAlerts = shell.today.wxAlerts;
  // svelte-ignore state_referenced_locally
  const wxPrefs = shell.today.wxPrefs;
  // svelte-ignore state_referenced_locally
  const leaveTimes = shell.leaveTimes;
  // svelte-ignore state_referenced_locally
  const syncState = shell.sync.status;
  // svelte-ignore state_referenced_locally
  const shellState = shell.state;
  let statuses = $state<readonly AppStatus[]>([]);
  let showStale = $state(false);
  /** Cards shown per pile; the rest are behind "+N more" (a vault import can make hundreds due at once). */
  const PILE_CAP = 12;

  onMount(() => {
    // R3 S2: Today may be painted from the snapshot before boot finishes; go live once it has.
    let stop: (() => void) | null = null;
    const offLive = shell.live.subscribe((live) => {
      if (!live || stop) return;
      void shell.refreshReachability();
      stop = shell.today.start();
    });
    const off = shell.statuses((s) => (statuses = s));
    // Leave on time: drive times are phone-local; read them with Today. Alert sync and pruning follow in the shell.
    void shell.loadLeave();
    return () => {
      offLive();
      stop?.();
      off();
    };
  });

  // Andon rule (spec §6.1): the sync indicator shows only when something needs attention.
  const syncHealthy = $derived($syncState.label === 'Synced' || $syncState.label === 'Pending');
  const syncLabel = $derived($syncState.label === 'Pending' ? `Pending (${$syncState.queued})` : $syncState.label);
  // CA-3: meal slots exist only while EatWell is installed and on, and only for today (its glances are today's).
  const mealsOn = $derived(day === ymd($now) && shell.bundles.has('eatwell') && !$disabledApps.includes('eatwell'));
  const driveFor = (i: AgendaItem) => (canLeave(i) ? ($leaveTimes[leaveStoreKey(i)] ?? null) : null);
  const plan = $derived(planDay($items, day, $now, { driveFor, meals: mealsOn ? mealSlots($glances, day) : null }));
  const nn = $derived(nowNext(plan, $now));
  const week = $derived(weekOf($items, day, $now));
  // CA-17..CA-20: weather markers and the Severe banner. Non-blocking: `plan` and `nn` never see them.
  const wx = $derived(wxDay(day, $forecast, $wxAlerts, $wxPrefs, $now));
  const severeDays = $derived($wxPrefs.severeWeather ? week.filter((w) => hasSevere(w.day, $wxAlerts, $now.getTime())).map((w) => w.day) : []);
  type Row = (typeof plan.timeline)[number] | { type: 'wx'; marker: WxMarker };
  const rowStart = (e: (typeof plan.timeline)[number]) => (e.type === 'now' ? e.min : e.startMin);
  /** The timeline with weather markers inserted chronologically (ties: after events, before meals). */
  const rows = $derived.by((): Row[] => {
    const out: Row[] = [...plan.timeline];
    for (const marker of wx.timed) {
      const at = out.findIndex((e) => e.type !== 'wx' && (rowStart(e) > marker.startMin! || (rowStart(e) === marker.startMin && e.type === 'meal')));
      out.splice(at < 0 ? out.length : at, 0, { type: 'wx', marker });
    }
    return out;
  });
  const wxPast = (m: WxMarker) => plan.isToday && m.startMin !== null && m.startMin < minutesOf($now);
  const today = $derived(ymd($now));
  // CA-14c: contacts on non-declined events (matched on the phone, in memory only) → their next upcoming meeting.
  let attendeeIds = $state<Record<string, string[]>>({});
  $effect(() => {
    const list = $items;
    const t = Date.now();
    void shell
      .meetingPeople(list, t - 3 * 86_400_000, t + 30 * 86_400_000)
      .then((r) => {
        attendeeIds = r;
        void shell.runMeetingLog(); // CA-12: finished meetings are logged once, idempotently
      })
      .catch(() => undefined);
  });
  const scheduled = $derived(upcomingMeetingMap($items, (i) => attendeeIds[i.id] ?? peopleOf(i), $now.getTime()));
  const piles = $derived(reachPiles($items, $now, 7, scheduled));
  const dueCount = $derived(piles.aging.length + piles.stale.length);
  const open = $derived(openSummary(plan));
  // ADR-012 #5: local suggestions, never synced; Accept makes a normal item, Dismiss hides it today.
  const suggestions = $derived(suggestBlocks(plan, piles, $glances, $now, $dismissed));

  async function dismiss(sg: Suggestion) {
    const undoKeys = sg.key.startsWith('reach:') ? [sg.key, 'reach:*'] : [sg.key];
    await shell.today.dismissSuggestion(sg.key);
    showToast(`Dismissed ${sg.title} for today.`, 'info', 5000, { label: 'Undo', run: () => void shell.today.undismissSuggestion(undoKeys).catch(() => undefined) });
  }

  async function accept(sg: Suggestion) {
    try {
      await shell.today.acceptSuggestion(sg);
      showToast(`${sg.title} added at ${fmtClock(sg.startMin)}.`);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  }
  const hasTimed = $derived(plan.timeline.some((e) => e.type === 'item'));

  const toDate = (d: string) => {
    const [y, m, dd] = d.split('-').map(Number) as [number, number, number];
    return new Date(y, m - 1, dd);
  };
  const dateShort = (d: string) => toDate(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const dateLong = (d: string) => toDate(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const weekdayShort = (d: string) => toDate(d).toLocaleDateString(undefined, { weekday: 'narrow' });
  const dayNum = (d: string) => Number(d.slice(8));

  const apps = $derived(
    statuses
      .filter((s) => isLauncherApp(s.appId) && !$disabledApps.includes(s.appId)) // turned off in App manager: hidden (M5-23)
      .map((s) => ({ status: s, bundle: shell.bundles.get(s.appId) }))
      .filter((x) => x.bundle)
      .sort((a, b) => a.bundle!.manifest.name.localeCompare(b.bundle!.manifest.name)),
  );
  // D03 §C.5: the owner's own names; reads `$labelNames` so a rename re-renders every row.
  const catLabel = (c: string) => labelOf(c, $labelNames);
  const sourceName = (app: string) => (app === 'shell' ? 'You' : app === 'calendar' ? 'Calendar' : (shell.bundles.get(app)?.manifest.name ?? app));
  // Reach-outs shown in People to reach are not repeated elsewhere.
  const reachIds = $derived(new Set([...piles.aging, ...piles.stale].map((e) => e.item.id)));
  const attention = $derived(plan.overdue.filter((i) => !reachIds.has(i.id)));
  const allDay = $derived(plan.allDay.filter((i) => !reachIds.has(i.id)));
  const checkable = (i: AgendaItem) => i.source_app === 'shell' && (i.kind === 'task' || i.kind === 'reminder');
  const daysLate = (i: AgendaItem) => {
    const s = parseWhen(i.start);
    return s ? Math.max(0, Math.round((Date.parse(today) - Date.parse(s.day)) / 86400000)) : 0;
  };

  /** Domain hue per source app (spec §3); unknown apps use the accent. */
  const domainOf = (app: string) => (app === 'contacts' ? 'contacts' : app === 'eatwell' ? 'health' : app === 'weather' || app === 'news' || app === 'aerie' ? 'news' : 'accent');
  // Meal-slot glances (key `meal:<id>`) feed the agenda, not the app tiles.
  const tileGlances = $derived($glances.filter((g) => !g.key.startsWith('meal:')));
  const glanceFor = (app: string): Glance | undefined => tileGlances.find((g) => g.app_id === app);
  /** The route inside the app that its own glance links to (Aerie's town alert); '/' otherwise. T-75: own app only. */
  const glanceRoute = (app: string): string => {
    const g = glanceFor(app);
    return g?.deep_link && appOfLink(g.deep_link) === app ? routeOfLink(g.deep_link) : '/';
  };

  /** One live metric per app tile (spec §4.6). */
  function metric(appId: string): { text: string; alert: boolean; testid?: string; progress?: number | null; detail?: string | null } {
    if (appId === 'contacts') return dueCount > 0 ? { text: `${dueCount} due`, alert: true } : { text: 'All current', alert: false };
    const g = glanceFor(appId);
    if (!g) return { text: 'Open', alert: false };
    const value = g.value ?? null;
    if (appId === 'eatwell' && value !== null && g.target) {
      const left = Math.round(g.target - value);
      return { text: left >= 0 ? `${left.toLocaleString()} ${g.unit ?? ''} left`.trim() : `${(-left).toLocaleString()} ${g.unit ?? ''} over`.trim(), alert: left < 0, testid: `glance-${g.app_id}-${g.key}`, progress: glanceProgress(g), detail: g.detail };
    }
    return { text: value === null ? g.title : `${value.toLocaleString()}${g.unit ? ` ${g.unit}` : ''}`, alert: false, testid: `glance-${g.app_id}-${g.key}`, progress: glanceProgress(g), detail: g.detail };
  }
  // Glances from apps that are not installed here (e.g. Weather, News published by the server) still get a tile.
  const orphanGlances = $derived(tileGlances.filter((g) => g.app_id !== 'news' && !apps.some((a) => a.status.appId === g.app_id)));
  // Local news (ADR-014): headline glances from the mini PC; links open in the browser (T-44).
  const news = $derived($glances.filter((g) => g.app_id === 'news').sort((a, b) => a.key.localeCompare(b.key)));
  async function openHeadline(g: Glance) {
    if (!g.link || !(await shell.handOff(g.link))) showToast('Could not open that story.', 'error');
  }

  /** A reach-out opens the contact sheet (log touch, message) instead of the Contacts app (ADR-012 #3). */
  function reach(e: ReachEntry) {
    const personId = personIdOf(e.item);
    if (!personId) return activate(e.item);
    const name = e.item.title.replace(/^Reach out to /, '');
    const status = e.neverTouched ? 'No touch logged yet' : e.daysOverdue === 0 ? 'Due today' : `${e.daysOverdue} day${e.daysOverdue === 1 ? '' : 's'} overdue`;
    const up = scheduled.get(personId);
    shell.contactSheet.set({ personId, name, status, ...(up ? { scheduledMs: up.startMs } : {}) });
  }

  function activate(i: AgendaItem) {
    if (i.source_app === 'calendar') {
      shell.eventSheet.set(i); // R3 S1.1: whose event, who's invited, open in Calendar
      return;
    }
    // T-75: an app's item opens that app only, on its link if the link is its own. Items the shell
    // wrote for the owner (quick add "call Ava") may link to another app.
    const linked = appOfLink(i.deep_link);
    const app = i.source_app === 'shell' ? linked : i.source_app;
    if (!app) {
      if (canLeave(i)) shell.eventSheet.set(i); // a timed Supra event with no app behind it: the sheet sets its drive time
      return;
    }
    if (!shell.bundles.has(app)) return showToast(`${sourceName(app)} is not installed on this phone.`, 'error');
    shell.openLink(linked === app && i.deep_link ? i.deep_link : `superapp://${app}/`);
  }

  async function toggle(i: AgendaItem) {
    const t0 = performance.now();
    await shell.today.toggleDone(i);
    shell.markWriteFrame(t0);
  }

  /** Swipe right on an open task or reminder of your own: done, with Undo (spec §6.2). */
  async function resolveBySwipe(i: AgendaItem) {
    if (!checkable(i) || !isOpen(i)) return;
    const t0 = performance.now();
    await shell.today.toggleDone(i);
    shell.markWriteFrame(t0);
    showToast(`Done: ${i.title}`, 'info', 6000, { label: 'Undo', run: () => void shell.today.toggleDone({ ...i, status: 'done' }) });
  }
  const swipeOpts = (i: AgendaItem) => ({ enabled: checkable(i) && isOpen(i), onResolve: () => void resolveBySwipe(i), onArm: () => shell.tick() });

  async function focus(lengthMin?: number) {
    if (!nn.focusWindow) return;
    const end = lengthMin ? Math.min(nn.focusWindow.endMin, nn.focusWindow.startMin + lengthMin) : nn.focusWindow.endMin;
    await shell.today.startFocus(nn.focusWindow.startMin, end);
    showToast(`Focus until ${fmtClock(end)}. Protected on your agenda.`);
  }

  // Week paging: arrows, or a horizontal swipe on the strip (spec: move to additional days).
  let swipeX = 0;
  let swipeY = 0;
  const swipeStart = (e: PointerEvent) => {
    swipeX = e.clientX;
    swipeY = e.clientY;
  };
  const swipeEnd = (e: PointerEvent) => {
    const dx = e.clientX - swipeX;
    if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(e.clientY - swipeY)) onDay(addDays(day, dx < 0 ? 7 : -7));
  };

  // CA-4 (D03 §A.3): a day change slides the day card in from the direction of travel (180 ms, transform
  // only); a week change fades the strip. Both durations are 0s under reduced motion.
  let dir = $state(0);
  let animated = $state(false);
  let announce = $state('');
  // svelte-ignore state_referenced_locally
  let prevDay = day;
  $effect.pre(() => {
    if (day === prevDay) return;
    dir = day > prevDay ? 1 : -1;
    animated = true;
    prevDay = day;
    const n = untrack(() => week.find((w) => w.day === day)?.count ?? 0);
    announce = `${dateLong(day)}, ${n} item${n === 1 ? '' : 's'}`;
  });

  /** Week strip keys: Left/Right change the day, Alt+Left/Right or PageUp/PageDown the week. Tab is untouched. */
  async function weekKeys(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    const paging = e.key === 'PageUp' || e.key === 'PageDown' || ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.altKey);
    const stepping = (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey;
    if (!paging && !stepping) return;
    e.preventDefault();
    const sign = e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 1;
    const next = addDays(day, paging ? sign * 7 : sign);
    onDay(next);
    await tick();
    document.querySelector<HTMLElement>(`.week [data-day="${next}"]`)?.focus();
  }

  /**
   * D03 §C.2.2: the chip shows the first of `First Last`, `First L.`, `F. Last`, `F. L.` that fits the
   * rendered chip (scrollWidth <= clientWidth), else `First L.` with an ellipsis. Text only (textContent).
   */
  function fitName(node: HTMLElement, full: string) {
    let name = full;
    const fit = () => {
      // Hidden (collapsed Stale) chips have no width yet: show the full name until they are measured.
      if (node.clientWidth === 0) {
        node.textContent = name;
        return;
      }
      node.textContent = chipName(name, (c) => {
        node.textContent = c;
        return node.scrollWidth <= node.clientWidth;
      });
    };
    fit();
    window.addEventListener('resize', fit);
    void document.fonts?.ready.then(fit);
    // Expanding Stale (or any layout change) re-fits; fit() only rewrites the text, so it cannot loop on width.
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
    ro?.observe(node);
    return {
      update(next: string) {
        name = next;
        fit();
      },
      destroy() {
        window.removeEventListener('resize', fit);
        ro?.disconnect();
      },
    };
  }
  const nameOf = (e: ReachEntry) => e.item.title.replace(/^Reach out to /, '');

  // S2: weather per timed row, matched on the phone only (T-54, T-59). Empty until the forecast has loaded.
  // Leave on time (D03 §A.1): the line shows only for a timed item with drive/prep time whose start is still ahead.
  // `$now` is the store Today already ticks every 30 s and stops with the page, so no timer is added here.
  const leaveMinOf = (i: AgendaItem) => (canLeave(i) ? (totalMinutes($leaveTimes[leaveStoreKey(i)] ?? { driveMin: 0, prepMin: 0 }) ?? 0) : 0);
  function leaveOf(i: AgendaItem): { line: string; spoken: string; now: boolean } | null {
    const t = canLeave(i) ? $leaveTimes[leaveStoreKey(i)] : undefined;
    const startMs = startMsOf(i);
    if (!t || startMs === null) return null;
    const line = formatLeaveLine({ startMs }, t, $now.getTime());
    return line ? { line, spoken: leaveSpoken({ startMs }, t, $now.getTime())!, now: line.startsWith('Leave now') } : null;
  }
  const wxOf = (i: AgendaItem) => forecastFor(i, $forecast, $items, $now, leaveMinOf(i));

  // S2b #5: who an event involves. Attendees are read from the phone when the row renders and held in
  // memory only, never stored, synced or logged (T-54). Rows that cannot resolve anyone show nothing.
  let people = $state<Record<string, { name: string; count: number }>>({});
  const asked = new SvelteSet<string>();
  $effect(() => {
    const rows = plan.timeline.flatMap((e) => (e.type === 'item' ? [e.item] : [])).filter((i) => !asked.has(i.id)).slice(0, 25);
    if (rows.length === 0) return;
    for (const i of rows) asked.add(i.id);
    void (async () => {
      const own = (shell.state.get().user?.email ?? '').toLowerCase();
      const directory = rows.some((i) => i.source_app !== 'calendar' && personIdOf(i)) ? await shell.quickAddPeople().catch(() => []) : [];
      const found: Record<string, { name: string; count: number }> = {};
      for (const i of rows) {
        if (i.source_app === 'calendar') {
          const others = (await shell.calendars.attendees(i)).filter((a) => !own || a.email.toLowerCase() !== own);
          if (others.length) found[i.id] = { name: others.length === 1 ? others[0]!.name || others[0]!.email : '', count: others.length };
        } else {
          const pid = personIdOf(i);
          if (pid) found[i.id] = { name: directory.find((p) => p.id === pid)?.displayName ?? '', count: 1 };
        }
      }
      if (Object.keys(found).length) people = { ...people, ...found };
    })();
  });
  const withText = (p: { name: string; count: number }) => (p.count === 1 && p.name ? p.name : String(p.count));
  const withSpoken = (p: { name: string; count: number }) => (p.count === 1 && p.name ? `With ${p.name}.` : `With ${p.count} ${p.count === 1 ? 'person' : 'people'}.`);

  // CA-1: the Drive segment's words. Title is clipped at 36 characters; the accessible name has the whole title.
  type DriveEntry = Extract<(typeof plan.timeline)[number], { type: 'drive' }>;
  const clip = (s: string, n = 36) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
  const driveWhat = (e: DriveEntry) => (e.prepMin > 0 ? 'Get ready + drive to' : 'Drive to');
  const driveRange = (e: DriveEntry) => `${fmtClock(e.startMin)} – ${fmtClock(e.endMin)}`;
  const driveLength = (e: DriveEntry) => (e.prepMin > 0 ? describeTimes(e) : fmtMin(e.driveMin));
  const driveNow = (e: DriveEntry) => plan.isToday && minutesOf($now) >= e.startMin;
  const driveSpoken = (e: DriveEntry) => `${driveWhat(e)} ${e.item.title}, ${fmtClock(e.startMin)} to ${fmtClock(e.endMin)}, ${e.driveMin + e.prepMin} minutes, fixed estimate.${e.overlaps ? ` Overlaps ${e.overlaps}.` : ''} Opens event.`;

  // CA-3: a meal slot's text, accessible name and target (planned → plan, logged → EatWell, else add).
  type MealEntry = Extract<(typeof plan.timeline)[number], { type: 'meal' }>;
  const mealSpoken = (e: MealEntry) =>
    e.slot.state === 'planned'
      ? `${e.label} at ${fmtClock(e.startMin)}, planned: ${e.slot.name}. Opens EatWell.`
      : e.slot.state === 'logged'
        ? `${e.label} at ${fmtClock(e.startMin)}, logged: ${e.slot.name}.`
        : `${e.label} at ${fmtClock(e.startMin)}. Log or plan. Opens EatWell.`;
  const mealLink = (e: MealEntry) => (e.slot.state === 'planned' ? `superapp://eatwell/add?meal=${e.meal}` : e.slot.state === 'logged' ? 'superapp://eatwell/' : `superapp://eatwell/add?meal=${e.meal}`);

  const until = (min: number) => fmtDuration(Math.max(0, min - minutesOf($now)));
  const windowLen = $derived(nn.focusWindow ? nn.focusWindow.endMin - nn.focusWindow.startMin : 0);
  const personLabel = (e: ReachEntry) => {
    const name = e.item.title.replace(/^Reach out to /, '');
    const when = e.neverTouched ? 'no touch logged yet' : e.daysOverdue === 0 ? 'due today' : `${e.daysOverdue} day${e.daysOverdue === 1 ? '' : 's'} overdue`;
    return `Reach out to ${name}, ${when}`;
  };
</script>

{#snippet wxRow(m: WxMarker)}
  <li class="wx-marker" class:past={wxPast(m)} data-kind={m.kind} data-testid={`wx-marker-${m.kind}`}>
    {#if m.startMin !== null}<time class="time num">{fmtClock(m.startMin)}</time>{:else}<span class="time num" aria-hidden="true"></span>{/if}
    <button type="button" class="wxbody" aria-label={m.spoken} onclick={() => shell.openLink(WEATHER_LINK)}>
      <Glyph name={m.glyph} size={24} />
      <span class="wxtext" aria-hidden="true">{m.text}</span>
    </button>
  </li>
{/snippet}

{#snippet mealRow(e: MealEntry)}
  <li class="meal" data-state={e.slot.state} data-meal={e.meal} data-testid={`meal-${e.meal}`}>
    <time class="time num">{fmtClock(e.startMin)}</time>
    <button type="button" class="mbody" onclick={() => shell.openLink(mealLink(e))}>
      {#if e.slot.state === 'logged'}<span class="ok" aria-hidden="true"><Glyph name="check" size={16} /></span>{:else}<Glyph name="meal" size={16} />{/if}
      <!-- WCAG 2.5.3: visible text is part of the accessible name; extra context is visually hidden. -->
      <span class="mtext">{#if e.slot.state === 'logged'}{e.label} ✓ <span class="mname">{e.slot.name}</span>{:else if e.slot.state === 'planned'}{e.label} · <span class="mname">{e.slot.name}</span>{:else}{e.label} · Log or plan{/if}</span><span class="visually-hidden">, {mealSpoken(e)}</span>
    </button>
  </li>
{/snippet}

<header class="top">
  <h1 class="title"><span class="visually-hidden">~Supra~, </span><time datetime={day}>{dateShort(day)}</time></h1>
  {#if day !== today}
    <button type="button" class="today-btn" onclick={() => onDay(today)}>Today</button>
  {/if}
  {#if $inboxUnread > 0}
    <!-- SA-2026-005 D03: shown only while something is unread. -->
    <button type="button" class="inbox-btn" data-nav="inbox" data-testid="today-inbox" onclick={() => onNavigate('inbox')} aria-label={`Inbox, ${$inboxUnread} unread`}><Glyph name="inbox" size={18} /><span aria-hidden="true">{$inboxUnread}</span></button>
  {/if}
  <button type="button" class="andon" hidden={syncHealthy} data-testid="sync-status" data-state={$syncState.label} onclick={() => onNavigate('sync')} aria-label={`Sync status: ${syncLabel}. ${$syncState.detail} Open Sync centre.`}>
    <span class="dot" aria-hidden="true"></span>{syncLabel}
  </button>
</header>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<nav class="week" aria-label="Week" onkeydown={weekKeys}>
  <button type="button" class="wnav" onclick={() => onDay(addDays(day, -7))} aria-label="Previous week"><span class="flip"><Glyph name="chevron" size={18} /></span></button>
  {#key week[0]?.day}
  <ol class="wfade" class:anim={animated} onpointerdown={swipeStart} onpointerup={swipeEnd}>
    {#each week as w (w.day)}
      <li>
        <button type="button" class="wday" class:today={w.isToday} aria-pressed={w.day === day} data-day={w.day} onclick={() => onDay(w.day)}>
          <span class="wd" aria-hidden="true">{weekdayShort(w.day)}</span>
          <span class="dn num" aria-hidden="true">{dayNum(w.day)}</span>
          <span class="visually-hidden">{dateLong(w.day)}, {w.count} item{w.count === 1 ? '' : 's'}{severeDays.includes(w.day) ? ', severe weather alert' : ''}</span>
          {#if severeDays.includes(w.day)}<span class="wxdot" data-testid="week-severe" aria-hidden="true"><Glyph name="storm-warning" size={12} /></span>{/if}
          <span class="dots" aria-hidden="true">{#each Array(Math.min(w.count, 3)) as _, k (k)}<i></i>{/each}</span>
        </button>
      </li>
    {/each}
  </ol>
  {/key}
  <button type="button" class="wnav" onclick={() => onDay(addDays(day, 7))} aria-label="Next week"><Glyph name="chevron" size={18} /></button>
</nav>
<p class="visually-hidden" role="status" aria-live="polite" data-testid="day-live">{announce}</p>

<div class="zones" use:daySwipe={{ onStep: (s) => onDay(addDays(day, s)) }}>
 {#key day}
 <div class="dayfade" class:anim={animated} style:--dir={dir} data-dir={dir === 0 ? undefined : dir > 0 ? 'forward' : 'back'} data-testid="day-fade">
  {#if $shellState.safeMode}
    <p class="banner" role="status">Safe mode is on. All subapps are disabled. Turn it off in Settings.</p>
  {/if}

  {#if wx.banner}
    <!-- CA-18: not a live region and not dismissable; it is information, not a notification. -->
    <button type="button" class="wx-banner" role="link" data-testid="wx-banner" onclick={() => shell.openLink(WEATHER_LINK)}>
      <!-- WCAG 2.5.3: the visible text is the accessible name; extra context is visually hidden. -->
      <span class="wxb-glyph" aria-hidden="true"><Glyph name="storm-warning" size={24} /></span>
      <span class="wxb-text">
        <span class="wxb-title">{wx.banner.title}</span>
        <span class="wxb-line">{wx.banner.line}</span>
      </span>
      {#if wx.banner.more}<span class="wxb-more">{wx.banner.more}</span>{/if}
      <span class="visually-hidden">. Opens Weather.</span>
    </button>
  {/if}

  <!-- Zone 1: Now / Free time -->
  <section class="card now" aria-labelledby="now-h" data-testid="now-card">
    <h2 id="now-h" class="visually-hidden">Now and next</h2>
    {#if plan.isToday && nn.current}
      <p class="eyebrow accent">Now</p>
      <p class="hero">{nn.current.item.title}</p>
      <p class="sub">Until <time class="num">{fmtClock(nn.current.endMin)}</time> · <span class="num">{until(nn.current.endMin)}</span> left</p>
    {:else if plan.isToday && nn.focusWindow}
      <p class="eyebrow health">Free time</p>
      <p class="hero num">{fmtDuration(windowLen)} <span class="hero-sub">until {fmtClock(nn.focusWindow.endMin)}</span></p>
      <div class="actions">
        <button type="button" class="primary" onclick={() => focus()} data-testid="start-focus">Protect it as focus time</button>
        {#if windowLen > 150}
          <button type="button" class="ghost" onclick={() => focus(120)} data-testid="focus-2h">Block 2 h</button>
        {/if}
      </div>
    {:else if plan.isToday}
      <p class="eyebrow">Today</p>
      <p class="hero">{hasTimed ? 'Nothing else timed today' : 'Your day is open'}</p>
    {:else}
      <p class="eyebrow">{dateLong(day)}</p>
      <p class="hero num">{plan.timeline.filter((e) => e.type === 'item').length + plan.allDay.length} items · {fmtDuration(plan.freeMinutes)} free</p>
    {/if}
    {#if nn.next && plan.isToday}
      <p class="next">Next: <strong>{nn.next.item.title}</strong> at <time class="num">{fmtClock(nn.next.startMin)}</time> <span class="muted num">({until(nn.next.startMin)})</span></p>
    {/if}
  </section>

  <!-- Zone 2: Agenda (P23-U1: before People to reach) -->
  <section class="zone" aria-labelledby="agenda-h">
    <div class="zhead">
      <h2 id="agenda-h">Agenda</h2>
      <button type="button" class="link" onclick={onQuickAdd}>Add</button>
    </div>
    {#if allDay.length}
      <ul class="chips" aria-label="All day">
        {#each allDay as i (i.id)}
          <li>
            <button type="button" class="chip kind-{i.kind}" class:done={!isOpen(i)} onclick={() => (checkable(i) ? toggle(i) : activate(i))}>
              <span class="t">{i.title}</span><span class="src">{sourceName(i.source_app)}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    {#if wx.allDay.length}
      <ul class="wx-allday" aria-label="Today's sky and weather">
        {#each wx.allDay as m (m.key)}{@render wxRow(m)}{/each}
      </ul>
    {/if}
    {#if suggestions.length}
      <ul class="suggest" aria-label="Suggested" data-testid="suggestions">
        {#each suggestions as sg (sg.key)}
          <li class="sg swipeable" use:swipeResolve={{ enabled: true, onResolve: () => void dismiss(sg), onArm: () => shell.tick() }} data-testid={`suggest-${sg.key}`}>
            <time class="time num">{fmtClock(sg.startMin)}</time>
            <div class="sgbody">
              <span class="t">{sg.title}</span>
              <span class="meta">Suggested · {sg.reason}</span>
            </div>
            <button type="button" class="sgadd" onclick={() => accept(sg)} aria-label={`Add ${sg.title} at ${fmtClock(sg.startMin)}`}>Add</button>
            <button type="button" class="link" onclick={() => void dismiss(sg)} aria-label={`Not today: ${sg.title}`}>Not today</button>
          </li>
        {/each}
      </ul>
    {/if}
    <ol class="timeline" data-testid="timeline">
      {#if hasTimed}
        {#each rows as e, k (k)}
          {#if e.type === 'wx'}
            {@render wxRow(e.marker)}
          {:else if e.type === 'now'}
            <li class="nowline" aria-label={`Now, ${fmtClock(e.min)}`}><time class="num">{fmtClock(e.min)}</time><span class="needle" aria-hidden="true"></span></li>
          {:else if e.type === 'free'}
            <li class="free"><span class="freebar num">Free · {fmtDuration(e.endMin - e.startMin)}</span></li>
          {:else if e.type === 'drive'}
            <li class="drive" data-testid={`drive-${e.item.id}`}>
              <time class="time num">{fmtClock(e.startMin)}</time>
              <span class="dbar" aria-hidden="true"></span>
              <button type="button" class="dbody" onclick={() => shell.eventSheet.set(e.item)}>
                <!-- WCAG 2.5.3: visible text is part of the accessible name; extra context is visually hidden. -->
                <span class="dtitle"><Glyph name="drive" size={16} /><span class="t">{clip(`${driveWhat(e)} ${e.item.title}`)}</span><span class="visually-hidden">, {driveSpoken(e)}</span></span>
                <span class="meta num" aria-hidden="true">{#if driveNow(e)}<strong>Leave now</strong> · until {fmtClock(e.endMin)}{:else}{driveRange(e)} · {driveLength(e)} (fixed){/if}</span>
                {#if e.overlaps}<span class="doverlap" aria-hidden="true"><Glyph name="warning" size={14} /> Overlaps {e.overlaps}</span>{/if}
              </button>
            </li>
          {:else if e.type === 'meal'}
            {@render mealRow(e)}
          {:else}
            {@const wx = wxOf(e.item)}
            {@const who = people[e.item.id]}
            {@const lv = leaveOf(e.item)}
            {@const verdict = lv && wx?.warn && wx.verdict ? formatDriveVerdict(wx.verdict) : null}
            <li class="item cat-{categoryOf(e.item)}" class:fyi={isFyi(e.item)} class:done={!isOpen(e.item)} class:swipeable={checkable(e.item)} use:swipeResolve={swipeOpts(e.item)} data-testid={`agenda-${e.item.id}`}>
              <time class="time num">{fmtClock(e.startMin)}</time>
              <span class="bar" aria-hidden="true"></span>
              <div class="body">
                {#if checkable(e.item)}
                  <input type="checkbox" id={`done-${e.item.id}`} checked={!isOpen(e.item)} onchange={() => toggle(e.item)} aria-label={`Done: ${e.item.title}`} />
                {/if}
                <button type="button" class="ititle" onclick={() => activate(e.item)}>
                  <span class="t">{e.item.title}</span>
                  <span class="meta num">
                    {e.endMin > e.startMin ? `${fmtClock(e.startMin)}–${fmtClock(e.endMin)}` : fmtClock(e.startMin)} ·
                    {#if categoryOf(e.item) === 'you' && categoriesOf(e.item).length === 1}{sourceName(e.item.source_app)}{:else}<i class="cdot" aria-hidden="true"></i><span data-testid="cat-badges">{categoriesOf(e.item).map(catLabel).join(' + ')}</span>{/if}
                    {#if who}<span class="ppl" data-testid="people-indicator">· <Glyph name="user" size={14} /> {withText(who)}</span>{/if}
                  </span>
                  {#if lv}
                    <span class="leave num" data-testid="leave-line" aria-hidden="true"><Glyph name="drive" size={14} /><span class="lt" class:now={lv.now}>{lv.line}</span></span>
                  {/if}
                  {#if wx}
                    <span class="wx num" class:warn={wx.warn} data-testid="wx-line" aria-hidden="true"><Glyph name={wx.glyph} size={16} /><span class="wxt">{verdict ?? wx.text}</span></span>
                  {/if}
                  {#if who || wx || lv}<span class="visually-hidden">. {who ? withSpoken(who) : ''} {lv ? lv.spoken : ''} {wx ? (verdict ? `Drive warning: ${verdict.replace(': ', ', ')}.` : wx.a11y) : ''}</span>{/if}
                </button>
              </div>
            </li>
          {/if}
        {/each}
      {:else if open}
        <li class="free open" data-testid="open-summary"><span class="freebar num">{fmtClock(open.startMin)}–{fmtClock(open.endMin)} · {fmtDuration(open.minutes)} open</span></li>
      {/if}
      {#if !hasTimed}
        {#each rows as e, k (k)}
          {#if e.type === 'meal'}{@render mealRow(e)}{:else if e.type === 'wx'}{@render wxRow(e.marker)}{/if}
        {/each}
      {/if}
    </ol>
  </section>

  <!-- Zone 3: Exceptions (after the agenda, P23-U1) -->
  {#if plan.isToday}
    <section class="zone" aria-labelledby="reach-h" data-testid="reach">
      {#if dueCount > 0}
        <div class="zhead">
          <h2 id="reach-h">People to reach</h2>
          <span class="badge contacts" data-testid="reach-count"><span class="num">{dueCount}</span> overdue</span>
        </div>
        {#if piles.aging.length}
          <ul class="strip" aria-label="Aging" data-testid="reach-aging">
            {#each piles.aging.slice(0, PILE_CAP) as e (e.item.id)}
              <li>
                <button type="button" class="person" class:fresh={e.neverTouched} title={nameOf(e)} onclick={() => reach(e)}>
                  <span class="avatar" aria-hidden="true">{initialsOf(e.item.title)}</span>
                  <span class="pname" use:fitName={nameOf(e)} data-testid="pname"></span><span class="visually-hidden">: {personLabel(e)}</span>
                </button>
              </li>
            {/each}
            {#if piles.aging.length > PILE_CAP}
              <li>
                <button type="button" class="person more" onclick={() => onOpen('contacts')} data-testid="aging-more">
                  <span class="avatar" aria-hidden="true">+</span>
                  <span class="pname"><span class="num">{piles.aging.length - PILE_CAP}</span> more</span><span class="visually-hidden"> in Contacts</span>
                </button>
              </li>
            {/if}
          </ul>
        {/if}
      {:else}
        <h2 id="reach-h" class="visually-hidden">People to reach</h2>
        <p class="clear" data-testid="reach-clear"><span class="ok"><Glyph name="check" size={16} /></span>All relationships current</p>
      {/if}
    </section>

    {#if attention.length}
      <section class="zone" aria-labelledby="att-h">
        <div class="zhead"><h2 id="att-h">Still open</h2><span class="badge warn"><span class="num">{attention.length}</span></span></div>
        <ul class="rows">
          {#each attention as i (i.id)}
            <li class="row" class:swipeable={checkable(i)} use:swipeResolve={swipeOpts(i)} data-testid={`open-${i.id}`}>
              {#if i.source_app === 'shell'}
                <input type="checkbox" id={`done-${i.id}`} checked={!isOpen(i)} onchange={() => toggle(i)} />
                <label for={`done-${i.id}`}>{i.title}</label>
              {:else}
                <button type="button" class="link" onclick={() => activate(i)}>{i.title}</button>
              {/if}
              <span class="late num">{daysLate(i)} d</span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/if}

  <!-- Zone 4: Apps Launcher (CA-7): its own bounded container, after the agenda and before the footer (news). -->
  {#if apps.length > 0 || orphanGlances.length > 0 || $health}
  <section class="launcher" aria-labelledby="launcher-h" data-testid="launcher">
    <h2 id="launcher-h">Apps</h2>
      <ul class="dock">
        {#each apps as { status, bundle } (status.appId)}
          {@const m = metric(status.appId)}
          <li>
            <button type="button" class="tile dom-{domainOf(status.appId)}" data-testid={`tile-${status.appId}`} data-state={status.state} disabled={status.state === 'disabled'} onclick={() => onOpen(status.appId, glanceRoute(status.appId))}>
              <span class="well" aria-hidden="true"><Glyph name={status.appId} /></span>
              <span class="tname">{bundle!.manifest.name}</span>
              <span class="tmetric num" class:alert={m.alert} data-testid={m.testid}>{m.text}</span>
              {#if m.progress !== undefined && m.progress !== null}<span class="meter" aria-hidden="true"><i style:width={`${Math.round(m.progress * 100)}%`}></i></span>{/if}
              {#if m.detail}<span class="tdetail">{m.detail}</span>{/if}
            </button>
          </li>
        {/each}
        {#each orphanGlances as g (g.id)}
          {@const m = metric(g.app_id)}
          <li>
            <div class="tile dom-{domainOf(g.app_id)}">
              <span class="well" aria-hidden="true"><Glyph name={g.app_id} /></span>
              <span class="tname">{g.title}</span>
              <span class="tmetric num" data-testid={m.testid}>{m.text}</span>
              {#if m.detail}<span class="tdetail">{m.detail}</span>{/if}
            </div>
          </li>
        {/each}
        {#if $health}
          <li>
            <div class="tile dom-health">
              <span class="well" aria-hidden="true"><Glyph name="activity" /></span>
              <span class="tname">Activity</span>
              <span class="tmetric num">{$health.steps === null ? '–' : $health.steps.toLocaleString()} steps</span>
              <span class="tdetail">{$health.activeCalories === null ? 'Active calories not shared' : `${Math.round($health.activeCalories)} active kcal`}</span>
            </div>
          </li>
        {/if}
      </ul>
  </section>
  {/if}

  <!-- CA-14: Stale contacts sit below the calendar, next to News. -->
  {#if plan.isToday && piles.stale.length}
    <section class="zone" aria-labelledby="stale-h" data-testid="stale-zone">
      <h2 id="stale-h" class="visually-hidden">Stale contacts</h2>
      <button type="button" class="pile" aria-expanded={showStale} aria-controls="reach-stale" onclick={() => (showStale = !showStale)} data-testid="stale-toggle">
        <span>Stale</span><span class="badge num">{piles.stale.length}</span>
        <span class="pile-hint">over a week</span>
        <span class="chev" class:open={showStale}><Glyph name="chevron" size={16} /></span>
      </button>
      <ul id="reach-stale" class="strip" aria-label="Stale" hidden={!showStale} data-testid="reach-stale">
        {#each piles.stale.slice(0, PILE_CAP) as e (e.item.id)}
          <li>
            <button type="button" class="person stale" title={nameOf(e)} onclick={() => reach(e)}>
              <span class="avatar" aria-hidden="true">{initialsOf(e.item.title)}</span>
              <span class="pname" use:fitName={nameOf(e)} data-testid="pname"></span><span class="visually-hidden">: {personLabel(e)}</span>
            </button>
          </li>
        {/each}
        {#if piles.stale.length > PILE_CAP}
          <li>
            <button type="button" class="person more" onclick={() => onOpen('contacts')} data-testid="stale-more">
              <span class="avatar" aria-hidden="true">+</span>
              <span class="pname"><span class="num">{piles.stale.length - PILE_CAP}</span> more</span><span class="visually-hidden"> in Contacts</span>
            </button>
          </li>
        {/if}
      </ul>
    </section>
  {/if}

  <!-- Footer: local news digest (ADR-014) -->
  {#if plan.isToday && news.length}
    <section class="zone" aria-labelledby="news-h" data-testid="news">
      <div class="zhead"><h2 id="news-h">Local news</h2></div>
      <ul class="rows">
        {#each news as g (g.id)}
          <li class="headline">
            {#if g.link}
              <button type="button" class="hl" onclick={() => openHeadline(g)}>
                <span class="hsrc">{g.title}</span>
                <span class="htext">{g.detail}</span>
              </button>
            {:else}
              <p class="clear">{g.detail}</p>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
 </div>
 {/key}
</div>

<style>
  .top {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: var(--header-height);
    padding: 0 var(--space-4);
    background: var(--color-bg);
  }
  .title {
    flex: 1;
    margin: 0;
    font-size: var(--font-size-lg);
    font-weight: var(--weight-bold);
    letter-spacing: -0.01em;
  }
  .today-btn {
    min-height: 32px;
    padding: 0 var(--space-3);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-sm);
    background: transparent;
    color: var(--color-accent);
    border-color: color-mix(in srgb, var(--color-accent) var(--badge-border), transparent);
  }
  .inbox-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-height: var(--tap-target);
    padding: 0 var(--space-3);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    font-weight: var(--weight-semibold);
    color: var(--color-accent);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
  }
  .andon {
    --hue: var(--color-danger);
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 32px;
    padding: 0 var(--space-3);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    font-weight: var(--weight-semibold);
    color: var(--hue);
    background: color-mix(in srgb, var(--hue) var(--badge-fill), transparent);
    border: 1px solid color-mix(in srgb, var(--hue) var(--badge-border), transparent);
  }
  .andon[hidden] {
    display: none;
  }
  .andon[data-state='Offline'] {
    --hue: var(--color-warning);
  }
  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }

  .week {
    display: flex;
    align-items: center;
    padding: 0 var(--space-1) var(--space-2);
    border-bottom: 1px solid var(--color-border);
  }
  .week ol {
    flex: 1;
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 2px;
    touch-action: pan-y;
  }
  .wnav {
    flex: 0 0 auto;
    width: 32px;
    min-height: var(--tap-target);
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
  .wday {
    width: 100%;
    min-height: var(--tap-target);
    padding: var(--space-1) 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1px;
    background: transparent;
    border: 0;
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
  }
  .wday.today {
    color: var(--color-accent);
  }
  .wday[aria-pressed='true'] {
    background: var(--color-accent-fill);
    color: var(--color-accent-text);
  }
  .wd {
    font-size: var(--font-size-xs);
    font-weight: var(--weight-medium);
  }
  .dn {
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
    color: inherit;
  }
  .wday:not(.today):not([aria-pressed='true']) .dn {
    color: var(--color-text);
  }
  .dots {
    display: flex;
    gap: 2px;
    min-height: 4px;
  }
  .dots i {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.7;
  }

  .zones {
    padding: var(--space-4) var(--space-4) var(--space-8);
    touch-action: pan-y; /* vertical scroll stays native; the day swipe takes sideways drags (D03 §C.4) */
  }
  .dayfade {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }
  /* CA-4 card slide: the new day enters from the direction of travel (transform only, no fade). 0s under reduced motion. */
  .dayfade.anim {
    animation: day-in var(--motion-duration-slide, 180ms) var(--motion-ease-slide, cubic-bezier(0.22, 1, 0.36, 1)) both;
  }
  .zones {
    overflow-x: clip;
  }
  .wfade.anim {
    animation: week-in var(--motion-duration) var(--motion-ease) both;
  }
  @keyframes day-in {
    from {
      transform: translateX(calc(var(--dir, 0) * 100%));
    }
    to {
      transform: translateX(0);
    }
  }
  @keyframes week-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .dayfade.anim {
      animation: none;
      animation-duration: 0s; /* instant swap; direction classes keep applying but have no visual effect */
    }
  }
  .card {
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
  }
  .now {
    padding: var(--space-4);
  }
  .eyebrow {
    margin: 0;
    font-size: var(--font-size-xs);
    font-weight: var(--weight-bold);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--color-text-muted);
  }
  .eyebrow.health {
    color: var(--color-domain-health);
  }
  .eyebrow.accent {
    color: var(--color-accent);
  }
  .hero {
    margin: var(--space-1) 0 0;
    font-size: var(--font-size-xl);
    font-weight: var(--weight-semibold);
    line-height: 1.25;
  }
  .hero-sub {
    font-weight: var(--weight-medium);
    color: var(--color-text-muted);
  }
  .sub,
  .next {
    margin: var(--space-2) 0 0;
    color: var(--color-text-muted);
  }
  .next strong {
    color: var(--color-text);
    font-weight: var(--weight-semibold);
  }
  .actions {
    display: flex;
    gap: var(--space-2);
    margin-top: var(--space-3);
  }
  .actions .primary {
    flex: 1;
  }
  .ghost {
    background: transparent;
    color: var(--color-accent);
  }
  .muted {
    color: var(--color-text-muted);
    margin: 0;
  }
  .banner {
    margin: 0;
    padding: var(--space-3);
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--color-warning) var(--badge-fill), transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) var(--badge-border), transparent);
    /* --color-warning text on its own 12% tint is 3.97:1 in the light theme (WCAG 1.4.3 needs 4.5:1). */
    color: var(--color-text);
  }

  .zhead {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-3);
  }
  .zhead h2 {
    flex: 1;
  }
  h2 {
    margin: 0;
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
    letter-spacing: 0.01em;
  }
  .badge.contacts {
    --hue: var(--color-domain-contacts);
  }
  .badge.warn {
    --hue: var(--color-warning);
  }
  .link {
    min-height: 32px;
    padding: 0 var(--space-2);
    border: 0;
    background: none;
    color: var(--color-accent);
    font-weight: var(--weight-semibold);
  }

  /* People strip: the only sideways scroller (spec §7.1), clear of the back-gesture edges. */
  .strip {
    list-style: none;
    margin: 0 calc(-1 * var(--space-4));
    padding: 0 var(--edge-dead-zone) var(--space-1);
    display: flex;
    gap: var(--space-2);
    width: calc(100% + 2 * var(--space-4));
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scroll-padding-inline: var(--edge-dead-zone);
    scrollbar-width: none;
  }
  .strip[hidden] {
    display: none;
  }
  .strip > li {
    flex: 0 0 auto;
  }
  .person.more .avatar {
    color: var(--color-text-muted);
    background: var(--color-surface-raised);
    box-shadow: none;
    font-size: var(--font-size-lg);
  }
  .person {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    box-sizing: border-box;
    width: auto;
    min-width: 76px;
    max-width: 120px;
    padding: var(--space-3) var(--space-1);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }
  .avatar {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    font-size: var(--font-size-sm);
    font-weight: var(--weight-bold);
    color: var(--color-domain-contacts);
    background: color-mix(in srgb, var(--color-domain-contacts) var(--badge-fill), transparent);
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--color-domain-contacts) 55%, transparent);
  }
  .person.fresh .avatar {
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--color-domain-contacts) var(--badge-border), transparent);
  }
  .person.stale .avatar {
    color: var(--color-text-muted);
    background: var(--color-surface-raised);
    box-shadow: none;
  }
  .pname {
    display: block;
    max-width: 100%;
    font-size: var(--font-size-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: clip;
    text-align: center;
  }
  .person:focus-visible {
    outline-offset: -2px;
  }
  .person.more {
    width: 76px;
  }
  .pile {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    margin-top: var(--space-2);
    padding: 0 var(--space-3);
    background: transparent;
    font-size: var(--font-size-sm);
    color: var(--color-text);
    text-align: left;
  }
  .pile-hint {
    flex: 1;
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
    font-weight: 400;
  }
  .chev {
    display: inline-flex;
    color: var(--color-text-muted);
    transition: transform var(--motion-duration) var(--motion-ease);
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .pile + .strip {
    margin-top: var(--space-2);
  }
  .clear {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }
  .ok {
    display: inline-flex;
    color: var(--color-domain-health);
  }

  .rows,
  .chips,
  .dock,
  .timeline {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--tap-target);
    padding: 0 var(--space-3);
    border-bottom: 1px solid var(--color-border);
  }
  .row label,
  .row .link {
    flex: 1;
    text-align: left;
    color: var(--color-text);
    font-weight: var(--weight-medium);
  }
  .row input,
  .body input {
    width: 20px;
    min-height: 20px;
    accent-color: var(--color-accent-fill);
  }
  .late {
    font-size: var(--font-size-xs);
    color: var(--color-danger);
    font-weight: var(--weight-semibold);
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin-bottom: var(--space-3);
  }
  .chip {
    --hue: var(--kind, var(--color-text-muted));
    min-height: 40px;
    display: flex;
    gap: var(--space-2);
    align-items: center;
    padding: 0 var(--space-3);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--hue) var(--badge-fill), transparent);
    border: 1px solid color-mix(in srgb, var(--hue) var(--badge-border), transparent);
    font-size: var(--font-size-sm);
  }
  .chip .t {
    color: var(--color-text);
  }
  .chip.done .t {
    text-decoration: line-through;
    color: var(--color-text-muted);
  }
  .src {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }

  /* Agenda rows: [tabular time] | [3px bar] | [title + source] (spec §4.4). */
  .timeline {
    display: flex;
    flex-direction: column;
  }
  /* Local news headlines (ADR-014). */
  .headline {
    border-bottom: 1px solid var(--color-border);
  }
  .hl {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: var(--space-2) var(--space-3);
    border: 0;
    border-radius: 0;
    background: none;
    text-align: left;
  }
  .hsrc {
    font-size: var(--font-size-sm);
    color: var(--color-domain-news);
    font-weight: var(--weight-semibold);
  }
  .htext {
    color: var(--color-text);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  /* Suggested blocks (ADR-012 #5): dashed, so they read as not yet on the agenda. */
  .suggest {
    list-style: none;
    margin: 0 0 var(--space-2);
    padding: 0;
    display: grid;
    gap: var(--space-2);
  }
  .sg {
    display: grid;
    grid-template-columns: 3rem 1fr auto auto;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--tap-target);
    padding: var(--space-1) var(--space-2);
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-md);
  }
  .sgbody {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .sgbody .meta {
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }
  .sgadd {
    min-height: 40px;
    padding: 0 var(--space-3);
  }
  /* Swipe-to-resolve (spec §6.2): vertical scrolling stays with the browser, sideways drags come to the row. */
  .swipeable {
    touch-action: pan-y;
    position: relative;
  }
  .swipeable:global(.swiping) {
    background: color-mix(in srgb, var(--color-success) 8%, transparent);
  }
  .swipeable:global(.armed) {
    background: color-mix(in srgb, var(--color-success) 18%, transparent);
    box-shadow: inset 3px 0 0 var(--color-success);
  }
  .item {
    display: grid;
    grid-template-columns: 3rem 3px 1fr;
    align-items: stretch;
    gap: var(--space-3);
    min-height: 56px;
  }
  .time {
    align-self: center;
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }
  /* Channel 1 (spec §3.1): category colour; solid for hard commitments, dashed for FYI. */
  .bar {
    border-radius: 2px;
    margin: var(--space-2) 0;
    background: var(--cat, var(--color-cat-you));
  }
  .item.fyi .bar {
    width: 2px;
    background: repeating-linear-gradient(to bottom, var(--cat) 0 4px, transparent 4px 7px);
  }
  .item.fyi .t {
    color: color-mix(in srgb, var(--color-text) 75%, var(--color-bg));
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
  .body {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    border-bottom: 1px solid var(--color-border);
  }
  .ititle {
    flex: 1;
    min-height: var(--tap-target);
    padding: var(--space-2) 0;
    border: 0;
    background: none;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    text-align: left;
    border-radius: 0;
  }
  .ititle .t {
    font-weight: var(--weight-medium);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .item.done .t {
    text-decoration: line-through;
    color: var(--color-text-muted);
  }
  .meta {
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
  .cdot {
    display: inline-block;
    width: 8px;
    height: 8px;
    margin-inline-end: var(--space-1);
    border-radius: 50%;
    background: var(--cat, var(--color-cat-you));
  }
  .ppl {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    vertical-align: bottom;
  }
  /* Leave-by line (D03 §A.1): inside the title button (no new tap target), after the meta line and before the weather line. */
  .leave {
    display: flex;
    align-items: flex-start;
    gap: var(--space-1);
    font-size: var(--font-size-xs);
    line-height: var(--line-height-body);
    color: var(--color-text);
    font-weight: var(--weight-semibold);
  }
  .leave :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--color-accent);
  }
  .lt {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .lt.now {
    color: var(--color-accent);
  }
  /* S2 weather line (D03 §C.1): inside the title button, so no new tap target. */
  .wx {
    display: flex;
    align-items: flex-start;
    gap: var(--space-1);
    font-size: var(--font-size-xs);
    line-height: var(--line-height-body);
    color: var(--color-text-muted);
  }
  .wx :global(svg) {
    flex: none;
    color: var(--color-domain-news);
  }
  .wxt {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .wx.warn {
    padding-left: var(--space-1);
    border-left: 1px solid var(--color-warning);
    color: var(--color-text);
    font-weight: var(--weight-semibold);
  }
  .wx.warn :global(svg) {
    color: var(--color-warning);
  }
  /* CA-1 Drive segment: compact blocked row, dashed bar (shape, not colour, tells it from an event). */
  .drive {
    display: grid;
    grid-template-columns: 3rem 3px 1fr;
    align-items: stretch;
    gap: var(--space-3);
    min-height: 40px;
  }
  .dbar {
    width: 3px;
    margin: var(--space-1) 0;
    background: repeating-linear-gradient(to bottom, var(--color-text-muted) 0 4px, transparent 4px 7px);
  }
  .dbody {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 2px;
    min-height: var(--tap-target);
    margin: var(--space-1) 0;
    padding: var(--space-1) var(--space-3);
    text-align: left;
    background: var(--color-drive-fill);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: none;
  }
  .dtitle {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--color-text);
    font-size: var(--font-size-md);
    font-weight: var(--weight-medium);
  }
  .dtitle :global(svg) {
    flex: none;
    color: var(--color-text-muted);
  }
  .dbody .meta strong {
    color: var(--color-text);
    font-weight: var(--weight-semibold);
  }
  .doverlap {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding-left: var(--space-1);
    border-left: 3px solid var(--color-warning);
    font-size: var(--font-size-xs);
    color: var(--color-text);
  }
  .doverlap :global(svg) {
    color: var(--color-warning);
  }
  .dbody:focus-visible,
  .mbody:focus-visible {
    outline-offset: 2px;
  }
  /* CA-3 meal anchors: one calm line each; Suggested stays muted, never guilt-coloured. */
  .meal {
    display: grid;
    grid-template-columns: 3rem 1fr;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--tap-target);
  }
  .mbody {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--tap-target);
    padding: 0;
    border: 0;
    background: none;
    text-align: left;
    color: var(--color-text-muted);
    font-size: var(--font-size-md);
    border-radius: 0;
  }
  .mbody :global(svg) {
    flex: none;
  }
  .mtext {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .meal[data-state='planned'] .mname,
  .meal[data-state='logged'] .mname {
    color: var(--color-text);
    font-weight: var(--weight-medium);
  }
  .meal .ok {
    display: inline-flex;
    color: var(--color-success);
  }
  /* CA-17/CA-19 markers: lighter than events and meals (no card, no fill); a dotted bar, never a time range. */
  .wx-allday {
    list-style: none;
    margin: 0 0 var(--space-2);
    padding: 0;
  }
  .wx-marker {
    display: grid;
    grid-template-columns: 3rem 1fr;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--tap-target);
    border-left: 1px dotted var(--color-border);
    padding-left: var(--space-2);
  }
  .wx-marker .time {
    font-size: var(--font-size-sm);
  }
  .wxbody {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--tap-target);
    padding: 0;
    border: 0;
    background: none;
    text-align: left;
    color: var(--color-text);
    font-size: var(--font-size-md);
    font-weight: var(--weight-regular);
  }
  .wxbody :global(svg) {
    flex: none;
    color: var(--color-text-muted);
  }
  .wxbody:focus-visible {
    outline-offset: 2px;
  }
  .wx-marker.past .wxbody {
    color: var(--color-text-muted);
  }
  /* CA-18 Severe Weather banner: warning colour is decorative (3 px left border and glyph), never the text. */
  .wx-banner {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    min-height: 56px;
    margin: 0 0 var(--space-3);
    padding: var(--space-2) var(--space-3);
    text-align: left;
    background: var(--color-surface-raised);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-left: 3px solid var(--color-warning);
    border-radius: var(--radius-md);
  }
  .wxb-glyph {
    display: inline-flex;
    flex: none;
    color: var(--color-warning);
  }
  .wxb-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .wxb-title {
    font-size: var(--font-size-md);
    font-weight: var(--weight-semibold);
  }
  .wxb-line,
  .wxb-more {
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }
  .wxb-more {
    flex: none;
  }
  .wday {
    position: relative;
  }
  .wxdot {
    position: absolute;
    top: 2px;
    right: 2px;
    display: inline-flex;
    color: var(--color-warning);
  }
  /* CA-7 Apps Launcher: a bounded container, separate from the agenda and the footer. */
  .launcher {
    margin-block: var(--space-4);
    padding: var(--space-3);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    box-shadow: none;
  }
  .launcher h2 {
    margin: 0 0 var(--space-3);
    font-size: var(--font-size-md);
    font-weight: var(--weight-semibold);
    color: var(--color-text);
  }
  .free {
    padding: var(--space-1) 0 var(--space-1) calc(3rem + 3px + 2 * var(--space-3));
  }
  .free.open {
    padding-left: 0;
  }
  .freebar {
    display: block;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    border: 1px dashed color-mix(in srgb, var(--color-domain-health) 45%, transparent);
    background: color-mix(in srgb, var(--color-domain-health) 8%, transparent);
    color: var(--color-domain-health);
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
  }
  .nowline {
    display: grid;
    grid-template-columns: 3rem 1fr;
    align-items: center;
    gap: var(--space-3);
    min-height: 24px;
  }
  .nowline time {
    font-size: var(--font-size-xs);
    font-weight: var(--weight-bold);
    color: var(--color-now);
  }
  .needle {
    height: 2px;
    border-radius: 1px;
    background: var(--color-now);
  }
  .kind-event {
    --kind: var(--color-kind-event);
  }
  .kind-task {
    --kind: var(--color-kind-task);
  }
  .kind-focus {
    --kind: var(--color-kind-focus);
  }
  .kind-date {
    --kind: var(--color-kind-date);
  }
  .kind-reminder {
    --kind: var(--color-kind-reminder);
  }

  /* Live dock: [glyph well + name] → [one live metric] (spec Seiketsu). */
  .dock {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }
  .tile {
    --hue: var(--color-accent);
    width: 100%;
    height: 100%;
    min-height: 96px;
    padding: var(--space-3);
    display: grid;
    grid-template-columns: auto 1fr;
    grid-template-areas: 'well name' 'metric metric' 'meter meter' 'detail detail';
    align-content: start;
    column-gap: var(--space-2);
    row-gap: var(--space-1);
    text-align: left;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    font-weight: 400;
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
    grid-area: well;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius-sm);
    color: var(--hue);
    background: color-mix(in srgb, var(--hue) var(--badge-fill), transparent);
  }
  .tname {
    grid-area: name;
    align-self: center;
    font-size: var(--font-size-sm);
    font-weight: var(--weight-semibold);
    white-space: nowrap;
    overflow: hidden;
  }
  .tmetric {
    grid-area: metric;
    margin-top: var(--space-2);
    font-size: var(--font-size-lg);
    font-weight: var(--weight-semibold);
    color: var(--color-text);
  }
  .tmetric.alert {
    color: var(--hue);
  }
  .meter {
    grid-area: meter;
    height: 4px;
    border-radius: 2px;
    background: var(--color-surface-raised);
    overflow: hidden;
  }
  .meter i {
    display: block;
    height: 100%;
    background: var(--hue);
  }
  .tdetail {
    grid-area: detail;
    font-size: var(--font-size-xs);
    color: var(--color-text-muted);
  }
</style>
