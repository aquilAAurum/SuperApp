/**
 * Today snapshot (Refresh R3 S2, I-9). A small copy of what Today showed last, kept in the phone's
 * Keystore-backed secure storage, so a cold start can paint Today before the encrypted database and
 * the server are ready. Live data replaces it moments later. Phone calendar events are never in it
 * (they stay in memory only, T-54); it is cleared on sign-out.
 */
import { addDays, parseWhen, ymd, type AgendaItem, type Glance } from './agenda.ts';
import { CALENDAR_SOURCE } from '../calendar/device.ts';

export const SECRET_SNAPSHOT = 'superapp.today.snapshot';
const VERSION = 1;
/** Secure storage holds small values; Today needs far less than this. */
export const MAX_SNAPSHOT_CHARS = 60_000;

export interface Snapshot {
  items: AgendaItem[];
  glances: Glance[];
}

const KEEP: (keyof AgendaItem)[] = ['id', 'kind', 'title', 'start', 'end', 'all_day', 'status', 'priority', 'source_app', 'deep_link', 'person', 'notes', 'category', 'commitment'];
const slim = (i: AgendaItem) => Object.fromEntries(KEEP.filter((k) => i[k] !== undefined).map((k) => [k, i[k]])) as unknown as AgendaItem;

/** What Today needs at start: today's and tomorrow's items, plus open tasks and reach-outs from before. */
export function snapshotOf(items: readonly AgendaItem[], glances: readonly Glance[], now: Date): string {
  const today = ymd(now);
  const tomorrow = addDays(today, 1);
  const keep = items
    .filter((i) => !i.deleted && i.source_app !== CALENDAR_SOURCE)
    .filter((i) => {
      const d = parseWhen(i.start)?.day;
      if (!d) return false;
      if (d === today || d === tomorrow) return true;
      return d < today && (i.kind === 'task' || i.kind === 'reminder') && (!i.status || i.status === 'open');
    })
    .sort((a, b) => (b.start > a.start ? 1 : -1))
    .map(slim);
  const g = glances.filter((x) => x.date === today && !x.deleted);
  let n = keep.length;
  let json: string;
  // Newest first, so if the cap bites the oldest overdue items go.
  do {
    json = JSON.stringify({ v: VERSION, day: today, items: keep.slice(0, n), glances: g });
    n = Math.floor(n * 0.8);
  } while (json.length > MAX_SNAPSHOT_CHARS && n > 0);
  return json.length > MAX_SNAPSHOT_CHARS ? JSON.stringify({ v: VERSION, day: today, items: [], glances: [] }) : json;
}

/** The snapshot, if it is from today and well formed; otherwise null (a stale day is never shown). */
export function readSnapshot(raw: string | null, now: Date): Snapshot | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { v?: number; day?: string; items?: unknown; glances?: unknown };
    if (s.v !== VERSION || s.day !== ymd(now) || !Array.isArray(s.items) || !Array.isArray(s.glances)) return null;
    const items = (s.items as AgendaItem[]).filter((i) => i && typeof i.id === 'string' && typeof i.title === 'string' && typeof i.start === 'string' && i.source_app !== CALENDAR_SOURCE);
    return { items, glances: s.glances as Glance[] };
  } catch {
    return null;
  }
}
