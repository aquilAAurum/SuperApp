/**
 * Weather & environmental events on the Today agenda (SA-2026-017 CA-17..CA-20, D03 §D, THREAT_MODEL
 * T-60, T-108). Pure rules over read-only mirrors (`core_forecast`, `weather_alerts`): precipitation-start
 * markers, a Severe Weather banner and aurora/astronomy markers. Everything here is a calm, non-blocking
 * marker: it never occupies a time range, never deducts from free time or the focus window, and never
 * writes or posts anything. Nothing is stored except the three phone-local visibility flags.
 */
import { fmtClock, minutesOf, parseWhen, ymd } from './agenda.ts';
import { astroEventsOn } from './astronomy.ts';
import { STALE_AFTER_MS, type ForecastDay, type ForecastSlot } from './forecast.ts';

/** Phone-local visibility flags (CA-20); nothing syncs. */
export const PREF_WX_AGENDA = 'weather.agenda.v1';

export interface WxAgendaPrefs {
  precipStarts: boolean;
  severeWeather: boolean;
  astroEvents: boolean;
}

export const DEFAULT_WX_PREFS: WxAgendaPrefs = { precipStarts: true, severeWeather: true, astroEvents: true };

/** Stored JSON → prefs; anything missing or malformed stays at its default (shown). */
export function parseWxPrefs(raw: string | null | undefined): WxAgendaPrefs {
  try {
    const o = JSON.parse(raw ?? 'null') as Partial<Record<keyof WxAgendaPrefs, unknown>> | null;
    if (!o || typeof o !== 'object') return { ...DEFAULT_WX_PREFS };
    const pick = (k: keyof WxAgendaPrefs) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : true);
    return { precipStarts: pick('precipStarts'), severeWeather: pick('severeWeather'), astroEvents: pick('astroEvents') };
  } catch {
    return { ...DEFAULT_WX_PREFS };
  }
}

/** Where every weather marker leads (D03 §D.1). */
export const WEATHER_LINK = 'superapp://weather/';

export interface WxMarker {
  key: string;
  /** Minutes after midnight, or null for an all-day entry pinned at the top. */
  startMin: number | null;
  kind: 'precip' | 'astro' | 'aurora';
  glyph: 'rain' | 'snow' | 'star' | 'aurora';
  text: string;
  spoken: string;
}

// ---- CA-17: precipitation starts --------------------------------------------------------------------

const SLOT_MIN = 15;
/** A new onset needs at least this long dry after the last wet slot, so patchy drizzle is one marker. */
export const DEBOUNCE_MIN = 90;
const POP_MIN = 40;

const WET_TYPES = new Set(['rain', 'snow', 'mix', 'ice']);
const isWet = (s: ForecastSlot) => WET_TYPES.has(s.type) && ((s.pop ?? 0) >= POP_MIN || (s.precip ?? 0) > 0);

const TYPE: Record<string, { word: string; glyph: 'rain' | 'snow' }> = {
  rain: { word: 'Rain', glyph: 'rain' },
  snow: { word: 'Snow', glyph: 'snow' },
  ice: { word: 'Sleet', glyph: 'snow' },
  mix: { word: 'Mixed precipitation', glyph: 'snow' },
};

const minuteOfSlot = (s: ForecastSlot): number | null => {
  const w = parseWhen(s.t);
  return w && w.min !== null ? w.min : null;
};

/**
 * Dry → precipitation onsets in one day's 15-minute slots. A day that opens wet is ongoing weather, not
 * an onset. Stale forecasts (older than 3 h) and a missing day show nothing (D03 §D.1, no timestamp).
 */
export function detectPrecipStarts(day: ForecastDay | undefined, now: Date): WxMarker[] {
  if (!day || day.slots.length === 0) return [];
  const issued = Date.parse(day.issued_at);
  if (!Number.isNaN(issued) && now.getTime() - issued > STALE_AFTER_MS) return [];
  const slots = day.slots
    .map((s) => ({ s, min: minuteOfSlot(s) }))
    .filter((x): x is { s: ForecastSlot; min: number } => x.min !== null)
    .sort((a, b) => a.min - b.min);
  const out: WxMarker[] = [];
  let lastWetEnd: number | null = null;
  let prevWet = true; // the first slot has no predecessor: a day that opens wet has no onset
  slots.forEach(({ s, min }, idx) => {
    const wet = isWet(s);
    if (wet) {
      const dryLongEnough = lastWetEnd === null || min - lastWetEnd >= DEBOUNCE_MIN;
      if (idx > 0 && !prevWet && dryLongEnough) {
        const t = TYPE[s.type] ?? TYPE['rain']!;
        const pct = s.pop !== null && s.pop > 0 ? Math.round(s.pop / 10) * 10 : null;
        const pctText = pct !== null ? ` (${pct}%)` : '';
        out.push({
          key: `precip:${day.date}:${min}`,
          startMin: min,
          kind: 'precip',
          glyph: t.glyph,
          text: `${t.word} starts${pctText}`,
          spoken: `${t.word} starts at ${fmtClock(min)}${pct !== null ? `, ${pct} percent` : ''}. Opens Weather.`,
        });
      }
      lastWetEnd = min + SLOT_MIN;
    }
    prevWet = wet;
  });
  return out;
}

// ---- CA-18: severe weather ---------------------------------------------------------------------------

export interface WxAlert {
  id: string;
  event: string;
  kind: 'warning' | 'watch' | 'advisory' | 'statement';
  onsetMs: number | null;
  endsMs: number | null;
  capId: string;
}

const SEVERE = /hurricane|blizzard|winter storm|nor'?easter|severe thunderstorm|tornado|flood|high wind|ice storm|tropical storm|storm surge|extreme wind/i;
const RANK: Record<string, number> = { warning: 3, watch: 2, advisory: 1 };

const ts = (v: unknown): number | null => {
  const n = typeof v === 'string' && v ? Date.parse(v) : NaN;
  return Number.isNaN(n) ? null : n;
};

/** `weather_alerts` mirror records (any shape) → alerts; deleted and inactive records are dropped. */
export function toWxAlerts(records: readonly Record<string, unknown>[]): WxAlert[] {
  const out: WxAlert[] = [];
  for (const r of records) {
    if (r.deleted === true || r.active === false || typeof r.event !== 'string') continue;
    const kind = r.kind === 'warning' || r.kind === 'watch' || r.kind === 'advisory' ? r.kind : 'statement';
    out.push({
      id: String(r.id ?? r.cap_id ?? r.event),
      event: r.event,
      kind,
      onsetMs: ts(r.onset),
      endsMs: ts(r.ends),
      capId: typeof r.cap_id === 'string' ? r.cap_id : '',
    });
  }
  return out;
}

const cleanTitle = (s: string) => s.replace(/[^\x20-\x7e\u00a0-\uffff]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const dayBounds = (day: string): [number, number] => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
};

export interface SevereBanner {
  title: string;
  /** `Until Wed 9:00 PM` or `Active today`. */
  line: string;
  /** `+2 more` or ''. */
  more: string;
  spoken: string;
}

/** True for the alerts the banner and week marker cover; aurora statements and ended alerts are not. */
const covers = (a: WxAlert, day: string, nowMs: number): boolean => {
  if (a.kind === 'statement' || !SEVERE.test(a.event)) return false;
  if (a.endsMs !== null && a.endsMs <= nowMs) return false; // expired alerts vanish
  const [from, to] = dayBounds(day);
  return (a.onsetMs === null || a.onsetMs < to) && (a.endsMs === null || a.endsMs > from);
};

/** The one banner for `day`: the highest-severity covering alert, the rest counted (D03 §D.2). */
export function severeFor(day: string, alerts: readonly WxAlert[], nowMs: number): SevereBanner | null {
  const hits = alerts.filter((a) => covers(a, day, nowMs));
  if (hits.length === 0) return null;
  const top = hits.reduce((a, b) => ((RANK[b.kind] ?? 0) > (RANK[a.kind] ?? 0) ? b : a));
  const title = cleanTitle(top.event) || 'Severe weather';
  let line = 'Active today';
  let until = '';
  if (top.endsMs !== null) {
    const e = new Date(top.endsMs);
    line = `Until ${WEEKDAY[e.getDay()]} ${fmtClock(minutesOf(e))}`;
    const h = e.getHours() % 12 || 12;
    until = `, until ${WEEKDAY_LONG[e.getDay()]} ${h}${e.getMinutes() ? `:${String(e.getMinutes()).padStart(2, '0')}` : ''} ${e.getHours() < 12 ? 'AM' : 'PM'}`;
  }
  const extra = hits.length - 1;
  return { title, line, more: extra > 0 ? `+${extra} more` : '', spoken: `Severe weather: ${title}${until}. Opens Weather.` };
}

/** Week strip: does any severe alert touch `day`? */
export const hasSevere = (day: string, alerts: readonly WxAlert[], nowMs: number): boolean => alerts.some((a) => covers(a, day, nowMs));

// ---- CA-19: aurora and astronomy ----------------------------------------------------------------------

/** The mini PC stores a predicted geomagnetic storm as a `statement` alert `Aurora Kp N` (T-108). */
export const AURORA_ID = /^aurora:/;
const AURORA_EVENT = /^Aurora Kp ([5-9])$/;
export const KP_MIN = 5;

/** Aurora markers on `day` (phone-local). Only the validated integer Kp is rendered. */
export function auroraOn(day: string, alerts: readonly WxAlert[]): WxMarker[] {
  const out: WxMarker[] = [];
  for (const a of alerts) {
    if (!AURORA_ID.test(a.capId) || a.onsetMs === null) continue;
    const kp = AURORA_EVENT.exec(a.event);
    if (!kp) continue;
    const at = new Date(a.onsetMs);
    if (ymd(at) !== day) continue;
    const min = minutesOf(at);
    out.push({
      key: `aurora:${day}:${min}`,
      startMin: min,
      kind: 'aurora',
      glyph: 'aurora',
      text: `Possible Northern Lights (Kp ${kp[1]})`,
      spoken: `Possible Northern Lights, Kp ${kp[1]}, around ${fmtClock(min)}. Opens Weather.`,
    });
  }
  return out;
}

/** Offline ephemeris markers for `day`. */
export function astroMarkers(day: string): WxMarker[] {
  return astroEventsOn(day).map((e) => ({
    key: `astro:${e.day}:${e.name}`,
    startMin: e.min,
    kind: 'astro' as const,
    glyph: 'star' as const,
    text: e.name,
    spoken: `${e.name}${e.min !== null ? `, ${fmtClock(e.min)}` : ''}${e.note ? `. ${e.note}` : ''}. Opens Weather.`,
  }));
}

// ---- CA-20: assembly -----------------------------------------------------------------------------------

export interface WxDay {
  banner: SevereBanner | null;
  /** All-day entries, pinned at the top. */
  allDay: WxMarker[];
  /** Timed markers, ascending. */
  timed: WxMarker[];
}

/** Everything the agenda shows for `day`, with each category gated by its own toggle. */
export function wxDay(day: string, forecast: readonly ForecastDay[], alerts: readonly WxAlert[], prefs: WxAgendaPrefs, now: Date): WxDay {
  const markers: WxMarker[] = [];
  if (prefs.precipStarts) markers.push(...detectPrecipStarts(forecast.find((f) => f.date === day), now));
  if (prefs.astroEvents) markers.push(...astroMarkers(day), ...auroraOn(day, alerts));
  return {
    banner: prefs.severeWeather ? severeFor(day, alerts, now.getTime()) : null,
    allDay: markers.filter((m) => m.startMin === null),
    timed: markers.filter((m) => m.startMin !== null).sort((a, b) => a.startMin! - b.startMin!),
  };
}
