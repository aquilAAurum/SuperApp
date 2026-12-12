// Soft-deadline triage, calendar capacity, PM → Issue and 2-step outsource engines (SA-2026-018, HD-1..HD-8).
// Pure functions: no DOM, no clock, no SDK. Callers pass `today` (YYYY-MM-DD) and persist the returned rows.
import { plainNotes } from './family.ts';
import {
  addDays,
  nextMonday,
  parseYmd,
  sanitizeText,
  thisWeekend,
  DAY_RE,
  type AssetStatus,
  type HomeAsset,
  type HomeTask,
  type Impact,
  type IssuePattern,
  type ServiceLog,
  type Ymd,
} from './model.ts';
import { stepAfter, stepDue } from './recur.ts';

const isLive = (t: HomeTask): boolean => t.status === 'open' || t.status === 'scheduled';

function newId(): string {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let i = 0; i < 15; i++) id += a[Math.floor(Math.random() * a.length)];
  return id;
}

// ---- HD-1 / HD-2: soft-deadline triage -----------------------------------------------------------

/** The calendar day a live task is aimed at, or null when it only has a loose window (this week / month). */
export function targetDay(t: HomeTask, today: Ymd): Ymd | null {
  if (t.status === 'scheduled' && t.scheduled_start) {
    const d = t.scheduled_start.slice(0, 10);
    if (DAY_RE.test(d)) return d;
  }
  if (t.planned_day && DAY_RE.test(t.planned_day)) return t.planned_day;
  if (t.soft_window === 'today') return today;
  if (t.soft_window === 'tomorrow') return addDays(today, 1);
  return null;
}

export interface Triage {
  today: HomeTask[];
  /** Soft tasks that slid past their day: shown quietly, never as overdue. */
  carryOver: HomeTask[];
  upcoming: HomeTask[];
  /** ONLY tasks whose hard_due_on is strictly before today. */
  hardWarnings: HomeTask[];
}

export function classifyTasks(tasks: readonly HomeTask[], today: Ymd): Triage {
  const out: Triage = { today: [], carryOver: [], upcoming: [], hardWarnings: [] };
  for (const t of tasks) {
    if (!isLive(t)) continue;
    if (t.hard_due_on && DAY_RE.test(t.hard_due_on) && t.hard_due_on < today) out.hardWarnings.push(t);
    const day = targetDay(t, today);
    if (day === null) out.upcoming.push(t);
    else if (day < today) out.carryOver.push(t);
    else if (day === today) out.today.push(t);
    else out.upcoming.push(t);
  }
  return out;
}

export type FlipTarget = 'tomorrow' | 'this_weekend' | 'next_week' | Ymd;

export function flipDay(target: FlipTarget, today: Ymd): Ymd {
  if (target === 'tomorrow') return addDays(today, 1);
  if (target === 'this_weekend') return thisWeekend(today);
  if (target === 'next_week') return nextMonday(today);
  if (!parseYmd(target)) throw new RangeError(`Invalid flip target: ${target}`);
  return target;
}

/** 1-tap re-plan. Never touches hard_due_on and never produces an overdue state. */
export function flipTask(task: HomeTask, target: FlipTarget, today: Ymd): HomeTask {
  const next: HomeTask = { ...task, planned_day: flipDay(target, today), soft_window: 'planned' };
  if (next.status === 'scheduled' && !next.scheduled_start) next.status = 'open';
  return next;
}

// ---- recurrence ----------------------------------------------------------------------------------

/**
 * Floating `every! N days`: anchored to the real completion day, so a late chore never stacks duplicates.
 * Month-based intervals (30 = monthly, 91 = quarterly, 365 = yearly, recur.ts) step on the calendar.
 */
export function nextDueAfterCompletion(completedOn: Ymd, intervalDays: number): Ymd {
  return stepDue(completedOn, intervalDays);
}

/** Fixed schedule: the first slot of the original cadence strictly after `today` (missed slots are skipped, not stacked). */
export function nextFixedDue(previousDue: Ymd, intervalDays: number, today: Ymd): Ymd {
  return stepAfter(previousDue, intervalDays, today);
}

/** The single next occurrence of a recurring task (or null). Always exactly one: never stacked. */
export function nextRecurrence(task: HomeTask, completedOn: Ymd, makeId: () => string = newId): HomeTask | null {
  const mode = task.recurrence_mode ?? 'none';
  if (mode === 'none' || !task.interval_days) return null;
  const base = task.planned_day ?? task.hard_due_on ?? completedOn;
  const due = mode === 'after_completion' ? nextDueAfterCompletion(completedOn, task.interval_days) : nextFixedDue(base, task.interval_days, completedOn);
  const next: HomeTask = { ...task, id: makeId(), status: 'open', planned_day: due, soft_window: 'planned' };
  delete next.completed_on;
  delete next.scheduled_start;
  delete next.agenda_event_id;
  delete next.created;
  if (task.hard_due_on && mode === 'fixed') next.hard_due_on = due;
  else delete next.hard_due_on;
  return next;
}

export function completeTask(task: HomeTask, today: Ymd, makeId: () => string = newId): { done: HomeTask; next: HomeTask | null } {
  return { done: { ...task, status: 'done', completed_on: today }, next: nextRecurrence(task, today, makeId) };
}

// ---- HD-3: calendar capacity ---------------------------------------------------------------------

export interface AgendaSpan {
  /** ISO / local date-time strings. */
  start: string;
  end: string;
  allDay?: boolean;
}

export interface Capacity {
  freeMin: number;
  taskMin: number;
  taskCount: number;
  label: string;
}

const DAY_START_H = 8;
const DAY_END_H = 21;
const DEFAULT_TASK_MIN = 15;

function dur(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h && r) return `${h}h ${r}m`;
  return h ? `${h}h` : `${r}m`;
}

export function dayCapacity(today: Ymd, agenda: readonly AgendaSpan[], openTodayTasks: readonly HomeTask[]): Capacity {
  const winStart = new Date(`${today}T${String(DAY_START_H).padStart(2, '0')}:00:00`).getTime();
  const winEnd = new Date(`${today}T${String(DAY_END_H).padStart(2, '0')}:00:00`).getTime();
  const spans: Array<[number, number]> = [];
  for (const a of agenda) {
    if (a.allDay) continue;
    const s = Math.max(winStart, new Date(a.start).getTime());
    const e = Math.min(winEnd, new Date(a.end).getTime());
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) spans.push([s, e]);
  }
  spans.sort((x, y) => x[0] - y[0]);
  let busy = 0;
  let curS = -1;
  let curE = -1;
  for (const [s, e] of spans) {
    if (s > curE) {
      if (curE > curS) busy += curE - curS;
      curS = s;
      curE = e;
    } else if (e > curE) curE = e;
  }
  if (curE > curS) busy += curE - curS;
  const freeMin = Math.max(0, Math.round((winEnd - winStart - busy) / 60000));
  const live = openTodayTasks.filter(isLive);
  const taskMin = live.reduce((n, t) => n + (t.estimated_min && t.estimated_min > 0 ? t.estimated_min : DEFAULT_TASK_MIN), 0);
  const n = live.length;
  return { freeMin, taskMin, taskCount: n, label: `${dur(freeMin)} free today · ${n} task${n === 1 ? '' : 's'} (~${dur(taskMin)})` };
}

// ---- HD-6: PM → Issue ----------------------------------------------------------------------------

/** Issues on the asset in the 12 months to `today`. Issues without a usable date count (safer to flag repeats). */
export function priorIssueCount(assetId: string, issues: readonly HomeTask[], today: Ymd): number {
  const cutoff = addDays(today, -365);
  return issues.filter((i) => {
    if (i.kind !== 'issue' || i.asset !== assetId) return false;
    const d = (i.created ?? '').slice(0, 10) || i.completed_on || i.planned_day || '';
    return !DAY_RE.test(d) || d >= cutoff;
  }).length;
}

/** running / issue_open / out_of_service from the asset's live issue tasks. */
export function assetHealth(assetId: string, tasks: readonly HomeTask[]): AssetStatus {
  let status: AssetStatus = 'running';
  for (const t of tasks) {
    if (t.kind !== 'issue' || t.asset !== assetId || !isLive(t)) continue;
    if (t.impact === 'out_of_service') return 'out_of_service';
    status = 'issue_open';
  }
  return status;
}

export interface FlagIssueInput {
  note: string;
  impact: Impact;
  /** User-selected pattern; `repetitive` is also inferred from history. */
  pattern?: IssuePattern;
  today: Ymd;
  makeId?: () => string;
}

export interface FlagIssuePlan {
  issue: HomeTask;
  pattern: IssuePattern;
  repetitiveDetected: boolean;
  assetStatus: AssetStatus;
  /** True when the asset is out of service: offer 1-tap Outsource → Call Preferred Contractor. */
  offerOutsource: boolean;
}

export function flagIssuePlan(parentTask: HomeTask | null, asset: HomeAsset, existingIssues: readonly HomeTask[], input: FlagIssueInput): FlagIssuePlan {
  const note = sanitizeText(input.note, { max: 500 });
  const repetitiveDetected = priorIssueCount(asset.id, existingIssues, input.today) >= 1;
  const pattern: IssuePattern = input.pattern === 'repetitive' || repetitiveDetected ? 'repetitive' : 'specific';
  const oos = input.impact === 'out_of_service';
  const issue: HomeTask = {
    id: (input.makeId ?? newId)(),
    kind: 'issue',
    title: sanitizeText(`${asset.name}: ${note || 'needs attention'}`, { max: 200 }),
    notes: note,
    status: 'open',
    soft_window: oos ? 'today' : 'this_week',
    assignee: oos && asset.preferred_contractor_id ? 'outsource' : 'either',
    criticality: oos ? 'protect' : parentTask?.criticality ?? 'keep_running',
    asset: asset.id,
    issue_pattern: pattern,
    impact: input.impact,
    recurrence_mode: 'none',
  };
  if (parentTask) issue.parent_task = parentTask.id;
  if (oos && asset.preferred_contractor_id) {
    issue.contractor_id = asset.preferred_contractor_id;
    if (asset.preferred_contractor_name) issue.contractor_name = asset.preferred_contractor_name;
  }
  const assetStatus = assetHealth(asset.id, [...existingIssues, issue]);
  return { issue, pattern, repetitiveDetected, assetStatus, offerOutsource: oos };
}

export interface PreUseWarning {
  issueId: string;
  text: string;
}

/** Heads-up badges for the next run of any task on this asset (check_before_next_use / out_of_service issues). */
export function openPreUseWarnings(assetId: string, tasks: readonly HomeTask[]): PreUseWarning[] {
  return tasks
    .filter((t) => t.kind === 'issue' && t.asset === assetId && isLive(t) && (t.impact === 'check_before_next_use' || t.impact === 'out_of_service'))
    .map((t) => ({ issueId: t.id, text: `⚠ Open issue: ${sanitizeText(plainNotes(t.notes) || t.title, { max: 200 })}` }));
}

const SAFETY_WORDS = /\b(gas|furnace|boiler|propane|carbon monoxide|co alarm|smoke|electrical|breaker|panel|generator|chimney|dryer vent|hvac)\b/i;

/** Calm "if unsure, call a pro" footer for risky items (Priya D18). */
export function needsSafetyDisclaimer(x: { criticality?: string; status?: string; impact?: string; category?: string; title?: string }): boolean {
  if (x.criticality === 'protect' || x.status === 'out_of_service' || x.impact === 'out_of_service') return true;
  if (x.category === 'electrical' || x.category === 'hvac' || x.category === 'safety') return true;
  return SAFETY_WORDS.test(x.title ?? '');
}

// ---- HD-8: 2-step outsource ----------------------------------------------------------------------

export interface Contractor {
  id?: string;
  name: string;
}

export function startOutsource(task: HomeTask, contractor: Contractor, makeId: () => string = newId): { parent: HomeTask; call: HomeTask } {
  const name = sanitizeText(contractor.name, { max: 120 });
  if (!name) throw new RangeError('Contractor name required');
  const parent: HomeTask = { ...task, assignee: 'outsource', contractor_name: name };
  if (contractor.id) parent.contractor_id = contractor.id;
  const call: HomeTask = {
    id: makeId(),
    kind: 'outsource_call',
    title: sanitizeText(`Call ${name} — Schedule ${task.title}`, { max: 200 }),
    status: 'open',
    soft_window: task.criticality === 'protect' ? 'today' : 'this_week',
    assignee: 'either',
    criticality: task.criticality,
    parent_task: task.id,
    recurrence_mode: 'none',
    contractor_name: name,
  };
  if (contractor.id) call.contractor_id = contractor.id;
  if (task.asset) call.asset = task.asset;
  if (task.hard_due_on) call.hard_due_on = task.hard_due_on;
  return { parent, call };
}

export interface PhoneBrief {
  lines: string[];
}

/** Phone-ready brief shown beside 1-tap Call/Text/Email. Includes serial by design (the user is reading it to a vendor); never put it in a URL. */
export function phoneBrief(asset: HomeAsset | null, openIssues: readonly HomeTask[], lastServiceOn?: Ymd): PhoneBrief {
  const lines: string[] = [];
  if (asset) {
    lines.push(`${asset.name}${asset.location ? ` (${asset.location})` : ''}`);
    if (asset.make) lines.push(`Make: ${asset.make}`);
    if (asset.model_number) lines.push(`Model #: ${asset.model_number}`);
    if (asset.serial_number) lines.push(`Serial #: ${asset.serial_number}`);
  }
  for (const i of openIssues) if (isLive(i)) lines.push(`Open issue: ${sanitizeText(plainNotes(i.notes) || i.title, { max: 200 })}`);
  if (lastServiceOn) lines.push(`Last service: ${lastServiceOn}`);
  return { lines };
}

export interface ScheduledOutsource {
  task: HomeTask;
  /** Step 1 closed, when supplied. */
  call: HomeTask | null;
  event: { title: string; start: string; end: string; contractor_id?: string; contractor_name?: string; source: 'tasks'; task_id: string };
}

export function markOutsourceScheduled(task: HomeTask, startIso: string, opts: { durationMin?: number; call?: HomeTask; today?: Ymd } = {}): ScheduledOutsource {
  const startMs = new Date(startIso).getTime();
  if (!Number.isFinite(startMs)) throw new RangeError(`Invalid start: ${startIso}`);
  const start = new Date(startMs).toISOString();
  const end = new Date(startMs + (opts.durationMin ?? 60) * 60000).toISOString();
  const scheduled: HomeTask = { ...task, status: 'scheduled', scheduled_start: startIso };
  const event: ScheduledOutsource['event'] = {
    title: sanitizeText(`${task.contractor_name ? `${task.contractor_name}: ` : ''}${task.title}`, { max: 200 }),
    start,
    end,
    source: 'tasks',
    task_id: task.id,
  };
  if (task.contractor_id) event.contractor_id = task.contractor_id;
  if (task.contractor_name) event.contractor_name = task.contractor_name;
  const call = opts.call ? { ...opts.call, status: 'done' as const, ...(opts.today ? { completed_on: opts.today } : {}) } : null;
  return { task: scheduled, call, event };
}

export interface VisitClose {
  task: HomeTask;
  log: ServiceLog;
  closedIssues: HomeTask[];
  /** The single next floating/fixed recurrence of the PM, if it recurs. */
  next: HomeTask | null;
  assetStatus: AssetStatus | null;
}

export function completeOutsourceVisit(task: HomeTask, summary: string, today: Ymd, opts: { issues?: readonly HomeTask[]; makeId?: () => string } = {}): VisitClose {
  const done: HomeTask = { ...task, status: 'done', completed_on: today };
  const linked = (opts.issues ?? []).filter((i) => i.kind === 'issue' && isLive(i) && (i.parent_task === task.id || (!!task.asset && i.asset === task.asset)));
  const closedIssues = linked.map((i): HomeTask => ({ ...i, status: 'done', completed_on: today }));
  const repetitive = linked.some((i) => i.issue_pattern === 'repetitive') || task.issue_pattern === 'repetitive';
  const log: ServiceLog = {
    asset: task.asset ?? '',
    task: task.id,
    occurred_on: today,
    summary: sanitizeText(summary, { max: 500 }) || sanitizeText(task.title, { max: 500 }),
    actor: 'contractor',
    ...(task.contractor_name ? { contractor_name: task.contractor_name } : {}),
    ...(repetitive || linked.length ? { issue_pattern: (repetitive ? 'repetitive' : 'specific') as IssuePattern } : {}),
  };
  const next = nextRecurrence(task, today, opts.makeId);
  const closedIds = new Set(closedIssues.map((i) => i.id));
  const assetStatus = task.asset ? assetHealth(task.asset, (opts.issues ?? []).filter((i) => !closedIds.has(i.id))) : null;
  return { task: done, log, closedIssues, next, assetStatus };
}
