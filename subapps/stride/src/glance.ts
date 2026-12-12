// Today glance + soft agenda projection (SA-2026-012, ST-5, T-105).
// Pure builders plus a small publisher that takes the data API as a parameter, so it is unit-testable without
// the bridge. The glance is neutral by design: it never carries weight, body composition, region names or pain
// details. When a proposal or readiness exception is open it only says that a suggestion is waiting.

export const GLANCE_KEY = 'today';
const AGENDA_PREFIX = 'stride:session:';
const LINK = 'superapp://stride/today';

export interface GlanceInput {
  today: string;
  eventName: string;
  weekN: number;
  totalWeeks: number;
  /** Planned (not logged or skipped) sessions today. */
  plannedToday: number;
  /** Unacknowledged proposals, including pain/readiness exceptions. Only the count is used. */
  openProposals: number;
}

export interface GlanceRecord {
  app_id: 'stride';
  key: string;
  date: string;
  title: string;
  value: number;
  unit: string;
  detail: string;
  deep_link: string;
}

export function buildGlance(i: GlanceInput): GlanceRecord {
  const attention = i.openProposals > 0;
  const detail = attention
    ? 'A suggestion is waiting for you.'
    : i.plannedToday > 0
      ? `Week ${i.weekN} of ${i.totalWeeks} · ${i.plannedToday} planned`
      : `Week ${i.weekN} of ${i.totalWeeks} · rest day`;
  return { app_id: 'stride', key: GLANCE_KEY, date: i.today, title: 'Stride', value: i.plannedToday, unit: i.plannedToday === 1 ? 'session' : 'sessions', detail: detail.slice(0, 120), deep_link: LINK };
}

export interface SessionLike {
  id: string;
  date: string;
  name: string;
  minutes: number;
  hour?: number;
  status?: 'planned' | 'logged' | 'skipped';
}

export interface AgendaRecord {
  kind: 'focus';
  title: string;
  start: string;
  end?: string;
  all_day: boolean;
  status: 'open' | 'done' | 'skipped';
  priority: 0;
  source_app: 'stride';
  source_key: string;
  deep_link: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** A soft commitment: a low-priority focus block, never an event or reminder, and never a deadline. */
export function buildAgenda(s: SessionLike): AgendaRecord {
  const timed = typeof s.hour === 'number' && s.hour >= 0 && s.hour <= 23;
  const startMin = timed ? s.hour! * 60 : 0;
  const endMin = startMin + Math.max(5, Math.round(s.minutes));
  const base = { kind: 'focus' as const, title: s.name.slice(0, 200), status: (s.status === 'logged' ? 'done' : s.status === 'skipped' ? 'skipped' : 'open') as AgendaRecord['status'], priority: 0 as const, source_app: 'stride' as const, source_key: `${AGENDA_PREFIX}${s.id}`.slice(0, 120), deep_link: LINK };
  if (!timed || endMin >= 24 * 60) return { ...base, start: s.date, all_day: true };
  return { ...base, start: `${s.date}T${pad(Math.floor(startMin / 60))}:${pad(startMin % 60)}`, end: `${s.date}T${pad(Math.floor(endMin / 60))}:${pad(endMin % 60)}`, all_day: false };
}

interface Rec {
  id: string;
  [k: string]: unknown;
}
export interface GlanceData {
  list(collection: string, opts?: { perPage?: number }): Promise<{ items: Rec[] }>;
  create(collection: string, data: Record<string, unknown>): Promise<{ record: Rec }>;
  update(collection: string, id: string, data: Record<string, unknown>): Promise<{ record: Rec }>;
  delete?(collection: string, id: string): Promise<unknown>;
}

const same = (a: Rec, want: Record<string, unknown>): boolean => Object.entries(want).every(([k, v]) => (a[k] ?? undefined) === v);

/** Upserts and keeps the cached list in step with the returned record, so later publishes skip re-listing. */
async function upsert(data: GlanceData, collection: string, cache: Rec[], existing: Rec | undefined, want: Record<string, unknown>): Promise<void> {
  if (!existing) cache.push((await data.create(collection, want)).record);
  else if (!same(existing, want)) {
    const r = await data.update(collection, existing.id, want);
    const at = cache.indexOf(existing);
    if (at >= 0) cache[at] = { ...existing, ...r.record };
  }
}

// Per data-API instance: the first publish lists both collections, later ones reuse the cached rows.
const cache = new WeakMap<GlanceData, { glances: Rec[]; agenda: Rec[] }>();

const dayOf = (start: unknown): string => (typeof start === 'string' ? start.slice(0, 10) : '');

/**
 * Stride's agenda rows from today on that no longer sit where their session is (0.1.1, Nick 2026-12-12): a
 * session flipped, swapped or picked to another day keeps its id, so its row is rewritten to the new day; a row
 * whose session is gone from the plan is removed. Rows before today are history and are never touched.
 */
export function staleAgenda(rows: readonly Rec[], plan: readonly SessionLike[], today: string, publishedKeys: ReadonlySet<string>): { move: { row: Rec; want: AgendaRecord }[]; drop: Rec[] } {
  const byKey = new Map(plan.map((s) => [buildAgenda(s).source_key, s]));
  const move: { row: Rec; want: AgendaRecord }[] = [];
  const drop: Rec[] = [];
  for (const row of rows) {
    const key = typeof row.source_key === 'string' ? row.source_key : '';
    if (!key.startsWith(AGENDA_PREFIX) || publishedKeys.has(key) || row.deleted === true || dayOf(row.start) < today) continue;
    const s = byKey.get(key);
    if (!s) drop.push(row);
    else if (s.date !== dayOf(row.start)) move.push({ row, want: buildAgenda(s) });
  }
  return { move, drop };
}

/**
 * Writes today's glance and today's planned sessions. With `plan` (every session Stride knows), it also moves or
 * removes rows from today on whose session has moved or gone (`staleAgenda`). Idempotent; best effort (callers
 * ignore failures).
 */
export async function publish(data: GlanceData, input: GlanceInput, sessions: readonly SessionLike[], plan?: readonly SessionLike[]): Promise<void> {
  let c = cache.get(data);
  if (!c) {
    const glances = (await data.list('core_glances', { perPage: 200 })).items;
    const agenda = (await data.list('core_agenda', { perPage: 500 })).items.filter((r) => r.source_app === 'stride');
    c = { glances: [...glances], agenda: [...agenda] };
    cache.set(data, c);
  }
  const g = buildGlance(input);
  await upsert(data, 'core_glances', c.glances, c.glances.find((r) => r.app_id === 'stride' && r.key === g.key && r.date === g.date), { ...g });
  const keys = new Set<string>();
  for (const s of sessions) {
    const want = buildAgenda(s);
    keys.add(want.source_key);
    await upsert(data, 'core_agenda', c.agenda, c.agenda.find((r) => r.source_key === want.source_key), { ...want });
  }
  if (!plan) return;
  const { move, drop } = staleAgenda(c.agenda, plan, input.today, keys);
  for (const { row, want } of move) await upsert(data, 'core_agenda', c.agenda, row, { ...want });
  if (!data.delete) return;
  for (const row of drop) {
    await data.delete('core_agenda', row.id);
    const at = c.agenda.indexOf(row);
    if (at >= 0) c.agenda.splice(at, 1);
  }
}
