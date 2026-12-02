// Weather (SA-2026-011) pure helpers: record shapes, place and settings decisions, local-time
// formatting at the forecast's UTC offset, staleness (WX-8) and display ordering. No SDK, no DOM.

export const COLLECTIONS = {
  places: 'weather_places',
  settings: 'weather_settings',
  snapshots: 'weather_snapshots',
  alerts: 'weather_alerts',
  briefs: 'weather_briefs',
} as const;

export const FALLBACK = { name: 'Milford, MA', lat: 42.14, lon: -71.52 } as const;
const MIN = 60_000;
const HOUR = 60 * MIN;

export interface Place {
  id: string;
  name: string;
  lat: number;
  lon: number;
  current: boolean;
  source: 'gps' | 'fallback' | 'saved';
  located_at: string;
  version: number;
  deleted?: boolean;
  updated?: string;
}

export interface Settings {
  id: string;
  version: number;
  timezone: string;
  brief_enabled: boolean;
  brief_time: string;
  quiet_start: string;
  quiet_end: string;
  notify_warnings: boolean;
  notify_watches: boolean;
  notify_outlook: boolean;
}

export interface Hour {
  t: number;
  off: number;
  temp: number | null;
  feels: number | null;
  dew: number | null;
  rh: number | null;
  wind: number | null;
  gust: number | null;
  pop: number;
  qpf: number;
  snow: number;
  ice: number;
  thunder: number;
  type: PrecipType;
  short: string;
}

export type PrecipType = 'none' | 'rain' | 'snow' | 'mix' | 'ice';

export interface Day {
  date: string;
  wd: string;
  hi: number | null;
  lo: number | null;
  pop: number;
  rain: number;
  snow: number;
  snowCat: string;
  ice: number;
  thunder: number;
  gust: number;
  type: PrecipType;
  short: string;
  partial: boolean;
}

export interface Obs {
  t: number;
  station: string;
  text: string;
  temp: number | null;
  dew: number | null;
  rh: number | null;
  wind: number | null;
  gust: number | null;
  pressure: number | null;
  feels: number | null;
}

export interface Snapshot {
  id: string;
  place_name: string;
  fallback: boolean;
  fetched_at: string;
  issued_at: string;
  grid: { wfo: string; tz: string; station: string; offsetMin: number } | null;
  now: Obs | null;
  changes: { kind: string; at: number; text: string }[] | null;
  hourly: Hour[] | null;
  daily: Day[] | null;
  error: string;
}

export type AlertKind = 'warning' | 'watch' | 'advisory' | 'statement';

export interface Alert {
  id: string;
  event: string;
  kind: AlertKind;
  severity: string;
  headline: string;
  description: string;
  instruction: string;
  onset: string;
  ends: string;
  active: boolean;
  deleted?: boolean;
}

export interface BriefContent {
  date: string;
  place: string;
  fallback: boolean;
  tomorrow: { date: string; wd: string; hi: number; lo: number; pop: number; type: PrecipType; short: string; window: string; hourly: { t: number; off: number; temp: number; pop: number; type: PrecipType; wind: number; gust: number }[] } | null;
  week: { date: string; wd: string; hi: number; lo: number; type: PrecipType; pop: number; rain: number; snowCat: string; ice: number; short: string; change: { text: string; up: boolean } | null }[];
  alerts: { event: string; kind: AlertKind; headline: string; ends: string }[];
}

export interface Brief {
  id: string;
  date: string;
  title: string;
  body: string;
  content: BriefContent | null;
  sent_at: string;
}

// ---- place and settings ---------------------------------------------------------------------------

/** Rounds to 0.01° (~1 km): the only precision stored or sent to the mini PC (PRD §3.3, WX-7). */
export const roundCoord = (v: number): number => Math.round(v * 100) / 100;

export type PlaceWrite = { create: Omit<Place, 'id' | 'version'> } | { update: Partial<Place> } | null;

/**
 * What to write for the current place after asking the phone for its position (§3.3).
 * - A fix: write it if the place moved ≥ 0.01° or the stored fix is over 30 min old.
 * - No fix: keep a recent GPS place (the server falls back to Milford after 24 h); create the
 *   Milford fallback place if there is none.
 */
export function placeWrite(current: Place | null, fix: { lat: number; lon: number; timestamp: string } | null, nowMs: number): PlaceWrite {
  if (fix) {
    const lat = roundCoord(fix.lat);
    const lon = roundCoord(fix.lon);
    const located_at = fix.timestamp || new Date(nowMs).toISOString();
    if (!current) return { create: { name: 'Current location', lat, lon, current: true, source: 'gps', located_at } };
    const moved = current.lat !== lat || current.lon !== lon || current.source !== 'gps';
    const old = nowMs - (Date.parse(current.located_at) || 0) > 30 * MIN;
    return moved || old ? { update: { name: 'Current location', lat, lon, source: 'gps', located_at } } : null;
  }
  if (!current) return { create: { name: FALLBACK.name, lat: FALLBACK.lat, lon: FALLBACK.lon, current: true, source: 'fallback', located_at: new Date(nowMs).toISOString() } };
  return null;
}

export const DEFAULT_SETTINGS: Omit<Settings, 'id' | 'version' | 'timezone'> = {
  brief_enabled: true,
  brief_time: '19:00',
  quiet_start: '22:00',
  quiet_end: '07:00',
  notify_warnings: true,
  notify_watches: true,
  notify_outlook: true,
};

// ---- time -----------------------------------------------------------------------------------------

const pad = (n: number) => (n < 10 ? '0' : '') + n;

/** Wall-clock parts at a fixed UTC offset (minutes), as the server computes them. */
export function local(ms: number, offsetMin: number): { date: string; hour: number; minute: number; weekday: number } {
  const d = new Date(ms + offsetMin * MIN);
  return { date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, hour: d.getUTCHours(), minute: d.getUTCMinutes(), weekday: d.getUTCDay() };
}

/** "3 pm", "3:20 pm", "noon", "midnight". */
export function clock(ms: number, offsetMin: number): string {
  const l = local(ms, offsetMin);
  if (l.minute === 0 && l.hour === 12) return 'noon';
  if (l.minute === 0 && l.hour === 0) return 'midnight';
  return `${l.hour % 12 || 12}${l.minute ? ':' + pad(l.minute) : ''} ${l.hour < 12 ? 'am' : 'pm'}`;
}

/** "3p" style hour label for the hourly strip. */
export function hourLabel(ms: number, offsetMin: number): string {
  const h = local(ms, offsetMin).hour;
  if (h === 0) return '12a';
  if (h === 12) return '12p';
  return h < 12 ? `${h}a` : `${h - 12}p`;
}

/** "just now", "12 min ago", "3 h ago", "2 days ago". */
export function age(fromMs: number, nowMs: number): string {
  const m = Math.max(0, Math.round((nowMs - fromMs) / MIN));
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/**
 * WX-8: forecast stale after 2 h. Observations: airport (ASOS) stations report once an hour, so a
 * 30-min limit would mark them stale for half of every hour; they are labelled after 90 min.
 */
export const STALE = { forecast: 2 * HOUR, obs: 90 * MIN } as const;
export const isStale = (fromMs: number, nowMs: number, limitMs: number): boolean => !Number.isFinite(fromMs) || nowMs - fromMs > limitMs;

/** "Today", "Tomorrow" or the weekday, relative to the forecast's local date now. */
export function dayName(day: { date: string; wd: string }, nowMs: number, offsetMin: number): string {
  const today = local(nowMs, offsetMin).date;
  const tomorrow = local(nowMs + 24 * HOUR, offsetMin).date;
  if (day.date === today) return 'Today';
  if (day.date === tomorrow) return 'Tomorrow';
  return day.wd;
}

// ---- display --------------------------------------------------------------------------------------

export const TYPE_WORD: Record<PrecipType, string> = { none: 'Dry', rain: 'Rain', snow: 'Snow', mix: 'Wintry mix', ice: 'Freezing rain' };

const KIND_ORDER: Record<AlertKind, number> = { warning: 0, watch: 1, advisory: 2, statement: 3 };

/** Active alerts, most serious first, then soonest ending. */
export function orderAlerts(alerts: Alert[]): Alert[] {
  return alerts
    .filter((a) => a.active && !a.deleted)
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (Date.parse(a.ends) || Infinity) - (Date.parse(b.ends) || Infinity));
}

/** Precipitation summary for a day: "Rain 0.4 in", "Snow 3–6 in", "Ice 0.1 in", or the chance. */
export function dayPrecip(d: Pick<Day, 'type' | 'pop' | 'rain' | 'snowCat' | 'ice'>): string {
  if (d.pop < 20 || d.type === 'none') return d.pop >= 10 ? `${d.pop} %` : '';
  const parts = [`${TYPE_WORD[d.type]} ${d.pop} %`];
  if (d.snowCat && d.snowCat !== 'trace') parts.push(d.snowCat);
  else if (d.ice >= 0.01) parts.push(`ice ${d.ice} in`);
  else if (d.rain >= 0.05) parts.push(`${d.rain} in`);
  return parts.join(' · ');
}

/** The brief to show: the newest by date. */
export function latestBrief(briefs: Brief[]): Brief | null {
  return briefs.filter((b) => !(b as { deleted?: boolean }).deleted).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

/** "22:00" ↔ minutes; used to validate the settings form. */
export const validTime = (s: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
