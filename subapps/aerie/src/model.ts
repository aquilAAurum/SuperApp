// The Aerie (SA-2026-014 R1 S4) pure helpers: record shapes, section mapping, day grouping, the
// pinned alert, link-out decision (API 1.7, I-3), settings normalisation, status words and the
// header's stale/offline text. No SDK, no DOM, no network (the app only reads aerie_* records).

export const COLLECTIONS = {
  items: 'aerie_items',
  feeds: 'aerie_feeds',
  settings: 'aerie_settings',
} as const;

export const SECTIONS = ['town', 'news', 'meetings'] as const;
export type Section = (typeof SECTIONS)[number];
export const SECTION_LABEL: Record<Section, string> = { town: 'Town', news: 'News', meetings: 'Meetings' };

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** An alert pins while it is at most this old (the server's glance window, AE-18). */
export const ALERT_MS = DAY;
/** More than ~2 missed polls of the slowest R1 source: say "Offline" (B.3). */
export const STALE_MS = 3 * HOUR;
/** Direct `launcher.open` limits: API 1.7 takes https up to 2048, older shells up to 128 (I-3, T-44). */
export const LONG_LINK_API = '1.7';
export const SHORT_LINK_MAX = 128;
export const LINK_MAX = 2048;

export interface AerieItem {
  id: string;
  source: string;
  source_name: string;
  section: string;
  kind: string;
  title: string;
  excerpt?: string;
  link?: string;
  link_host?: string;
  via?: string;
  published_at: string;
  fetched_at?: string;
  starts_at?: string;
  alert_level?: string;
  also_in?: { name: string; link?: string }[] | string | null;
  expires_at?: string;
  deleted?: boolean;
}

export interface AerieFeed {
  id: string;
  /** The digest_sources id items point at (`aerie_items.source`); differs from `id` on real PocketBase. */
  source?: string;
  name: string;
  section: string;
  status: string;
  last_checked?: string;
  last_ok?: string;
  items?: number;
  last_error?: string;
  deleted?: boolean;
}

/** The id a feed is hidden by: items carry the source id, not the projected feed record id. */
export const feedSourceId = (f: Pick<AerieFeed, 'id' | 'source'>): string => f.source || f.id;

export interface Settings {
  id: string;
  sections: Record<Section, boolean>;
  hidden_sources: string[];
  alert_push: 'off' | 'nudge';
  quiet_start: string;
  quiet_end: string;
  town: string;
}

/** What the app writes on first save when no settings record exists (§8.4 defaults). */
export const DEFAULT_SETTINGS = {
  sections: { town: true, news: true, meetings: true },
  hidden_sources: [] as string[],
  alert_push: 'nudge' as const,
  quiet_start: '22:00',
  quiet_end: '07:00',
  town: 'Milford, MA',
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parseJson(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return null;
  }
}

/** Reads a stored settings record defensively: unknown or malformed values fall back to the defaults. */
export function normalizeSettings(raw: Record<string, unknown> | null | undefined): Settings {
  const r = raw ?? {};
  const secRaw = parseJson(r.sections);
  const sections = { ...DEFAULT_SETTINGS.sections };
  if (isRecord(secRaw)) for (const s of SECTIONS) if (typeof secRaw[s] === 'boolean') sections[s] = secRaw[s] as boolean;
  const hiddenRaw = parseJson(r.hidden_sources);
  const hidden = Array.isArray(hiddenRaw) ? [...new Set(hiddenRaw.filter((x): x is string => typeof x === 'string' && x.length > 0))].slice(0, 50) : [];
  const time = (v: unknown, d: string) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);
  return {
    id: typeof r.id === 'string' ? r.id : '',
    sections,
    hidden_sources: hidden,
    alert_push: r.alert_push === 'off' ? 'off' : 'nudge', // Q-4: there is no "alert" value
    quiet_start: time(r.quiet_start, DEFAULT_SETTINGS.quiet_start),
    quiet_end: time(r.quiet_end, DEFAULT_SETTINGS.quiet_end),
    town: typeof r.town === 'string' && r.town ? r.town.slice(0, 60) : DEFAULT_SETTINGS.town,
  };
}

/** Adds or removes a source id in the hidden list (kept to 50). */
export function toggleHidden(hidden: string[], id: string, hide: boolean): string[] {
  const rest = hidden.filter((x) => x !== id);
  return hide ? [...rest, id].slice(0, 50) : rest;
}

const ms = (iso: string | undefined | null): number => {
  const t = Date.parse(String(iso ?? ''));
  return Number.isFinite(t) ? t : 0;
};

/** The item's own time: when it was published (falls back to when it was fetched). */
export const itemTime = (it: AerieItem): number => ms(it.published_at) || ms(it.fetched_at);

/** Town, News or Meetings for an item (§7.6). Section first; the kind decides only when the section is unknown. */
export function sectionOf(it: Pick<AerieItem, 'section' | 'kind'>): Section {
  switch (it.section) {
    case 'town':
    case 'alerts':
    case 'library':
    case 'schools':
      return 'town';
    case 'meetings':
    case 'events':
      return 'meetings';
    case 'news':
    case 'community':
    case 'jobs':
      return 'news';
    default:
      return it.kind === 'alert' ? 'town' : it.kind === 'meeting' || it.kind === 'agenda' || it.kind === 'event' || it.kind === 'video' ? 'meetings' : 'news';
  }
}

export const isSection = (s: string): s is Section => (SECTIONS as readonly string[]).includes(s);

/** Items the owner may see: not deleted, not expired, source not hidden, section not switched off. */
export function visibleItems(items: AerieItem[], settings: Settings, nowMs: number): AerieItem[] {
  const hidden = new Set(settings.hidden_sources);
  return items
    .filter((it) => !it.deleted && !hidden.has(it.source) && settings.sections[sectionOf(it)] && !(ms(it.expires_at) && ms(it.expires_at) < nowMs))
    .sort((a, b) => itemTime(b) - itemTime(a) || a.id.localeCompare(b.id));
}

/** The active town alert to pin (at most 24 h old, urgent first, then newest), or null. */
export function activeAlert(visible: AerieItem[], nowMs: number): AerieItem | null {
  let best: AerieItem | null = null;
  for (const it of visible) {
    if (it.kind !== 'alert' || sectionOf(it) !== 'town') continue;
    const t = itemTime(it);
    if (!t || nowMs - t > ALERT_MS || t > nowMs + HOUR) continue;
    if (!best || (it.alert_level === 'urgent' && best.alert_level !== 'urgent') || (it.alert_level === best.alert_level && t > itemTime(best))) best = it;
  }
  return best;
}

/** The list for one section: its items newest first, without the pinned alert (shown in the banner). */
export function sectionItems(visible: AerieItem[], section: Section, pinned: AerieItem | null): AerieItem[] {
  return visible.filter((it) => sectionOf(it) === section && it.id !== pinned?.id);
}

// ---- time and day labels (formatted by hand: no locale or ICU differences) ---------------------------

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function clock(t: number): string {
  const d = new Date(t);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

const dayKey = (t: number): string => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** `Today`, `Yesterday`, else `Mon 7 Dec`. */
export function dayLabel(t: number, nowMs: number): string {
  const key = dayKey(t);
  if (key === dayKey(nowMs)) return 'Today';
  if (key === yesterdayKey(nowMs)) return 'Yesterday';
  const d = new Date(t);
  return `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
}

function yesterdayKey(nowMs: number): string {
  const d = new Date(nowMs);
  d.setDate(d.getDate() - 1);
  return dayKey(d.getTime());
}

/** `Tue, 8 Dec, 2:15 PM` for the item sheet. */
export function fullDate(t: number): string {
  const d = new Date(t);
  return `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}, ${clock(t)}`;
}

export interface DayGroup {
  key: string;
  label: string;
  items: AerieItem[];
}

/** Groups an already newest-first list by local day. */
export function groupByDay(items: AerieItem[], nowMs: number): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const it of items) {
    const t = itemTime(it);
    const key = t ? dayKey(t) : 'undated';
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(it);
    else groups.push({ key, label: t ? dayLabel(t, nowMs) : 'Earlier', items: [it] });
  }
  return groups;
}

/** `5 min ago`, `3 h ago`, `2 days ago`. */
export function age(t: number, nowMs: number): string {
  const d = Math.max(0, nowMs - t);
  if (d < HOUR) return `${Math.max(1, Math.round(d / MIN))} min ago`;
  if (d < DAY) return `${Math.round(d / HOUR)} h ago`;
  const days = Math.round(d / DAY);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

/** The newest `fetched_at` among the feeds (or items), as epoch ms, or 0. */
export function lastUpdate(feeds: AerieFeed[], items: AerieItem[]): number {
  let t = 0;
  for (const f of feeds) if (!f.deleted) t = Math.max(t, ms(f.last_checked), ms(f.last_ok));
  if (!t) for (const it of items) if (!it.deleted) t = Math.max(t, ms(it.fetched_at));
  return t;
}

/** Header text: `Updated 08:40`, `Offline · updated 3 h ago` (shell offline or stale), or `Not updated yet`. */
export function headerStatus(updatedMs: number, nowMs: number, offline: boolean): { text: string; offline: boolean } {
  if (!updatedMs) return { text: offline ? 'Offline' : 'Not updated yet', offline };
  if (offline || nowMs - updatedMs > STALE_MS) return { text: `Offline · updated ${age(updatedMs, nowMs)}`, offline: true };
  return { text: `Updated ${clock(updatedMs)}`, offline: false };
}

/** Empty-section copy (B.3): the section name, and the last check when known. */
export function emptyText(section: Section): string {
  return `Nothing new in ${SECTION_LABEL[section]} this week.`;
}

// ---- link-out (SA-2026-014 §7.10; D03 §C.8; I-3) ------------------------------------------------------

export function hostOf(link: string | undefined, fallback?: string): string {
  try {
    const u = new URL(String(link ?? ''));
    if (u.protocol === 'https:' && u.hostname) return u.hostname.replace(/^www\./, '');
  } catch {
    // fall through
  }
  return String(fallback ?? '').replace(/^www\./, '');
}

/** The hostname, cut in the middle past `max` characters (the full host stays in the accessible name). */
export function shortHost(host: string, max = 28): string {
  if (host.length <= max) return host;
  const keep = max - 1;
  const head = Math.ceil(keep / 2);
  return `${host.slice(0, head)}…${host.slice(host.length - (keep - head))}`;
}

export const isGoogleNews = (host: string): boolean => host === 'news.google.com';

/** Compares `1.7`-style versions. Unknown or malformed → 0 (the oldest shell). */
export function apiAtLeast(version: string | undefined, min: string): boolean {
  const p = (v: string | undefined) => {
    const m = /^(\d+)\.(\d+)/.exec(String(v ?? ''));
    return m ? [Number(m[1]), Number(m[2])] : [0, 0];
  };
  const [a1, a2] = p(version);
  const [b1, b2] = p(min);
  return a1! > b1! || (a1 === b1 && a2! >= b2!);
}

export type LinkAction =
  | { kind: 'open'; url: string; label: string; name: string }
  | { kind: 'share'; url: string; label: string; name: string; helper: string }
  | { kind: 'too-long'; label: string; name: string; helper: string }
  | { kind: 'none' };

/**
 * What the sheet's primary button does. https only. On API 1.7+ shells every link up to 2048 characters
 * opens directly; older shells open links up to 128 and offer Share link beyond that (I-3, T-44, T-81).
 */
export function linkAction(it: Pick<AerieItem, 'link' | 'link_host'>, apiVersion: string | undefined, launcherRefused = false): LinkAction {
  const url = String(it.link ?? '');
  if (!url) return { kind: 'none' };
  const host = hostOf(url, it.link_host);
  if (!url.startsWith('https://') || !host) return { kind: 'none' };
  const label = isGoogleNews(host) ? 'Open via Google News' : `Open at ${shortHost(host)}`;
  const name = isGoogleNews(host) ? 'Open via Google News' : `Open at ${host}`;
  if (url.length > LINK_MAX) return { kind: 'too-long', label: 'This link is too long to open.', name: 'This link is too long to open.', helper: '' };
  const direct = !launcherRefused && (apiAtLeast(apiVersion, LONG_LINK_API) || url.length <= SHORT_LINK_MAX);
  if (direct) return { kind: 'open', url, label, name };
  return { kind: 'share', url, label: 'Share link', name: 'Share link', helper: "This version of Supra can't open long links directly." };
}

/** `also_in` as a list of names (the column is JSON; it may arrive as text). */
export function alsoIn(it: Pick<AerieItem, 'also_in'>): string[] {
  const v = parseJson(it.also_in);
  return Array.isArray(v) ? v.map((x) => (isRecord(x) && typeof x.name === 'string' ? x.name : '')).filter(Boolean).slice(0, 5) : [];
}

// ---- sources (the Sources view) -----------------------------------------------------------------------

/** A status in words, never only a colour (B.3). */
export function statusWord(f: Pick<AerieFeed, 'status' | 'last_ok' | 'last_error'>, nowMs: number): string {
  switch (f.status) {
    case 'working':
      return 'working';
    case 'failing': {
      const t = ms(f.last_ok);
      const since = t ? ` since ${dayLabel(t, nowMs) === 'Today' ? 'today' : dayLabel(t, nowMs) === 'Yesterday' ? 'yesterday' : WD[new Date(t).getDay()]}` : '';
      return `failing${since}${f.last_error ? ` (${f.last_error.slice(0, 40)})` : ''}`;
    }
    case 'no_feed':
      return 'no feed found';
    default:
      return 'waiting for the first check';
  }
}

// ---- links from Supra (superapp://aerie/item/<id>, /section/<name>) -----------------------------------

export type Route = { kind: 'item'; id: string } | { kind: 'section'; section: Section } | null;

/** Parses the route the shell hands over for a deep link (`/item/:id`, `/section/:name`). */
export function parseRoute(route: string | undefined): Route {
  const path = String(route ?? '').split(/[?#]/)[0]!;
  const item = /^\/item\/([A-Za-z0-9_-]{1,64})\/?$/.exec(path);
  if (item) return { kind: 'item', id: item[1]! };
  const sec = /^\/section\/([a-z]+)\/?$/.exec(path);
  if (sec && isSection(sec[1]!)) return { kind: 'section', section: sec[1] as Section };
  return null;
}
