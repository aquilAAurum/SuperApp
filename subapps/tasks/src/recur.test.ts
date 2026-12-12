import { describe, expect, it } from 'vitest';
import { completeTask } from './engine.ts';
import { CADENCES, addMonths, cadenceLabel, cadenceOf, customDays, intervalWords, monthsIn, stepAfter, stepDue, withCadence } from './recur.ts';
import type { HomeTask } from './model.ts';

const t = (o: Partial<HomeTask> = {}): HomeTask => ({ id: 't1', kind: 'task', title: 'Wipe counters', status: 'open', ...o });

describe('one-touch recurrence (HD-11)', () => {
  it('offers the six cadences Nick asked for (Custom is separate)', () => {
    expect(CADENCES.map((c) => c.label)).toEqual(['Daily', 'Weekly', 'Monthly', 'Seasonal / Quarterly', 'Yearly']);
  });

  it('reads month-based intervals from the stored day count', () => {
    expect(monthsIn(30)).toBe(1);
    expect(monthsIn(91)).toBe(3);
    expect(monthsIn(90)).toBe(3);
    expect(monthsIn(182)).toBe(6);
    expect(monthsIn(365)).toBe(12);
    expect(monthsIn(7)).toBeNull();
    expect(monthsIn(45)).toBeNull();
  });

  it('steps months on the calendar and clamps to the month end', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-12-09', 3)).toBe('2027-03-09');
    expect(stepDue('2026-12-09', 365)).toBe('2027-12-09');
    expect(stepDue('2026-12-09', 7)).toBe('2026-12-16');
    expect(stepDue('2026-12-09', 1)).toBe('2026-12-10');
  });

  it('skips missed slots of a fixed schedule instead of stacking them', () => {
    expect(stepAfter('2026-01-15', 30, '2026-04-20')).toBe('2026-05-15');
    expect(stepAfter('2026-12-01', 7, '2026-12-20')).toBe('2026-12-22');
  });

  it('maps stored recurrence back to a preset, or Custom', () => {
    expect(cadenceOf(t())).toBe('none');
    expect(cadenceOf(t({ recurrence_mode: 'after_completion', interval_days: 1 }))).toBe('daily');
    expect(cadenceOf(t({ recurrence_mode: 'after_completion', interval_days: 7 }))).toBe('weekly');
    expect(cadenceOf(t({ recurrence_mode: 'after_completion', interval_days: 30 }))).toBe('monthly');
    expect(cadenceOf(t({ recurrence_mode: 'fixed', interval_days: 91 }))).toBe('quarterly');
    expect(cadenceOf(t({ recurrence_mode: 'after_completion', interval_days: 90 }))).toBe('quarterly');
    expect(cadenceOf(t({ recurrence_mode: 'fixed', interval_days: 365 }))).toBe('yearly');
    expect(cadenceOf(t({ recurrence_mode: 'after_completion', interval_days: 182 }))).toBe('custom');
    expect(cadenceLabel(t({ recurrence_mode: 'after_completion', interval_days: 182 }))).toBe('Every 6 months');
    expect(cadenceLabel(t({ recurrence_mode: 'after_completion', interval_days: 14 }))).toBe('Every 2 weeks');
    expect(cadenceLabel(t())).toBe('Repeat');
  });

  it('builds custom intervals within the schema range', () => {
    expect(customDays(2, 'weeks')).toBe(14);
    expect(customDays(6, 'months')).toBe(180);
    expect(customDays(10, 'days')).toBe(10);
    expect(customDays(0, 'days')).toBeNull();
    expect(customDays(200, 'months')).toBeNull();
    expect(customDays(1.5, 'days')).toBeNull();
    expect(intervalWords(730)).toBe('Every 730 days');
    expect(intervalWords(720)).toBe('Every 2 years');
  });

  it('a new cadence floats; a fixed seasonal PM keeps its anchor; None stops repeating', () => {
    expect(withCadence(t(), 7)).toMatchObject({ recurrence_mode: 'after_completion', interval_days: 7 });
    expect(withCadence(t({ recurrence_mode: 'fixed', interval_days: 365 }), 91)).toMatchObject({ recurrence_mode: 'fixed', interval_days: 91 });
    const off = withCadence(t({ recurrence_mode: 'after_completion', interval_days: 7 }), null);
    expect(off.recurrence_mode).toBe('none');
    expect(off.interval_days).toBeUndefined();
  });

  it('completing a monthly item lands on the same day next month, exactly once', () => {
    const r = completeTask(withCadence(t(), 30), '2026-01-31', () => 'n1');
    expect(r.next).toMatchObject({ id: 'n1', status: 'open', planned_day: '2026-02-28' });
  });
});
