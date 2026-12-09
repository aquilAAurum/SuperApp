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

// --- Glanceable snapshot (ADR-021, T-96, T-97) ---

/**
 * The only record that leaves SQLCipher in plaintext, for the Android widget and status chip. Exactly four
 * keys (allowlist): no notes, location, attendees, contacts or item id (T-96).
 */
export interface GlanceableSnapshot {
  nextTitle: string;
  /** 12-hour clock, e.g. "3:00 PM". */
  timeLabel: string;
  /** 12-hour leave-by clock, only when it is still in the future. */
  leaveBy?: string;
  /** Epoch milliseconds as a string. */
  updatedAt: string;
}

export const GLANCEABLE_KEYS = ['nextTitle', 'timeLabel', 'leaveBy', 'updatedAt'] as const;
export const MAX_GLANCE_TITLE = 60;

/** The four fields plus the start instant native needs to auto-clear (epoch ms; not sensitive). */
export interface GlanceableUpdate {
  snapshot: GlanceableSnapshot;
  startMs: number;
}

// Control characters and bidi controls/isolates are removed so a title cannot reorder the widget text.
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

export function cleanGlanceTitle(raw: string): string {
  return Array.from(raw.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, MAX_GLANCE_TITLE)
    .join('')
    .trim();
}

const clock12 = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
};

/** The single next upcoming timed block (phone-calendar events excluded, T-54), or null when none is due. */
export function buildGlanceable(items: readonly AgendaItem[], now: Date, leaveMinutes: (item: AgendaItem) => number | null = () => null): GlanceableUpdate | null {
  const nowMs = now.getTime();
  let best: { item: AgendaItem; startMs: number } | null = null;
  for (const i of items) {
    if (i.deleted || i.kind !== 'event' || i.all_day || i.source_app === CALENDAR_SOURCE) continue;
    if (i.status && i.status !== 'open') continue;
    const w = parseWhen(i.start);
    if (!w || w.min === null) continue;
    const [y, m, d] = w.day.split('-').map(Number);
    const startMs = new Date(y!, m! - 1, d!, Math.floor(w.min / 60), w.min % 60).getTime();
    if (!Number.isFinite(startMs) || startMs <= nowMs) continue;
    if (!best || startMs < best.startMs) best = { item: i, startMs };
  }
  if (!best) return null;
  const title = cleanGlanceTitle(best.item.title);
  if (!title) return null;
  const snapshot: GlanceableSnapshot = { nextTitle: title, timeLabel: clock12(best.startMs), updatedAt: String(nowMs) };
  const mins = leaveMinutes(best.item);
  if (mins !== null && Number.isFinite(mins) && best.startMs - mins * 60_000 > nowMs) snapshot.leaveBy = clock12(best.startMs - mins * 60_000);
  return { snapshot, startMs: best.startMs };
}

/** Lock-screen (public) chip text: a time and nothing else (T-97). */
export function chipPublicText(s: GlanceableSnapshot): string {
  return s.leaveBy ? `Leave ${s.leaveBy}` : `Next at ${s.timeLabel}`;
}

/** Defence in depth at the native boundary: only the four allowlisted keys, with bounded strings. */
export function sanitizeGlanceable(s: GlanceableSnapshot): GlanceableSnapshot {
  const out: GlanceableSnapshot = { nextTitle: cleanGlanceTitle(String(s.nextTitle ?? '')), timeLabel: String(s.timeLabel ?? '').slice(0, 12), updatedAt: String(s.updatedAt ?? '').slice(0, 20) };
  if (s.leaveBy) out.leaveBy = String(s.leaveBy).slice(0, 12);
  return out;
}
