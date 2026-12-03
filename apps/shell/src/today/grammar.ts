/**
 * Quick-add grammar (Refresh R2 S2, SA-2026-010 I-14). Deterministic and local: it reads a few
 * phrases out of what you type and leaves the rest as the title. No model, no network.
 *
 *   "Dentist tomorrow 3:30pm for 45m +15m drive #partner"
 *   "call Ava friday"          → a task linked to Ava's contact card
 *   "remind me to pay rent 5pm" → a reminder
 *   "focus 2h"                 → a focus block
 */
import { addDays, ymd, type AgendaCategory, type AgendaKind } from './agenda.ts';

export interface Person {
  id: string;
  displayName: string;
  /** Lower-cased email addresses (calendar attendees are matched on these). */
  emails?: string[];
}

export interface Parsed {
  /** What remains after the recognised phrases are taken out. */
  title: string;
  kind: Exclude<AgendaKind, 'date'> | null;
  day: string | null;
  timeMin: number | null;
  durationMin: number | null;
  buffer: { minutes: number; label: 'Drive' | 'Prep' } | null;
  category: AgendaCategory | null;
  fyi: boolean;
  person: Person | null;
  /** What was understood, in order, for the chips under the input. */
  chips: string[];
  /** "550 cal chicken & rice": food for EatWell, opened prefilled for the owner to confirm (SA-2026-005 M5-13). */
  calories: Calories | null;
}

export type MealWord = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface Calories {
  kcal: number;
  /** From a meal word in the text; null lets EatWell pick by the hour. */
  meal: MealWord | null;
  /** The rest of the text, ≤ 120 characters (EatWell's description limit). */
  description: string;
}

const CAL = /(?:^|\s)(\d{2,5})\s?(?:kcal|cals?|calories)(?=\s|$)(?!\s+(?:st|street|ave|avenue|rd|road|blvd|dr|drive|ln|lane)\b)/i;
const MEAL_WORD = /(?:^|\s)(breakfast|lunch|dinner|snacks?)(?=\s|$)/i;

/** Calories in quick add text, or null. 10–10,000 kcal; "5 Cal St" or "550 Cal Ave" is an address, not food. */
export function parseCalories(text: string): Calories | null {
  const m = CAL.exec(text);
  if (!m) return null;
  const kcal = Number(m[1]);
  if (kcal < 10 || kcal > 10_000) return null;
  let rest = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
  const w = MEAL_WORD.exec(rest);
  const meal = w ? (w[1]!.toLowerCase().replace(/s$/, '') as MealWord) : null;
  if (w) rest = rest.slice(0, w.index) + ' ' + rest.slice(w.index + w[0].length);
  return { kcal, meal, description: rest.replace(/\s+/g, ' ').trim().slice(0, 120) };
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const TAGS: Record<string, AgendaCategory> = { you: 'you', me: 'you', partner: 'partner', kid1: 'kid1', kid2: 'kid2', family: 'family', fyi: 'fyi' };
const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const durLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

/** `"45m"`, `"1h"`, `"1h30"`, `"1.5h"`, `"90 min"` → minutes, or null. */
function minutes(s: string): number | null {
  const t = s.toLowerCase().replace(/\s+/g, '');
  let m = /^(\d+(?:\.\d+)?)h(?:(\d{1,2})m?)?$/.exec(t);
  if (m) return Math.round(Number(m[1]) * 60) + Number(m[2] ?? 0);
  m = /^(\d+)(?:m|min|mins|minutes)$/.exec(t);
  if (m) return Number(m[1]);
  m = /^(\d+)(?:hr|hrs|hour|hours)$/.exec(t);
  return m ? Number(m[1]) * 60 : null;
}

/** First-name or full-name match, case-insensitive; null when no one or several match. */
export function matchPerson(name: string, people: readonly Person[]): Person | null {
  const q = name.trim().toLowerCase();
  if (q.length < 2) return null;
  const full = people.filter((p) => p.displayName.toLowerCase() === q);
  if (full.length === 1) return full[0]!;
  const starts = people.filter((p) => p.displayName.toLowerCase().startsWith(q + ' ') || p.displayName.toLowerCase() === q);
  return starts.length === 1 ? starts[0]! : null;
}

export function parseQuickAdd(text: string, now: Date, people: readonly Person[] = []): Parsed {
  let rest = ` ${text.trim()} `;
  const out: Parsed = { title: '', kind: null, day: null, timeMin: null, durationMin: null, buffer: null, category: null, fyi: false, person: null, chips: [], calories: parseCalories(text) };
  const take = (re: RegExp, fn: (m: RegExpExecArray) => boolean) => {
    const m = re.exec(rest);
    if (m && fn(m)) rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length);
  };
  const today = ymd(now);

  // #tags → category (#fyi also marks it passive).
  take(/\s#(you|me|partner|kid1|kid2|family|fyi)\b/i, (m) => {
    out.category = TAGS[m[1]!.toLowerCase()]!;
    out.fyi = out.category === 'fyi';
    return true;
  });
  // +15m drive / +10 min prep → a buffer block before it.
  take(/\s\+\s?(\d+\s?(?:m|min|mins|h))\s+(drive|driving|travel|prep)\b/i, (m) => {
    const n = minutes(m[1]!);
    if (!n || n > 240) return false;
    out.buffer = { minutes: n, label: /prep/i.test(m[2]!) ? 'Prep' : 'Drive' };
    return true;
  });
  // for 45m / for 1h30
  take(/\sfor\s+(\d+(?:\.\d+)?\s?(?:h(?:\d{1,2}m?)?|hr|hrs|hours?|m|min|mins|minutes))\b/i, (m) => {
    const n = minutes(m[1]!);
    if (!n || n > 12 * 60) return false;
    out.durationMin = n;
    return true;
  });
  // Day: today / tomorrow / weekday names (next one, today included).
  take(/\s(today|tonight|tomorrow|tmrw|tmr)\b/i, (m) => {
    out.day = /^to(day|night)$/i.test(m[1]!) ? today : addDays(today, 1);
    if (/tonight/i.test(m[1]!) && out.timeMin === null) out.timeMin = null;
    return true;
  });
  if (!out.day)
    take(/\s(?:on\s+)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday|rsday)?\b/i, (m) => {
      const idx = WEEKDAYS.findIndex((w) => w.startsWith(m[1]!.toLowerCase().slice(0, 3)));
      if (idx < 0) return false;
      out.day = addDays(today, (idx - now.getDay() + 7) % 7);
      return true;
    });
  // Time: noon / 3pm / 3:30pm / at 15:30.
  take(/\s(?:at\s+)?(noon|midday)\b/i, () => {
    out.timeMin = 12 * 60;
    return true;
  });
  if (out.timeMin === null)
    take(/\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s?(am|pm)\b/i, (m) => {
      let h = Number(m[1]);
      const min = Number(m[2] ?? 0);
      if (h < 1 || h > 12 || min > 59) return false;
      if (m[3]!.toLowerCase() === 'pm' && h !== 12) h += 12;
      if (m[3]!.toLowerCase() === 'am' && h === 12) h = 0;
      out.timeMin = h * 60 + min;
      return true;
    });
  if (out.timeMin === null)
    take(/\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/, (m) => {
      out.timeMin = Number(m[1]) * 60 + Number(m[2]);
      return true;
    });
  // Kind from a leading verb.
  take(/^\s(remind me to|remind me|reminder:?)\s/i, () => {
    out.kind = 'reminder';
    return true;
  });
  // A leading "focus" makes a focus block and stays in the title ("Focus on the budget").
  if (!out.kind && /^\sfocus(?=\s)/i.test(rest)) out.kind = 'focus';
  // call / text / email / ping <name> → a task linked to the contact (the verb stays in the title).
  const who = /^\s(call|text|email|ping|message|phone)\s+(.+?)\s*$/i.exec(rest);
  if (who) {
    const words = who[2]!.split(/\s+/);
    for (const n of [2, 1]) {
      const p = matchPerson(words.slice(0, n).join(' '), people);
      if (p) {
        out.person = p;
        out.kind ??= 'task';
        rest = ` ${who[1]![0]!.toUpperCase()}${who[1]!.slice(1).toLowerCase()} ${p.displayName} ${words.slice(n).join(' ')} `;
        break;
      }
    }
  }

  out.title = rest.replace(/\s+/g, ' ').trim();
  if (!out.kind) out.kind = out.timeMin !== null ? 'event' : null;
  if (out.kind === 'focus' && out.durationMin === null && out.timeMin === null) {
    // "focus 2h" without "for": the bare duration is the length.
    const bare = /^Focus\s+(\S+)$/i.exec(out.title);
    const n = bare ? minutes(bare[1]!) : null;
    if (n) {
      out.durationMin = n;
      out.title = 'Focus';
    }
  }

  if (out.day) out.chips.push(out.day === today ? 'Today' : out.day === addDays(today, 1) ? 'Tomorrow' : new Date(`${out.day}T12:00`).toLocaleDateString('en-US', { weekday: 'long' }));
  if (out.timeMin !== null) out.chips.push(clock(out.timeMin));
  if (out.durationMin !== null) out.chips.push(durLabel(out.durationMin));
  if (out.buffer) out.chips.push(`+${out.buffer.minutes} min ${out.buffer.label.toLowerCase()}`);
  if (out.kind && (out.kind !== 'event' || out.timeMin === null)) out.chips.push(out.kind[0]!.toUpperCase() + out.kind.slice(1));
  if (out.person) out.chips.push(`→ ${out.person.displayName}`);
  if (out.category && out.category !== 'you') out.chips.push(`#${out.category}`);
  return out;
}
