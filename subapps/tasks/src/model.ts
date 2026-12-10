// Home Director data model and pure helpers (SA-2026-018). No DOM, no SDK, no clock: every function takes `today`.

export type TaskKind = 'task' | 'chore' | 'pm' | 'issue' | 'outsource_call';
export type TaskStatus = 'open' | 'scheduled' | 'pending_check' | 'done' | 'skipped';
export type SoftWindow = 'today' | 'tomorrow' | 'this_week' | 'this_weekend' | 'this_month' | 'planned';
export type Assignee = 'nick' | 'partner' | 'either' | 'kid1' | 'kid2' | 'outsource';
export type Criticality = 'protect' | 'keep_running' | 'nice';
export type RecurrenceMode = 'none' | 'after_completion' | 'fixed';
export type IssuePattern = 'specific' | 'repetitive';
export type Impact = 'usable' | 'check_before_next_use' | 'out_of_service';
export type AssetCategory = 'hvac' | 'plumbing' | 'appliances' | 'electrical' | 'exterior' | 'lawn' | 'vehicles' | 'safety';
export type AssetStatus = 'running' | 'issue_open' | 'out_of_service';

/** `YYYY-MM-DD`, the owner's local calendar day. */
export type Ymd = string;

export interface HomeTask {
  id: string;
  kind: TaskKind;
  title: string;
  notes?: string;
  status: TaskStatus;
  soft_window?: SoftWindow;
  planned_day?: Ymd;
  hard_due_on?: Ymd;
  estimated_min?: number;
  assignee?: Assignee;
  criticality?: Criticality;
  asset?: string;
  pm_rule?: string;
  parent_task?: string;
  recurrence_mode?: RecurrenceMode;
  interval_days?: number;
  needs_dry?: boolean;
  issue_pattern?: IssuePattern;
  impact?: Impact;
  contractor_id?: string;
  contractor_name?: string;
  scheduled_start?: string;
  agenda_event_id?: string;
  completed_on?: Ymd;
  /** PocketBase autodate (ISO). Used only to age issues for repeat detection. */
  created?: string;
}

export interface HomeAsset {
  id: string;
  name: string;
  category: AssetCategory;
  location?: string;
  make?: string;
  model_number?: string;
  serial_number?: string;
  installed_on?: Ymd;
  warranty_until?: Ymd;
  expected_life_years?: number;
  consumables?: string[];
  preferred_contractor_id?: string;
  preferred_contractor_name?: string;
  status?: AssetStatus;
  notes?: string;
}

export interface ServiceLog {
  asset: string;
  task: string;
  occurred_on: Ymd;
  summary: string;
  actor: 'diy' | 'contractor';
  contractor_name?: string;
  issue_pattern?: IssuePattern;
}

// ---- weather maintenance (HD-9, T-112) -------------------------------------------------------------

export type WeatherRuleId = 'dry_flip' | 'freeze' | 'pre_storm' | 'post_storm';

/** One forecast day, numeric only: temperatures in °F, `pop` in percent, `qpf` in inches of liquid. */
export interface ForecastDay {
  date: Ymd;
  hi?: number | null;
  lo?: number | null;
  pop?: number;
  qpf?: number;
}

/** The sanitized alert projection synced in `core_forecast.alerts`: never raw NWS text. */
export interface WeatherAlertSummary {
  cap_id: string;
  event: string;
  kind: string;
  severity?: string;
  onset?: string;
  ends?: string;
  active: boolean;
}

/** A `tasks_weather_state` row: rule toggles (`rule:<id>`), dismissals and seasonal suppression. */
export interface WeatherStateRow {
  key: string;
  season_year?: number;
  status?: 'suppressed' | 'dismissed' | 'enabled';
  cap_id?: string;
}

/** A calm 1-tap proposal. Never inserted into `tasks_items` without the owner's tap. */
export interface WeatherProposal {
  rule: WeatherRuleId;
  /** Stable id for list rendering and dedupe (same as `dismissKey`). */
  id: string;
  /** `tasks_weather_state.key` written when the owner dismisses this proposal. */
  dismissKey: string;
  /** `flip` re-plans an existing task; `add` creates a new one. */
  action: 'flip' | 'add';
  /** Locally formatted plain text. Render with textContent only. */
  title: string;
  detail?: string;
  taskId?: string;
  fromDay?: Ymd;
  toDay?: Ymd;
  kind?: TaskKind;
  criticality?: Criticality;
  hard_due_on?: Ymd;
  /** When present the proposal also offers "Already winterized": write `{ key: suppressKey, season_year, status: 'suppressed' }`. */
  suppressKey?: string;
  seasonYear?: number;
  assetId?: string;
  capId?: string;
}

export const DAY_RE =/^\d{4}-\d{2}-\d{2}$/;

// ---- plain-text sanitizer (T-110) ----------------------------------------------------------------

function isStripped(code: number, keepNewlines: boolean): boolean {
  if (code === 9) return false;
  if (code === 10) return !keepNewlines;
  if (code < 32) return true; // C0
  if (code >= 127 && code <= 159) return true; // DEL + C1
  if (code === 0x061c || code === 0x200b || code === 0x200c || code === 0x200d || code === 0x200e || code === 0x200f || code === 0xfeff) return true;
  if (code >= 0x202a && code <= 0x202e) return true; // bidi embeddings / overrides
  if (code >= 0x2066 && code <= 0x2069) return true; // bidi isolates
  return false;
}

/** Strip C0/C1 control and bidi characters; keeps tab and (optionally) newline. Never HTML: callers render with textContent. */
export function sanitizeText(input: unknown, opts: { max?: number; multiline?: boolean } = {}): string {
  if (typeof input !== 'string') return '';
  const keep = opts.multiline === true;
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code === 10 && !keep) {
      out += ' ';
      continue;
    }
    if (!isStripped(code, keep)) out += input[i];
  }
  out = out.trim();
  const max = opts.max ?? 2000;
  return out.length > max ? out.slice(0, max) : out;
}

// ---- calendar-day arithmetic (UTC-based, so DST never shifts a day) -----------------------------

export function parseYmd(ymd: string): Date | null {
  if (!DAY_RE.test(ymd)) return null;
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t : null;
}

function mustParse(ymd: string): Date {
  const d = parseYmd(ymd);
  if (!d) throw new RangeError(`Invalid day: ${ymd}`);
  return d;
}

export function formatYmd(d: Date): Ymd {
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function addDays(ymd: Ymd, n: number): Ymd {
  const d = mustParse(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return formatYmd(d);
}

/** Whole days from `a` to `b` (positive when b is later). */
export function diffDays(a: Ymd, b: Ymd): number {
  return Math.round((mustParse(b).getTime() - mustParse(a).getTime()) / 86400000);
}

/** 0 = Sunday .. 6 = Saturday. */
export function weekday(ymd: Ymd): number {
  return mustParse(ymd).getUTCDay();
}

/** Today when it is already Saturday or Sunday, otherwise the coming Saturday. */
export function thisWeekend(today: Ymd): Ymd {
  const w = weekday(today);
  if (w === 6 || w === 0) return today;
  return addDays(today, 6 - w);
}

/** The Monday strictly after `today`. */
export function nextMonday(today: Ymd): Ymd {
  const w = weekday(today);
  return addDays(today, w === 0 ? 1 : 8 - w);
}
