// Home Director state and data access. Local-first: every read and write goes through `sa.data` (the shell
// mirrors to the server); screens render from this in-memory copy and update it from each write's returned
// record. Logs carry counts and ids only, never serials, notes, issue text or contractor names (T-109).
import { connect, type SuperApp } from '@superapp/sdk';
import { assetHealth } from './engine.ts';
import { localYmd } from './fmt.ts';
import type { FamilyCat } from './family.ts';
import { sanitizeText, type AssetCategory, type HomeAsset, type HomeTask, type ServiceLog, type WeatherStateRow, type Ymd } from './model.ts';

export const sa: SuperApp = connect({ appId: 'tasks' });

export type Rec = { id: string } & Record<string, unknown>;
/** 0.3.0: one simple Checklist (/today, and /upcoming for older links), Chores, and Appliances (/assets, /appliances). */
export type Tab = 'today' | 'chores' | 'assets';
export const TABS: readonly { id: Tab; label: string; path: string; alias?: string }[] = [
  { id: 'today', label: 'Checklist', path: '/today', alias: '/upcoming' },
  { id: 'chores', label: 'Chores', path: '/chores' },
  { id: 'assets', label: 'Appliances', path: '/assets', alias: '/appliances' },
];

export const COLLECTIONS = ['tasks_assets', 'tasks_pm_rules', 'tasks_items', 'tasks_service_logs', 'tasks_weather_state'] as const;
/** Read-only core collections: optional scopes, an empty fallback when absent. */
export const CORE_READ = ['core_agenda', 'core_people', 'core_forecast'] as const;

export const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// ---------------------------------------------------------------- UI hooks (set by main.ts)

export interface ToastAction {
  label: string;
  run: () => void;
}
export interface ToastOpts {
  undo?: () => void | Promise<void>;
  actions?: ToastAction[];
  ms?: number;
}
export const ui = {
  render: (_focusKey?: string): void => undefined,
  toast: (_message: string, _opts?: ToastOpts): void => undefined,
  syncBack: (): void => undefined,
  go: (_tab: Tab): void => undefined,
};

// ---------------------------------------------------------------- state

/** Compact counts of a parsed manual, kept on the appliance row (`manual_file_ids`, 5,000-character field). */
export interface ManualSummary {
  /** Pages read. */
  pages: number;
  maintenance: number;
  parts: number;
  warranty: number;
  troubleshooting: number;
  toc: number;
  /** Why no text came out: `scanned` (images only), `protected` (encrypted), `unreadable`. */
  problem?: 'scanned' | 'protected' | 'unreadable';
}

export interface ManualRef {
  id: string;
  name: string;
  mime?: string;
  /** `core_files` id of the parsed JSON (manual-parse.ts) when the PDF was read. */
  parsed?: string;
  summary?: ManualSummary;
}

export const S = {
  today: localYmd(),
  tab: 'today' as Tab,
  ready: false,
  assets: [] as Rec[],
  rules: [] as Rec[],
  items: [] as Rec[],
  logs: [] as Rec[],
  weather: [] as Rec[],
  agenda: [] as Rec[],
  people: [] as Rec[],
  forecast: [] as Rec[],
  forecastOk: false,
  /** false when the optional read scope is absent or the read failed: the UI degrades, it never errors. */
  agendaOk: false,
  peopleOk: false,
  methods: new Set<string>(),
  /** Record ids whose last write is still queued offline. */
  pending: new Set<string>(),
  moreOpen: new Set<string>(),
  trayOpen: null as boolean | null,
  catFilter: 'all' as 'all' | AssetCategory,
  kid: 'kid1' as 'kid1' | 'kid2',
  /** Checklist "Whose" filter (Agenda categories). */
  whose: 'all' as 'all' | FamilyCat,
  laterOpen: false,
  doneOpen: false,
  /** The add-by-title text, kept across re-renders (live sync must never clear what is being typed). */
  draft: '',
};

/** `launcher.open`, `files.upload` ... exist on this shell? Unknown capability lists count as present (errors are handled at the call). */
export const hasMethod = (m: string): boolean => S.methods.size === 0 || S.methods.has(m);

// ---------------------------------------------------------------- typed views of the records

const clean = (r: Rec): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (v !== '' && v !== null && v !== undefined) out[k] = v;
  return out;
};
const live = (r: Rec): boolean => r.deleted !== true;

export const toTask = (r: Rec): HomeTask => clean(r) as unknown as HomeTask;
export function toAsset(r: Rec): HomeAsset & { manual_files: ManualRef[] } {
  const o = clean(r) as Record<string, unknown>;
  const manual = arr(o.manual_file_ids)
    .map((m) => (m && typeof m === 'object' ? (m as Record<string, unknown>) : {}))
    .filter((m) => typeof m.id === 'string')
    .map(toManualRef);
  return {
    ...(o as unknown as HomeAsset),
    consumables: arr(o.consumables).filter((c): c is string => typeof c === 'string'),
    manual_files: manual,
  };
}
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1_000_000 ? v : 0);

/** A stored manual entry, validated. Unknown keys are dropped; older `{ id, name }` rows read unchanged. */
export function toManualRef(m: Record<string, unknown>): ManualRef {
  const out: ManualRef = { id: str(m.id), name: sanitizeText(str(m.name, 'File'), { max: 120 }) || 'File' };
  if (typeof m.mime === 'string' && /^[a-z]+\/[a-z0-9.+-]+$/i.test(m.mime)) out.mime = m.mime.toLowerCase();
  if (typeof m.parsed === 'string' && ID_RE.test(m.parsed)) out.parsed = m.parsed;
  const s = m.summary && typeof m.summary === 'object' ? (m.summary as Record<string, unknown>) : null;
  if (s) {
    out.summary = { pages: count(s.pages), maintenance: count(s.maintenance), parts: count(s.parts), warranty: count(s.warranty), troubleshooting: count(s.troubleshooting), toc: count(s.toc) };
    if (s.problem === 'scanned' || s.problem === 'protected' || s.problem === 'unreadable') out.summary.problem = s.problem;
  }
  return out;
}

export const toLog = (r: Rec): ServiceLog & { id: string } => clean(r) as unknown as ServiceLog & { id: string };

export const tasks = (): HomeTask[] => S.items.filter(live).map(toTask);
export const assets = (): Array<HomeAsset & { manual_files: ManualRef[] }> => S.assets.filter(live).map(toAsset);
export const assetById = (id: string | undefined): (HomeAsset & { manual_files: ManualRef[] }) | null => {
  const r = id ? S.assets.find((a) => a.id === id && live(a)) : undefined;
  return r ? toAsset(r) : null;
};
export const taskById = (id: string | undefined): HomeTask | null => {
  const r = id ? S.items.find((a) => a.id === id && live(a)) : undefined;
  return r ? toTask(r) : null;
};
/** Subtasks (0.3.0) are plain `task` rows pointing at their parent through the existing `parent_task` field. */
export const isSubtask = (t: HomeTask): boolean => t.kind === 'task' && !!t.parent_task;
export const subtasksOf = (parentId: string): HomeTask[] =>
  tasks()
    .filter((t) => isSubtask(t) && t.parent_task === parentId)
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (a.t.created ?? '\uffff').localeCompare(b.t.created ?? '\uffff') || b.i - a.i)
    .map((x) => x.t);
export const logsFor = (assetId: string): Array<ServiceLog & { id: string }> =>
  S.logs
    .filter((l) => live(l) && l.asset === assetId)
    .map(toLog)
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on));
export const lastService = (assetId: string): (ServiceLog & { id: string }) | null => logsFor(assetId)[0] ?? null;
export const issuesFor = (assetId: string): HomeTask[] => tasks().filter((t) => t.kind === 'issue' && t.asset === assetId);
export const healthOf = (assetId: string) => assetHealth(assetId, tasks());

export interface Person {
  id: string;
  name: string;
  call?: string;
  text?: string;
  email?: string;
}

const PHONE = /^\+?\d{6,15}$/;
const EMAIL = /^[^\s@<>"?&]+@[^\s@<>"?&]+\.[^\s@<>"?&]+$/;

/** Contacts the owner can pick from. Launch URLs use only the allowed tel/sms/mailto schemes with validated values. */
export function people(): Person[] {
  return S.people
    .filter(live)
    .map((r): Person => {
      const phones = arr(r.phones).map((p) => (p && typeof p === 'object' ? (p as Record<string, unknown>) : {}));
      const emails = arr(r.emails).map((p) => (p && typeof p === 'object' ? (p as Record<string, unknown>) : {}));
      const phone = [...phones].sort((a, b) => Number(b.primary === true) - Number(a.primary === true)).find((p) => PHONE.test(str(p.e164)));
      const mail = [...emails].sort((a, b) => Number(b.primary === true) - Number(a.primary === true)).find((p) => EMAIL.test(str(p.address)));
      const out: Person = { id: r.id, name: sanitizeText(str(r.displayName), { max: 120 }) };
      if (phone) {
        out.call = `tel:${str(phone.e164)}`;
        out.text = `sms:${str(phone.e164)}`;
      }
      if (mail) out.email = `mailto:${encodeURIComponent(str(mail.address)).replace(/%40/g, '@')}`;
      return out;
    })
    .filter((p) => p.name !== '')
    .sort((a, b) => a.name.localeCompare(b.name));
}
export const personById = (id: string | undefined): Person | null => (id ? people().find((p) => p.id === id) ?? null : null);

// ---------------------------------------------------------------- loading

async function list(collection: string): Promise<{ items: Rec[]; ok: boolean }> {
  try {
    const r = await sa.data.list<Rec>(collection, { perPage: 500 });
    return { items: r.items, ok: true };
  } catch {
    return { items: [], ok: false };
  }
}

const KEY_OF: Record<string, 'assets' | 'rules' | 'items' | 'logs' | 'weather' | 'agenda' | 'people' | 'forecast'> = {
  tasks_assets: 'assets',
  tasks_pm_rules: 'rules',
  tasks_items: 'items',
  tasks_service_logs: 'logs',
  tasks_weather_state: 'weather',
  core_agenda: 'agenda',
  core_people: 'people',
  core_forecast: 'forecast',
};
export const LIVE = Object.keys(KEY_OF);

/** Reloads only the named collections (one bridge call each). Optional core scopes degrade to empty. */
export async function loadCollections(which: readonly string[]): Promise<void> {
  const names = which.filter((c) => c in KEY_OF);
  if (names.length === 0) return;
  S.today = localYmd();
  const lists = await Promise.all(names.map(list));
  names.forEach((c, i) => {
    const l = lists[i]!;
    S[KEY_OF[c]!] = l.items;
    if (c === 'core_agenda') S.agendaOk = l.ok;
    if (c === 'core_people') S.peopleOk = l.ok;
    if (c === 'core_forecast') S.forecastOk = l.ok;
  });
}

export async function loadAll(): Promise<void> {
  await loadCollections(LIVE);
  S.ready = true;
}

export async function loadCapabilities(): Promise<void> {
  try {
    const c = await sa.sys.capabilities();
    S.methods = new Set(c.methods);
  } catch {
    S.methods = new Set();
  }
}

// ---------------------------------------------------------------- self-write echo suppression
// S.<collection> is already updated from our own write, so the subscribe event each local write raises must not
// trigger a reload + re-render (that would clobber an in-progress form and burn the 50 req/s bridge budget).
// Remote pulls are never counted. A mark expires after 5 s so an event the SDK coalesced away cannot swallow
// a later remote change.
const pendingOwn = new Map<string, { n: number; at: number }>();
const ECHO_TTL_MS = 5000;

/** Count one expected local echo for the collection. */
export function markOwnWrite(collection: string): void {
  const cur = pendingOwn.get(collection);
  const fresh = cur && Date.now() - cur.at < ECHO_TTL_MS ? cur.n : 0;
  pendingOwn.set(collection, { n: fresh + 1, at: Date.now() });
}

/** True (and consumed) when a subscribe event is the echo of our own write. */
export function consumeOwnEcho(collection: string): boolean {
  const cur = pendingOwn.get(collection);
  if (!cur || cur.n <= 0 || Date.now() - cur.at >= ECHO_TTL_MS) return false;
  pendingOwn.set(collection, { n: cur.n - 1, at: cur.at });
  return true;
}

async function ownWrite<T>(collection: string, run: () => Promise<T>): Promise<T> {
  markOwnWrite(collection);
  try {
    return await run();
  } catch (e) {
    consumeOwnEcho(collection);
    throw e;
  }
}

const track = (id: string, pending: boolean): void => {
  if (pending) S.pending.add(id);
  else S.pending.delete(id);
};

function listFor(collection: string): Rec[] {
  return S[KEY_OF[collection]!];
}

export async function createRec(collection: string, data: Record<string, unknown>, id?: string): Promise<Rec> {
  const r = await ownWrite(collection, () => sa.data.create<Rec>(collection, data, id));
  listFor(collection).unshift(r.record);
  track(r.record.id, r.pending);
  return r.record;
}

export async function updateRec(collection: string, id: string, data: Record<string, unknown>): Promise<Rec> {
  const r = await ownWrite(collection, () => sa.data.update<Rec>(collection, id, data));
  const l = listFor(collection);
  const at = l.findIndex((x) => x.id === id);
  if (at >= 0) l[at] = { ...l[at]!, ...r.record };
  track(id, r.pending);
  return r.record;
}

export async function deleteRec(collection: string, id: string): Promise<void> {
  const r = await ownWrite(collection, () => sa.data.delete(collection, id));
  const l = listFor(collection);
  const at = l.findIndex((x) => x.id === id);
  if (at >= 0) l.splice(at, 1);
  track(id, r.pending);
}

// ---------------------------------------------------------------- field mapping (whitelisted, so no marker field is ever sent)

const newIdChars = 'abcdefghijklmnopqrstuvwxyz0123456789';
export function newId(): string {
  const bytes = new Uint8Array(15);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => newIdChars[b % newIdChars.length]).join('');
}

const TASK_TEXT = ['kind', 'title', 'notes', 'status', 'soft_window', 'planned_day', 'hard_due_on', 'assignee', 'criticality', 'asset', 'pm_rule', 'parent_task', 'recurrence_mode', 'issue_pattern', 'impact', 'contractor_id', 'contractor_name', 'scheduled_start', 'agenda_event_id', 'completed_on'] as const;
const TASK_NUM = ['estimated_min', 'interval_days'] as const;

export function taskData(t: HomeTask): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  const src = t as unknown as Record<string, unknown>;
  for (const k of TASK_TEXT) o[k] = typeof src[k] === 'string' ? src[k] : '';
  for (const k of TASK_NUM) if (typeof src[k] === 'number') o[k] = src[k];
  o.needs_dry = t.needs_dry === true;
  return o;
}

const ASSET_TEXT = ['name', 'category', 'location', 'make', 'model_number', 'serial_number', 'installed_on', 'warranty_until', 'preferred_contractor_id', 'preferred_contractor_name', 'status', 'notes'] as const;

export function assetData(a: HomeAsset & { manual_files?: ManualRef[] }): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  const src = a as unknown as Record<string, unknown>;
  for (const k of ASSET_TEXT) o[k] = typeof src[k] === 'string' ? src[k] : '';
  if (typeof a.expected_life_years === 'number') o.expected_life_years = a.expected_life_years;
  o.consumables = a.consumables ?? [];
  o.manual_file_ids = a.manual_files ?? [];
  return o;
}

export function logData(l: ServiceLog): Record<string, unknown> {
  return {
    asset: l.asset,
    task: l.task,
    occurred_on: l.occurred_on,
    summary: l.summary,
    actor: l.actor,
    contractor_name: l.contractor_name ?? '',
    issue_pattern: l.issue_pattern ?? '',
  };
}

export async function putTask(t: HomeTask): Promise<void> {
  const data = taskData(t);
  if (S.items.some((r) => r.id === t.id)) await updateRec('tasks_items', t.id, data);
  else await createRec('tasks_items', data, t.id);
}

export async function putAsset(a: HomeAsset & { manual_files?: ManualRef[] }): Promise<void> {
  const data = assetData(a);
  if (S.assets.some((r) => r.id === a.id)) await updateRec('tasks_assets', a.id, data);
  else await createRec('tasks_assets', data, a.id);
}

export async function addLog(l: ServiceLog): Promise<string> {
  const id = newId();
  await createRec('tasks_service_logs', logData(l), id);
  return id;
}

/** Keeps `tasks_assets.status` in step with the asset's live issues (best effort; the badge is always derived). */
export async function syncAssetStatus(assetId: string): Promise<void> {
  const a = assetById(assetId);
  if (!a) return;
  const next = assetHealth(assetId, tasks());
  if ((a.status ?? 'running') === next) return;
  try {
    await updateRec('tasks_assets', assetId, { status: next });
  } catch {
    /* the badge is derived from tasks; the stored copy catches up on the next change */
  }
}

// ---------------------------------------------------------------- weather state (tasks_weather_state)

export function weatherStateRows(): WeatherStateRow[] {
  return S.weather.filter(live).map((r) => {
    const o: WeatherStateRow = { key: str(r.key) };
    if (typeof r.season_year === 'number' && r.season_year > 0) o.season_year = r.season_year;
    if (r.status === 'suppressed' || r.status === 'dismissed' || r.status === 'enabled') o.status = r.status;
    if (typeof r.cap_id === 'string' && r.cap_id) o.cap_id = r.cap_id;
    return o;
  });
}

const weatherMatch = (r: Rec, key: string, year?: number): boolean => live(r) && r.key === key && (year === undefined || r.season_year === year);

/** Upserts one state row by `key` (+ `season_year` when given). */
export async function setWeatherState(key: string, status: 'suppressed' | 'dismissed' | 'enabled', extra: { season_year?: number; cap_id?: string } = {}): Promise<void> {
  const data: Record<string, unknown> = { key: key.slice(0, 120), status, updated_on: S.today };
  if (extra.season_year !== undefined) data.season_year = extra.season_year;
  if (extra.cap_id) data.cap_id = extra.cap_id.slice(0, 200);
  const cur = S.weather.find((r) => weatherMatch(r, key, extra.season_year));
  if (cur) await updateRec('tasks_weather_state', cur.id, data);
  else await createRec('tasks_weather_state', data);
}

/** Removes the state row(s) for `key`, e.g. re-enabling a rule. */
export async function clearWeatherState(key: string, year?: number): Promise<void> {
  for (const r of S.weather.filter((x) => weatherMatch(x, key, year))) await deleteRec('tasks_weather_state', r.id);
}

// ---------------------------------------------------------------- calendar (core_agenda)

export interface DayEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  source: string;
}

/** Live, non-cancelled calendar items that start on `day`. */
export function agendaOn(day: Ymd): DayEvent[] {
  return S.agenda
    .filter((r) => live(r) && str(r.start).slice(0, 10) === day && r.status !== 'done' && r.status !== 'skipped')
    .map((r) => ({ id: r.id, title: sanitizeText(str(r.title), { max: 200 }), start: str(r.start), end: str(r.end), allDay: r.all_day === true || !/T\d{2}:\d{2}/.test(str(r.start)), source: str(r.source_app) }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** Busy spans for capacity maths; an untimed end counts as 30 minutes. */
export function busySpans(day: Ymd): Array<{ start: string; end: string; allDay?: boolean }> {
  return agendaOn(day)
    .filter((e) => !e.allDay)
    .map((e) => {
      const end = e.end || new Date(new Date(e.start).getTime() + 30 * 60000).toISOString();
      return { start: e.start, end };
    });
}

// ---------------------------------------------------------------- misc

export function haptic(): void {
  if (hasMethod('device.haptics')) void sa.device.haptics('light').catch(() => undefined);
}

export function logCount(msg: string, fields: Record<string, number | string> = {}): void {
  void sa.sys.log('info', msg, fields).catch(() => undefined);
}

/** `launcher.open` with one of the shell's allowed schemes. Returns false (and toasts calmly) when refused. */
export async function launch(target: string): Promise<boolean> {
  try {
    await sa.call('launcher.open', { target }, { timeoutMs: 60_000 });
    return true;
  } catch {
    ui.toast("Couldn't open that. Check that Home Director may open other apps in Settings.");
    return false;
  }
}
