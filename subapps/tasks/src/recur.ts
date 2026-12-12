// One-touch recurrence (Home Director 0.3.0, HD-11). Pure: no DOM, no SDK, no clock.
//
// The synced schema is unchanged: a cadence is stored as `recurrence_mode` + `interval_days` (1..3650).
// Month-based cadences are recognised from the day count and stepped on the calendar, so "Monthly" from
// Jan 31 lands on Feb 28 and never drifts: 30 = 1 month, 91 (or 92) = 3 months, 182 (or 183) = 6 months,
// 365 (or 366) = 1 year, and any other multiple of 30 = that many months. Every other count is plain days.
import { addDays, diffDays, parseYmd, formatYmd, type HomeTask, type RecurrenceMode, type Ymd } from './model.ts';

export type Cadence = 'none' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom';
export type CustomUnit = 'days' | 'weeks' | 'months';

export const CADENCES: readonly { id: Exclude<Cadence, 'none' | 'custom'>; label: string; days: number }[] = [
  { id: 'daily', label: 'Daily', days: 1 },
  { id: 'weekly', label: 'Weekly', days: 7 },
  { id: 'monthly', label: 'Monthly', days: 30 },
  { id: 'quarterly', label: 'Seasonal / Quarterly', days: 91 },
  { id: 'yearly', label: 'Yearly', days: 365 },
];

export const MAX_INTERVAL_DAYS = 3650;

/** Calendar months an interval stands for, or null when it is a plain day count. */
export function monthsIn(intervalDays: number): number | null {
  const d = Math.floor(intervalDays);
  if (d === 365 || d === 366) return 12;
  if (d === 91 || d === 92) return 3;
  if (d === 182 || d === 183) return 6;
  if (d >= 30 && d % 30 === 0) return d / 30;
  return null;
}

/** `ymd` plus `n` calendar months, clamped to the month's last day (Jan 31 + 1 → Feb 28). */
export function addMonths(ymd: Ymd, n: number): Ymd {
  const d = parseYmd(ymd);
  if (!d) throw new RangeError(`Invalid day: ${ymd}`);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return formatYmd(new Date(Date.UTC(y, m, Math.min(day, last))));
}

/** One step of the cadence from `from`. */
export function stepDue(from: Ymd, intervalDays: number): Ymd {
  const months = monthsIn(intervalDays);
  return months ? addMonths(from, months) : addDays(from, Math.max(1, Math.floor(intervalDays)));
}

/** Steps from `previous` until the slot is strictly after `today` (missed slots are skipped, never stacked). */
export function stepAfter(previous: Ymd, intervalDays: number, today: Ymd): Ymd {
  const months = monthsIn(intervalDays);
  if (!months) {
    const step = Math.max(1, Math.floor(intervalDays));
    let due = addDays(previous, step);
    if (due <= today) due = addDays(due, Math.ceil((diffDays(due, today) + 1) / step) * step);
    return due;
  }
  let due = addMonths(previous, months);
  for (let k = 2; due <= today && k < 2000; k++) due = addMonths(previous, months * k);
  return due;
}

/** Which preset (or Custom) a task's stored recurrence reads as. */
export function cadenceOf(t: Pick<HomeTask, 'recurrence_mode' | 'interval_days'>): Cadence {
  if (!t.recurrence_mode || t.recurrence_mode === 'none' || !t.interval_days) return 'none';
  const d = Math.floor(t.interval_days);
  if (d === 1) return 'daily';
  if (d === 7) return 'weekly';
  const m = monthsIn(d);
  if (m === 1) return 'monthly';
  if (m === 3) return 'quarterly';
  if (m === 12) return 'yearly';
  return 'custom';
}

/** Interval in days for a custom "every N <unit>", or null when out of range. */
export function customDays(n: number, unit: CustomUnit): number | null {
  if (!Number.isInteger(n) || n < 1) return null;
  const d = unit === 'days' ? n : unit === 'weeks' ? n * 7 : n * 30;
  return d <= MAX_INTERVAL_DAYS ? d : null;
}

/** "Every 2 weeks", "Every 6 months", "Every 10 days". */
export function intervalWords(intervalDays: number): string {
  const d = Math.floor(intervalDays);
  const m = monthsIn(d);
  const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (m) return m % 12 === 0 ? `Every ${plural(m / 12, 'year')}` : `Every ${plural(m, 'month')}`;
  if (d % 7 === 0) return `Every ${plural(d / 7, 'week')}`;
  return `Every ${plural(d, 'day')}`;
}

/** The short label on the row's recurrence button ("Weekly", "Every 2 weeks", "Repeat"). */
export function cadenceLabel(t: Pick<HomeTask, 'recurrence_mode' | 'interval_days'>): string {
  const c = cadenceOf(t);
  if (c === 'none') return 'Repeat';
  if (c === 'custom') return intervalWords(t.interval_days ?? 1);
  return CADENCES.find((x) => x.id === c)!.label;
}

/**
 * The task with a new cadence. An existing mode is kept (a fixed seasonal PM stays fixed); a task that did not
 * repeat starts floating (`after_completion`), so a late finish never stacks copies. `none` stops repeating.
 */
export function withCadence(t: HomeTask, intervalDays: number | null): HomeTask {
  const next: HomeTask = { ...t };
  if (intervalDays === null) {
    next.recurrence_mode = 'none';
    delete next.interval_days;
    return next;
  }
  const d = Math.min(MAX_INTERVAL_DAYS, Math.max(1, Math.floor(intervalDays)));
  const mode: RecurrenceMode = t.recurrence_mode === 'fixed' ? 'fixed' : 'after_completion';
  next.recurrence_mode = mode;
  next.interval_days = d;
  return next;
}
