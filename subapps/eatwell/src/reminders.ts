// Meal reminders (SA-2026-008 R2, opt-in). Supra allows one new nudge per app every 3 hours but a
// repost with the same id just updates it (ADR-015), so EatWell keeps exactly one pending reminder,
// "eatwell-meal", pointed at the next meal you have not logged. It is re-aimed whenever EatWell opens
// or a meal is logged. Pure; main.ts posts it.
import { addDays, MEAL_LABEL, type Meal, type Raw } from './model.ts';

export const REMINDER_ID = 'eatwell-meal';
export const REMINDER_MEALS = ['breakfast', 'lunch', 'dinner'] as const satisfies readonly Meal[];
export type ReminderMeal = (typeof REMINDER_MEALS)[number];
export const DEFAULT_TIMES: Record<ReminderMeal, string> = { breakfast: '09:00', lunch: '13:00', dinner: '19:00' };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface ReminderSettings {
  remind_meals?: boolean;
  remind_breakfast?: string;
  remind_lunch?: string;
  remind_dinner?: string;
}

export function reminderTime(s: ReminderSettings, m: ReminderMeal): string | null {
  const v = s[`remind_${m}`];
  if (v === '') return null; // cleared: no reminder for this meal
  return v && TIME.test(v) ? v : DEFAULT_TIMES[m];
}

export interface NextReminder {
  meal: ReminderMeal;
  /** Local date-time, YYYY-MM-DDTHH:MM (notify.post `at`). */
  at: string;
  title: string;
  body: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** The next reminder to have pending, or null (off, or nothing left within two days). */
export function nextReminder(s: ReminderSettings, raw: Raw, now: Date): NextReminder | null {
  if (!s.remind_meals) return null;
  const today = localDate(now);
  const logged = (date: string, m: Meal) => raw.entries.some((e) => !e.deleted && e.date === date && e.meal === m);
  for (const date of [today, addDays(today, 1)]) {
    const due = REMINDER_MEALS.map((m) => ({ m, t: reminderTime(s, m) }))
      .filter((x): x is { m: ReminderMeal; t: string } => x.t !== null)
      .sort((a, b) => a.t.localeCompare(b.t));
    for (const { m, t } of due) {
      if (date === today && t <= localTime(now)) continue;
      if (logged(date, m)) continue;
      return { meal: m, at: `${date}T${t}`, title: `Log ${MEAL_LABEL[m].toLowerCase()}?`, body: 'Tap to add what you had.' };
    }
  }
  return null;
}
