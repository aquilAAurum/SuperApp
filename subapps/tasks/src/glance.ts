// Today glance projection (SA-2026-018, D18). The glance carries a count and at most one task title:
// never serials, notes, issue text or contractor details (C.9). Pure builder plus a small publisher that
// takes the data API as a parameter so it is testable without the bridge.
import { sanitizeText } from './model.ts';

export const GLANCE_KEY = 'today';
const LINK = 'superapp://tasks/today';

export interface GlanceInput {
  today: string;
  /** Open tasks planned for today. */
  count: number;
  /** Title of the first task (optional, plain). */
  firstTitle?: string;
}

export interface GlanceRecord {
  app_id: 'tasks';
  key: string;
  date: string;
  title: string;
  value: number;
  unit: string;
  detail: string;
  deep_link: string;
}

export function buildGlance(i: GlanceInput): GlanceRecord {
  const first = sanitizeText(i.firstTitle ?? '', { max: 80 });
  const detail = i.count === 0 ? 'Nothing planned today.' : first ? `Next: ${first}` : `${i.count} planned`;
  return { app_id: 'tasks', key: GLANCE_KEY, date: i.today, title: 'Home Director', value: i.count, unit: i.count === 1 ? 'task' : 'tasks', detail: detail.slice(0, 120), deep_link: LINK };
}

interface Rec {
  id: string;
  [k: string]: unknown;
}
export interface GlanceData {
  list(collection: string, opts?: { perPage?: number }): Promise<{ items: Rec[] }>;
  create(collection: string, data: Record<string, unknown>): Promise<{ record: Rec }>;
  update(collection: string, id: string, data: Record<string, unknown>): Promise<{ record: Rec }>;
}

const same = (a: Rec, want: Record<string, unknown>): boolean => Object.entries(want).every(([k, v]) => (a[k] ?? undefined) === v);
const cache = new WeakMap<GlanceData, Rec[]>();

/** Upserts today's glance. Idempotent; best effort (callers ignore failures). */
export async function publish(data: GlanceData, input: GlanceInput): Promise<void> {
  let rows = cache.get(data);
  if (!rows) {
    rows = [...(await data.list('core_glances', { perPage: 200 })).items];
    cache.set(data, rows);
  }
  const want = { ...buildGlance(input) } as Record<string, unknown>;
  const existing = rows.find((r) => r.app_id === 'tasks' && r.key === GLANCE_KEY && r.date === input.today);
  if (!existing) rows.push((await data.create('core_glances', want)).record);
  else if (!same(existing, want)) {
    const r = await data.update('core_glances', existing.id, want);
    const at = rows.indexOf(existing);
    if (at >= 0) rows[at] = { ...existing, ...r.record };
  }
}
