import { describe, expect, it } from 'vitest';
import { emptyRaw, type Raw } from './model.ts';
import { nextReminder, reminderTime } from './reminders.ts';

const at = (h: number, m = 0) => new Date(2026, 11, 1, h, m);
const raw = (meals: [string, string][] = []): Raw => ({ ...emptyRaw(), entries: meals.map(([date, meal], i) => ({ id: `e${i}`, date, meal: meal as never, name: 'x', kcal: 1 })) });

describe('meal reminders', () => {
  it('are off unless enabled', () => {
    expect(nextReminder({}, raw(), at(8))).toBeNull();
  });

  it('aim at the next meal not yet logged today', () => {
    const s = { remind_meals: true };
    expect(nextReminder(s, raw(), at(8))).toMatchObject({ meal: 'breakfast', at: '2026-12-01T09:00', title: 'Log breakfast?' });
    expect(nextReminder(s, raw([['2026-12-01', 'breakfast']]), at(8))).toMatchObject({ meal: 'lunch', at: '2026-12-01T13:00' });
    expect(nextReminder(s, raw(), at(13, 30))).toMatchObject({ meal: 'dinner', at: '2026-12-01T19:00' });
  });

  it('roll over to tomorrow after the last one, skipping meals already logged ahead', () => {
    const s = { remind_meals: true };
    expect(nextReminder(s, raw(), at(20))).toMatchObject({ meal: 'breakfast', at: '2026-12-02T09:00' });
    expect(nextReminder(s, raw([['2026-12-02', 'breakfast']]), at(20))).toMatchObject({ meal: 'lunch', at: '2026-12-02T13:00' });
  });

  it('use custom times, and a cleared time means no reminder for that meal', () => {
    const s = { remind_meals: true, remind_breakfast: '07:30', remind_lunch: '', remind_dinner: '25:00' };
    expect(reminderTime(s, 'breakfast')).toBe('07:30');
    expect(reminderTime(s, 'lunch')).toBeNull();
    expect(reminderTime(s, 'dinner')).toBe('19:00'); // invalid → default
    expect(nextReminder(s, raw([['2026-12-01', 'breakfast']]), at(7))).toMatchObject({ meal: 'dinner' });
  });
});
