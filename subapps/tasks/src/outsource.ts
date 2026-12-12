// 2-step Outsource flow (HD-8, D03 §B.5). Step 1: "Call <Contractor> — Schedule <Task>" with a Phone-Ready Brief,
// 1-tap Call / Text / Email and Mark Scheduled (writes a core_agenda event). Step 2: 1-tap post-visit close-out.
// The brief is shown on screen and copied locally only: it is never put in a URL or deep link (T-111).
import { plainNotes } from './family.ts';
import { completeOutsourceVisit, markOutsourceScheduled, phoneBrief, startOutsource, dayCapacity, type Contractor } from './engine.ts';
import { button, h } from './dom.ts';
import { fmtDay, fmtDur, fmtFullDay, fmtWeekdayDay, fmtWhen, localStamp, parseClock } from './fmt.ts';
import { sanitizeText, type HomeTask } from './model.ts';
import { nextDays } from './plan.ts';
import { openSheet, type SheetApi } from './sheet.ts';
import { S, addLog, assetById, busySpans, createRec, deleteRec, hasMethod, haptic, issuesFor, lastService, launch, newId, people, personById, putTask, syncAssetStatus, taskById, tasks, ui, updateRec } from './store.ts';
import { combobox, errorLine, labelled, radios, selectOf, type Opt } from './widgets.ts';

const live = (t: HomeTask): boolean => t.status === 'open' || t.status === 'scheduled';
const SAVE_FAIL = "That couldn't be saved. Nothing was lost; try again.";

/** Step 1 entry: from a task row, an Asset issue or the Out of service toast. */
export function openOutsource(task: HomeTask): void {
  // Idempotent: an existing live call task just opens its brief.
  const existing = tasks().find((t) => t.kind === 'outsource_call' && t.parent_task === task.id && live(t));
  if (task.kind === 'outsource_call') return openBrief(task);
  if (existing) return openBrief(existing);
  const asset = assetById(task.asset);
  const known: Contractor | null = task.contractor_name
    ? { name: task.contractor_name, ...(task.contractor_id ? { id: task.contractor_id } : {}) }
    : asset?.preferred_contractor_name
      ? { name: asset.preferred_contractor_name, ...(asset.preferred_contractor_id ? { id: asset.preferred_contractor_id } : {}) }
      : null;
  if (known) void begin(task, known);
  else openChooser(task);
}

function openChooser(task: HomeTask): void {
  let combo: ReturnType<typeof combobox> | null = null;
  const err = h('div', {});
  openSheet('Choose contractor', (api) => {
    combo = combobox(S.peopleOk ? 'Contractor (from Contacts, or type a name)' : 'Contractor name', () => people().map((p) => ({ id: p.id, label: p.name })), { id: null, text: '' }, () => undefined, { key: 'contractor' });
    api.body.replaceChildren(h('p', { class: 'muted' }, `For: ${sanitizeText(task.title, { max: 80 })}`), combo.el, err);
    api.footer.replaceChildren(
      button('Continue', () => {
        const typed = combo?.text() ?? '';
        const id = combo?.picked();
        const name = sanitizeText(typed, { max: 120 });
        if (!name) return void err.replaceChildren(errorLine('Choose or type a contractor name.'));
        api.close();
        void begin(task, { name, ...(id ? { id } : {}) });
      }, { class: 'primary' }),
    );
  });
}

async function begin(task: HomeTask, contractor: Contractor): Promise<void> {
  let plan: { parent: HomeTask; call: HomeTask };
  try {
    plan = startOutsource(task, contractor, newId);
    await putTask(plan.parent);
    await putTask(plan.call);
  } catch {
    ui.toast(SAVE_FAIL);
    return;
  }
  ui.render();
  ui.toast(`Added: ${plan.call.title}`, {
    ms: 10_000,
    undo: async () => {
      await putTask(task).catch(() => undefined);
      await deleteRec('tasks_items', plan.call.id).catch(() => undefined);
      ui.render();
    },
  });
  openBrief(plan.call);
}

const row = (label: string, value: string): HTMLElement[] => [h('dt', {}, label), value ? h('dd', {}, value) : h('dd', { class: 'muted' }, 'Not recorded')];

/** The Phone-Ready Brief panel. */
export function openBrief(call: HomeTask): void {
  openSheet('Phone-ready brief', (api) => {
    const parent = taskById(call.parent_task) ?? call;
    const asset = assetById(call.asset ?? parent.asset);
    const issues = asset ? issuesFor(asset.id).filter(live) : [];
    const last = asset ? lastService(asset.id) : null;
    const person = personById(call.contractor_id ?? parent.contractor_id);
    const issue = issues[0];
    const text = phoneBrief(asset, issues, last ? fmtFullDay(last.occurred_on) : undefined).lines.join('\n');

    const reach = (label: string, url: string | undefined): HTMLElement | null => (url ? button(label, () => void launch(url), { class: 'secondary', 'aria-label': `${label} ${person?.name ?? call.contractor_name ?? ''}`.trim() }) : null);
    const canLaunch = hasMethod('launcher.open');
    const channels = canLaunch && person ? [reach('Call', person.call), reach('Text', person.text), reach('Email', person.email)].filter((x): x is HTMLElement => x !== null) : [];

    api.body.replaceChildren(
      h('h3', {}, call.title),
      h('div', { class: 'row', role: 'group', 'aria-label': 'Contact the contractor' }, ...channels),
      ...(channels.length === 0 ? [h('p', { class: 'muted' }, !canLaunch ? 'Calling and texting need "Open other apps" turned on for Home Director in Settings.' : 'Add a phone number in Contacts.')] : []),
      h('h4', {}, 'Brief (read this to them)'),
      h(
        'dl',
        { class: 'brief' },
        ...row('Appliance', asset ? `${asset.name}${asset.location ? ` · ${asset.location}` : ''}` : ''),
        ...row('Make', asset?.make ?? ''),
        ...row('Model #', asset?.model_number ?? ''),
        ...row('Serial #', asset?.serial_number ?? ''),
        ...row('Issue', issue ? `${sanitizeText(plainNotes(issue.notes) || issue.title, { max: 200 })}${issue.issue_pattern ? ` (${issue.issue_pattern === 'repetitive' ? 'Repetitive' : 'Specific'})` : ''}` : ''),
        ...row('Last service', last ? `${fmtFullDay(last.occurred_on)} (${last.actor === 'contractor' ? 'Contractor' : 'DIY'})` : ''),
      ),
      h(
        'div',
        { class: 'row' },
        navigator.clipboard
          ? button('Copy brief', () => {
              navigator.clipboard.writeText(text).then(
                () => ui.toast('Brief copied.'),
                () => ui.toast("Couldn't copy. Select the text instead."),
              );
            }, { class: 'secondary' })
          : null,
        button(parent.status === 'scheduled' ? 'Reschedule' : 'Mark Scheduled', () => openSchedule(parent, call, api), { class: 'primary' }),
      ),
    );
    api.footer.replaceChildren();
  });
}

const DURATIONS: readonly Opt[] = [
  { value: '30', label: '30 minutes' },
  { value: '60', label: '1 hour' },
  { value: '90', label: '1.5 hours' },
  { value: '120', label: '2 hours' },
  { value: '180', label: '3 hours' },
];

/** Mark Scheduled: Day (next 14 days with free time), Time, optional Duration. Confirm writes the agenda event. */
export function openSchedule(parent: HomeTask, call: HomeTask | null, briefApi?: SheetApi): void {
  const f = { day: null as string | null, time: '09:00', dur: '60', error: '' };
  const err = h('div', {});
  openSheet(parent.status === 'scheduled' ? 'Reschedule visit' : 'Mark Scheduled', (api) => {
    const days: Opt[] = nextDays(S.today, 14).map((d) => ({
      value: d,
      label: d === S.today ? `Today · ${fmtDay(d)}` : fmtWeekdayDay(d),
      ...(S.agendaOk ? { desc: `${fmtDur(dayCapacity(d, busySpans(d), []).freeMin)} free` } : {}),
    }));
    const time = h('input', { type: 'time', value: f.time, 'aria-describedby': 'time-hint', 'data-k': 'time' });
    time.addEventListener('input', () => (f.time = time.value));
    api.body.replaceChildren(
      radios('Day', days, f.day, (v) => (f.day = v), { cards: true }),
      labelled('Time', time),
      h('p', { id: 'time-hint', class: 'muted' }, 'For example 2:00 PM.'),
      labelled('Duration (optional)', selectOf(DURATIONS, f.dur, (v) => (f.dur = v))),
      err,
    );
    api.footer.replaceChildren(
      button('Confirm', () => {
        const clock = parseClock(f.time);
        if (!f.day) return void err.replaceChildren(errorLine('Pick a day.'));
        if (!clock) return void err.replaceChildren(errorLine('Enter a time like 14:00 or 2:00 PM.'));
        err.replaceChildren();
        void commitSchedule(parent, call, `${f.day}T${clock}`, Number(f.dur) || 60, api, briefApi);
      }, { class: 'primary' }),
    );
  });
}

async function commitSchedule(parent: HomeTask, call: HomeTask | null, startLocal: string, durationMin: number, api: SheetApi, briefApi?: SheetApi): Promise<void> {
  const out = markOutsourceScheduled(parent, startLocal, { durationMin, ...(call && call.status !== 'done' ? { call } : {}), today: S.today });
  const endLocal = localStamp(new Date(new Date(startLocal).getTime() + durationMin * 60000));
  let eventId = parent.agenda_event_id ?? '';
  let calendarOk = true;
  const body = {
    kind: 'event',
    title: out.event.title,
    start: startLocal,
    end: endLocal,
    all_day: false,
    status: 'open',
    priority: 1,
    source_app: 'tasks',
    source_key: `tasks:visit:${parent.id}`.slice(0, 120),
    deep_link: 'superapp://tasks/today',
    ...(parent.contractor_id && S.people.some((p) => p.id === parent.contractor_id) ? { person: parent.contractor_id } : {}),
  };
  const created: boolean[] = [];
  try {
    if (eventId) {
      try {
        await updateRec('core_agenda', eventId, body);
      } catch {
        eventId = (await createRec('core_agenda', body)).id;
        created.push(true);
      }
    } else {
      eventId = (await createRec('core_agenda', body)).id;
      created.push(true);
    }
  } catch {
    calendarOk = false;
    eventId = '';
  }
  const scheduled: HomeTask = { ...out.task, ...(eventId ? { agenda_event_id: eventId } : {}) };
  try {
    await putTask(scheduled);
    if (out.call) await putTask(out.call);
  } catch {
    ui.toast(SAVE_FAIL);
    return;
  }
  haptic();
  api.close();
  briefApi?.close();
  ui.render();
  const when = fmtWhen(startLocal);
  ui.toast(calendarOk ? `Scheduled · ${when}.` : "Can't add it to your calendar. Saved here as Scheduled.", {
    ms: 10_000,
    undo: async () => {
      await putTask(parent).catch(() => undefined);
      if (call) await putTask(call).catch(() => undefined);
      if (eventId && created.length > 0) await deleteRec('core_agenda', eventId).catch(() => undefined);
      ui.render();
    },
  });
}

/** Step 2: post-visit close-out. 1 tap logs the visit, closes linked issues and resets the PM clock. */
export function openCloseOut(task: HomeTask): void {
  let note = '';
  openSheet('How did the visit go?', (api) => {
    api.body.replaceChildren(
      h('p', {}, sanitizeText(task.title, { max: 120 })),
      labelled('Short note (optional)', h('textarea', { rows: '2', maxlength: '200', 'data-k': 'note', oninput: (e: Event) => (note = (e.target as HTMLTextAreaElement).value) })),
    );
    api.footer.replaceChildren(button('Mark done', () => void closeOut(task, note, api), { class: 'primary' }));
  });
}

async function closeOut(task: HomeTask, note: string, api: SheetApi): Promise<void> {
  const all = tasks();
  const res = completeOutsourceVisit(task, note, S.today, { issues: all.filter((t) => t.kind === 'issue'), makeId: newId });
  let logId = '';
  const before = res.closedIssues.map((c) => all.find((t) => t.id === c.id)).filter((t): t is HomeTask => !!t);
  try {
    await putTask(res.task);
    if (task.asset) logId = await addLog(res.log);
    for (const c of res.closedIssues) await putTask(c);
    if (res.next) await putTask(res.next);
    if (task.asset) await syncAssetStatus(task.asset);
    if (task.agenda_event_id) await updateRec('core_agenda', task.agenda_event_id, { status: 'done' }).catch(() => undefined);
  } catch {
    ui.toast(SAVE_FAIL);
    return;
  }
  haptic();
  api.close();
  ui.render();
  const nextText = res.next?.planned_day ? ` Next service: ${fmtDay(res.next.planned_day)}.` : '';
  ui.toast(`Logged.${nextText}`, {
    ms: 10_000,
    undo: async () => {
      await putTask(task).catch(() => undefined);
      for (const b of before) await putTask(b).catch(() => undefined);
      if (logId) await deleteRec('tasks_service_logs', logId).catch(() => undefined);
      if (res.next) await deleteRec('tasks_items', res.next.id).catch(() => undefined);
      if (task.asset) await syncAssetStatus(task.asset);
      if (task.agenda_event_id) await updateRec('core_agenda', task.agenda_event_id, { status: 'open' }).catch(() => undefined);
      ui.render();
    },
  });
}
