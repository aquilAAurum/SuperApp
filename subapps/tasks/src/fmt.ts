// Locale-free date and duration formatting (deterministic, unit-tested). Days are `YYYY-MM-DD`.
import { parseYmd, weekday, type Ymd } from './model.ts';

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WD_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number): string => String(n).padStart(2, '0');

export const localYmd = (d: Date = new Date()): Ymd => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** `YYYY-MM-DDTHH:MM` in the owner's local time. */
export const localStamp = (d: Date): string => `${localYmd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** `Dec 9`. */
export function fmtDay(ymd: Ymd): string {
  const d = parseYmd(ymd);
  return d ? `${MO[d.getUTCMonth()]} ${d.getUTCDate()}` : '';
}

/** `Tue Dec 9`. */
export function fmtWeekdayDay(ymd: Ymd): string {
  return parseYmd(ymd) ? `${WD[weekday(ymd)]} ${fmtDay(ymd)}` : '';
}

export const weekdayName = (ymd: Ymd): string => (parseYmd(ymd) ? WD_LONG[weekday(ymd)]! : '');

/** `Mar 9, 2026`. */
export function fmtFullDay(ymd: Ymd): string {
  const d = parseYmd(ymd);
  return d ? `${fmtDay(ymd)}, ${d.getUTCFullYear()}` : '';
}

/** `2h 15m`, `45m`, `3h`. */
export function fmtDur(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h && r) return `${h}h ${r}m`;
  return h ? `${h}h` : `${r}m`;
}

/** `2:00 PM` from a local `YYYY-MM-DDTHH:MM...` string (no timezone conversion), or ''. */
export function fmtTime(stamp: string): string {
  const m = /T(\d{2}):(\d{2})/.exec(stamp);
  if (!m) return '';
  const hh = Number(m[1]);
  const mm = m[2]!;
  return `${hh % 12 === 0 ? 12 : hh % 12}:${mm} ${hh < 12 ? 'AM' : 'PM'}`;
}

/** `Thu 2:00 PM`. */
export function fmtWhen(stamp: string): string {
  const day = stamp.slice(0, 10);
  const t = fmtTime(stamp);
  return parseYmd(day) ? `${WD[weekday(day)]}${t ? ` ${t}` : ''}` : '';
}

/** Parses `H:MM`, `HH:MM`, `H:MM am/pm` into `HH:MM` (24 h), or null. */
export function parseClock(text: string): string | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*([ap]m)?\s*$/i.exec(text);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const ap = m[3]?.toLowerCase();
  if (mm > 59) return null;
  if (ap) {
    if (hh < 1 || hh > 12) return null;
    hh = (hh % 12) + (ap === 'pm' ? 12 : 0);
  } else if (hh > 23) return null;
  return `${pad(hh)}:${pad(mm)}`;
}
