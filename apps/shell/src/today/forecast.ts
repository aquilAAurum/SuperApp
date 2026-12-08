/**
 * Weather on Today (SA-2026-011 S2, D03 §C.1, THREAT_MODEL T-54, T-59, T-60). Pure rules: match a
 * timed agenda item (a Supra item or a phone-calendar event) to the 15-minute `core_forecast` slots it
 * overlaps, and say what that means in a few owner words. The forecast is a read-only mirror of what
 * the mini PC computed for the owner's place; matching happens on the phone only. Nothing here reads
 * or writes anything: no calendar title, location or attendee leaves the phone because of it.
 */
import { addDays, fmtClock, minutesOf, parseWhen, ymd, type AgendaItem } from './agenda.ts';

/** One 15-minute slot as the weather hooks write it (`weather-core.js` buildSlots). */
export interface ForecastSlot {
  /** Local start, `YYYY-MM-DDTHH:MM±HH:MM`. */
  t: string;
  temp: number | null;
  pop: number | null;
  /** none | rain | snow | mix | ice */
  type: string;
  sky: number | null;
  thunder: number | null;
  gust: number | null;
  out: string;
  out_why: string;
  drive: string;
  drive_why: string;
  /** Measurable precipitation in the slot (qpf + snow + ice, inches); absent when none (CA-17). */
  precip?: number;
}

export interface ForecastDay {
  date: string;
  issued_at: string;
  slots: ForecastSlot[];
}

export type WxGlyph = 'sun' | 'cloud' | 'rain' | 'snow' | 'wind' | 'storm';

export interface ItemForecast {
  /** Glyph for the compact line: a condition glyph, or `warning` when a drive verdict replaced it. */
  glyph: WxGlyph | 'warning';
  /** The compact line (Today row), never carries an "as of" stamp (CA-15). */
  text: string;
  /** Appended to the row's accessible name, e.g. `Weather: Rain 70%, 52 degrees.` */
  a11y: string;
  /** A drive warning replaced the outdoor line. */
  warn: boolean;
  /** The worst drive verdict on the way there (set when `warn`), for the Leave line wording (D03 §A.1). */
  verdict?: { verdict: string; why: string };
  /** Forecast older than 3 hours; `asOf` is `HH:MM`. */
  stale: boolean;
  asOf: string | null;
  /** The Event sheet card (D03 §C.1): full words, never a control. */
  card: { glyph: WxGlyph; condition: string; drive: { warn: boolean; text: string } | null; asOf: string | null };
}

export const STALE_AFTER_MS = 3 * 60 * 60 * 1000;
const SLOT_MIN = 15;
const SEVERITY: Record<string, number> = { ok: 0, heads_up: 1, likely: 2, warning: 3 };

const sev = (v: string | undefined) => (v ? (SEVERITY[v] ?? 1) : 0);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** `core_forecast` records (any shape the mirror hands back) → days; malformed slots are dropped. */
export function toForecastDays(records: readonly Record<string, unknown>[]): ForecastDay[] {
  const out: ForecastDay[] = [];
  for (const r of records) {
    if (r.deleted === true || typeof r.date !== 'string') continue;
    let slots: unknown = r.slots;
    if (typeof slots === 'string') {
      try {
        slots = JSON.parse(slots);
      } catch {
        slots = [];
      }
    }
    if (!Array.isArray(slots)) continue;
    const good: ForecastSlot[] = [];
    for (const s of slots as Record<string, unknown>[]) {
      if (!s || typeof s.t !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s.t)) continue;
      const precip = (num(s.qpf) ?? 0) + (num(s.snow) ?? 0) + (num(s.ice) ?? 0);
      good.push({
        ...(precip > 0 ? { precip } : {}),
        t: s.t,
        temp: num(s.temp),
        pop: num(s.pop),
        type: typeof s.type === 'string' ? s.type : 'none',
        sky: num(s.sky),
        thunder: num(s.thunder),
        gust: num(s.gust),
        out: typeof s.out === 'string' ? s.out : 'ok',
        out_why: typeof s.out_why === 'string' ? s.out_why : '',
        drive: typeof s.drive === 'string' ? s.drive : 'ok',
        drive_why: typeof s.drive_why === 'string' ? s.drive_why : '',
      });
    }
    out.push({ date: r.date, issued_at: typeof r.issued_at === 'string' ? r.issued_at : '', slots: good });
  }
  return out;
}

const slotStart = (s: ForecastSlot) => {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(s.t)!;
  return { day: m[1]!, min: Number(m[2]) * 60 + Number(m[3]) };
};

/** The slots of `day` that overlap [fromMin, toMin) (a zero-length span still hits the slot it falls in). */
function overlapping(days: readonly ForecastDay[], day: string, fromMin: number, toMin: number): ForecastSlot[] {
  const to = Math.max(toMin, fromMin + 1);
  const out: ForecastSlot[] = [];
  for (const d of days) {
    if (d.date !== day) continue;
    for (const s of d.slots) {
      const at = slotStart(s);
      if (at.day === day && at.min < to && at.min + SLOT_MIN > fromMin) out.push(s);
    }
  }
  return out;
}

/** Minutes of the drive buffer in front of `item` ("+25m drive" quick add), or 0. */
export function driveBufferMin(item: AgendaItem, items: readonly AgendaItem[]): number {
  const start = parseWhen(item.start);
  if (!start || start.min === null) return 0;
  for (const b of items) {
    if (b.source_app !== 'shell' || b.title !== `Drive: ${item.title}`) continue;
    const bs = parseWhen(b.start);
    const be = parseWhen(b.end);
    if (bs && be && bs.min !== null && be.min !== null && be.day === start.day && be.min === start.min && bs.day === start.day && bs.min < be.min) return be.min - bs.min;
  }
  return 0;
}

interface Condition {
  glyph: WxGlyph;
  /** Compact word for the Today row. */
  word: string;
  /** Full words for the Event sheet. */
  full: string;
  showPop: boolean;
}

function conditionOf(s: ForecastSlot): Condition {
  if ((s.thunder ?? 0) >= 20) return { glyph: 'storm', word: 'Storm', full: 'Thunderstorms', showPop: true };
  switch (s.type) {
    case 'rain':
      return { glyph: 'rain', word: 'Rain', full: 'Rain', showPop: true };
    case 'snow':
      return { glyph: 'snow', word: 'Snow', full: 'Snow', showPop: true };
    case 'mix':
      return { glyph: 'snow', word: 'Mix', full: 'Wintry mix', showPop: true };
    case 'ice':
      return { glyph: 'snow', word: 'Ice', full: 'Freezing rain', showPop: true };
  }
  if ((s.gust ?? 0) >= 25) return { glyph: 'wind', word: 'Windy', full: 'Windy', showPop: false };
  const sky = s.sky ?? 0;
  if (sky >= 70) return { glyph: 'cloud', word: 'Cloudy', full: 'Cloudy', showPop: false };
  if (sky >= 35) return { glyph: 'cloud', word: 'Partly cloudy', full: 'Partly cloudy', showPop: false };
  return { glyph: 'sun', word: 'Clear', full: 'Clear', showPop: false };
}

/** Owner words for a non-ok drive verdict, at most 36 characters (D03 §C.1). */
export function driveWords(verdict: string, why: string): string {
  if (!(verdict in SEVERITY)) return 'Check the drive';
  if (/ice|icy|freez|snow|sleet|mix|winter|blizzard|slip/i.test(why)) return 'Slippery roads: allow extra time';
  if (/fog|visib/i.test(why)) return 'Poor visibility: allow extra time';
  return 'Check the drive';
}

const clockOf = (iso: string): string | null => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : fmtClock(minutesOf(new Date(ms)));
};

/**
 * The weather for one agenda item, or null: all-day and untimed items, days beyond tomorrow and items
 * with no overlapping slot show nothing (D03 §C.1, no placeholder). `items` is the day's agenda, used
 * only to find a drive buffer.
 */
export function forecastFor(item: AgendaItem, days: readonly ForecastDay[], items: readonly AgendaItem[], now: Date, bufferMin = 0): ItemForecast | null {
  if (item.all_day || days.length === 0) return null;
  const start = parseWhen(item.start);
  if (!start || start.min === null) return null;
  const today = ymd(now);
  if (start.day !== today && start.day !== addDays(today, 1)) return null;
  const end = parseWhen(item.end);
  const endMin = end && end.min !== null && end.day === start.day && end.min > start.min ? end.min : end && end.day > start.day ? 24 * 60 : start.min;

  const wet = overlapping(days, start.day, start.min, endMin);
  if (wet.length === 0) return null;
  // The outdoor slot: the worst outdoor verdict across the item, then the likeliest precipitation.
  const slot = wet.reduce((a, b) => (sev(b.out) > sev(a.out) || (sev(b.out) === sev(a.out) && (b.pop ?? 0) > (a.pop ?? 0)) ? b : a));
  const cond = conditionOf(slot);

  // `bufferMin` is the owner's stored drive + prep time (Leave on time); the older "Drive: <title>" buffer item is the fallback.
  const buffer = bufferMin > 0 ? bufferMin : driveBufferMin(item, items);
  let drive: ForecastSlot | null = null;
  if (buffer > 0) {
    const road = overlapping(days, start.day, Math.max(0, start.min - buffer), endMin);
    drive = road.length ? road.reduce((a, b) => (sev(b.drive) > sev(a.drive) ? b : a)) : null;
  }
  const warn = drive !== null && drive.drive !== 'ok' && drive.drive !== '';
  const words = warn ? driveWords(drive!.drive, drive!.drive_why) : '';

  const day = days.find((d) => d.date === start.day);
  const issued = day?.issued_at ?? '';
  const issuedMs = Date.parse(issued);
  const stale = !Number.isNaN(issuedMs) && now.getTime() - issuedMs > STALE_AFTER_MS;
  const asOf = stale ? clockOf(issued) : null;

  const pop = slot.pop !== null && slot.pop >= 20 && cond.showPop ? Math.round(slot.pop) : null;
  const temp = slot.temp !== null ? `${Math.round(slot.temp)}°` : '';
  const popText = pop !== null ? ` ${pop}%` : '';
  const outdoor = `${cond.word}${popText}${temp ? ` · ${temp}` : ''}`;
  const spoken = `${cond.word}${popText}${slot.temp !== null ? `, ${Math.round(slot.temp)} degrees` : ''}`;

  const fullPop = pop !== null ? `, ${pop}% chance` : '';
  const card: ItemForecast['card'] = {
    glyph: cond.glyph,
    condition: `${cond.full}${fullPop}${temp ? ` · ${temp}` : ''}`,
    drive: !drive
      ? null
      : warn
        ? { warn: true, text: `${words.split(':')[0]}. Leave about ${buffer} min early.` }
        : { warn: false, text: 'no problems expected' },
    asOf,
  };

  return {
    glyph: warn ? 'warning' : cond.glyph,
    text: warn ? words : outdoor,
    a11y: warn ? `Drive warning: ${words.replace(': ', ', ')}.` : `Weather: ${spoken}.`,
    warn,
    ...(warn ? { verdict: { verdict: drive!.drive, why: drive!.drive_why } } : {}),
    stale,
    asOf,
    card,
  };
}
