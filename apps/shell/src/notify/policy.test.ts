import { describe, expect, it } from 'vitest';
import { compose, DEFAULT_QUIET_HOURS, deliveryTime, inQuietHours, nativeId, NudgeBudget, parseLocalAt, quietHoursEnd, validQuietHours } from './policy.ts';

const at = (h: number, m = 0, day = 29) => new Date(2026, 10, day, h, m);

describe('quiet hours (ADR-015 #3)', () => {
  it('wraps past midnight and treats equal start/end as off', () => {
    expect(inQuietHours(at(23), DEFAULT_QUIET_HOURS)).toBe(true);
    expect(inQuietHours(at(6, 59), DEFAULT_QUIET_HOURS)).toBe(true);
    expect(inQuietHours(at(7), DEFAULT_QUIET_HOURS)).toBe(false);
    expect(inQuietHours(at(13), { start: '12:00', end: '14:00' })).toBe(true);
    expect(inQuietHours(at(13), { start: '09:00', end: '09:00' })).toBe(false);
  });

  it('holds nudges and briefs until quiet hours end; alerts and status go now', () => {
    expect(deliveryTime('nudges', at(23, 30), DEFAULT_QUIET_HOURS)).toEqual({ at: at(7, 0, 30), held: true });
    expect(deliveryTime('briefs', at(5), DEFAULT_QUIET_HOURS)).toEqual({ at: at(7), held: true });
    expect(deliveryTime('alerts', at(3), DEFAULT_QUIET_HOURS)).toEqual({ at: at(3), held: false });
    expect(deliveryTime('status', at(3), DEFAULT_QUIET_HOURS)).toEqual({ at: at(3), held: false });
    expect(deliveryTime('nudges', at(12), DEFAULT_QUIET_HOURS)).toEqual({ at: at(12), held: false });
    expect(quietHoursEnd(at(7), DEFAULT_QUIET_HOURS)).toEqual(at(7, 0, 30));
  });

  it('falls back to the default for bad settings', () => {
    expect(validQuietHours({ start: '25:00', end: 'x' })).toEqual(DEFAULT_QUIET_HOURS);
    expect(validQuietHours({ start: '21:30', end: '06:15' })).toEqual({ start: '21:30', end: '06:15' });
  });
});

describe('nudge budget (ADR-015 #4)', () => {
  it('allows one new nudge per app per 3 h; replacements and other channels always pass', () => {
    const b = new NudgeBudget();
    const t0 = at(9).getTime();
    expect(b.allow('eatwell', 'nudges', 'lunch', t0)).toBe(true);
    expect(b.allow('eatwell', 'nudges', 'water', t0 + 60_000)).toBe(false);
    expect(b.allow('eatwell', 'nudges', 'lunch', t0 + 60_000)).toBe(true); // same id replaces
    expect(b.allow('contacts', 'nudges', 'reach', t0 + 60_000)).toBe(true); // per app
    expect(b.allow('eatwell', 'alerts', 'x', t0 + 60_000)).toBe(true);
    expect(b.allow('eatwell', 'nudges', 'water', t0 + 3 * 3600_000)).toBe(true);
  });
});

describe('composition and ids (ADR-015 #5, T-48)', () => {
  it('prefixes the app name and has a redacted public version', () => {
    expect(compose('EatWell', ' Log lunch ', 'You usually eat around now.')).toEqual({
      title: 'EatWell: Log lunch',
      body: 'You usually eat around now.',
      publicTitle: 'EatWell',
      publicBody: 'New update. Unlock to see it.',
    });
  });

  it('derives stable positive 31-bit native ids, different per app', () => {
    const a = nativeId('eatwell', 'lunch');
    expect(a).toBe(nativeId('eatwell', 'lunch'));
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(2 ** 31);
    expect(nativeId('contacts', 'lunch')).not.toBe(a);
  });

  it('parses local times, refusing malformed and past ones', () => {
    const now = at(9);
    expect(parseLocalAt('2026-11-29T12:30', now)).toEqual(at(12, 30));
    expect(parseLocalAt(undefined, now)).toBe(now);
    expect(parseLocalAt('2026-11-28T12:30', now)).toBeNull();
    expect(parseLocalAt('tomorrow', now)).toBeNull();
  });
});
