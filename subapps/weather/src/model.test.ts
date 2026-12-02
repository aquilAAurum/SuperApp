import { describe, expect, it } from 'vitest';
import { age, clock, dayName, dayPrecip, hourLabel, isStale, latestBrief, orderAlerts, placeWrite, roundCoord, STALE, validTime, type Alert, type Brief, type Place } from './model.ts';

const NOW = Date.parse('2026-12-02T15:00:00Z'); // 10 am EST
const EST = -300;
const place = (o: Partial<Place> = {}): Place => ({ id: 'p1', name: 'Current location', lat: 42.36, lon: -71.06, current: true, source: 'gps', located_at: new Date(NOW - 5 * 60_000).toISOString(), version: 1, ...o });

describe('current place (§3.3)', () => {
  it('stores a fix rounded to 0.01°', () => {
    expect(roundCoord(42.3601)).toBe(42.36);
    expect(placeWrite(null, { lat: 42.3601, lon: -71.0589, timestamp: '2026-12-02T15:00:00Z' }, NOW)).toEqual({
      create: { name: 'Current location', lat: 42.36, lon: -71.06, current: true, source: 'gps', located_at: '2026-12-02T15:00:00Z' },
    });
  });

  it('skips a write when nothing moved and the fix is fresh, and refreshes it after 30 min', () => {
    expect(placeWrite(place(), { lat: 42.3604, lon: -71.0612, timestamp: 'x' }, NOW)).toBeNull();
    expect(placeWrite(place({ located_at: new Date(NOW - 31 * 60_000).toISOString() }), { lat: 42.36, lon: -71.06, timestamp: '2026-12-02T15:00:00Z' }, NOW)).toMatchObject({ update: { lat: 42.36, source: 'gps' } });
    expect(placeWrite(place(), { lat: 41.82, lon: -71.41, timestamp: '2026-12-02T15:00:00Z' }, NOW)).toMatchObject({ update: { lat: 41.82, lon: -71.41 } });
  });

  it('falls back to Milford only when there is no place, and replaces the fallback once a fix arrives', () => {
    expect(placeWrite(null, null, NOW)).toMatchObject({ create: { name: 'Milford, MA', lat: 42.14, lon: -71.52, source: 'fallback' } });
    expect(placeWrite(place(), null, NOW)).toBeNull();
    expect(placeWrite(place({ source: 'fallback', lat: 42.14, lon: -71.52 }), { lat: 42.14, lon: -71.52, timestamp: 't' }, NOW)).toMatchObject({ update: { source: 'gps' } });
  });
});

describe('time and staleness (WX-8)', () => {
  it('formats at the forecast offset', () => {
    expect(clock(NOW, EST)).toBe('10 am');
    expect(clock(NOW + 2 * 3600_000, EST)).toBe('noon');
    expect(hourLabel(NOW + 5 * 3600_000, EST)).toBe('3p');
    expect(hourLabel(NOW + 14 * 3600_000, EST)).toBe('12a');
  });

  it('labels age and staleness', () => {
    expect(age(NOW - 30_000, NOW)).toBe('just now');
    expect(age(NOW - 12 * 60_000, NOW)).toBe('12 min ago');
    expect(age(NOW - 3 * 3600_000, NOW)).toBe('3 h ago');
    expect(isStale(NOW - 59 * 60_000, NOW, STALE.obs)).toBe(false);
    expect(isStale(NOW - 91 * 60_000, NOW, STALE.obs)).toBe(true);
    expect(isStale(NOW - 90 * 60_000, NOW, STALE.forecast)).toBe(false);
    expect(isStale(Number.NaN, NOW, STALE.forecast)).toBe(true);
  });

  it('names today and tomorrow by the forecast date', () => {
    expect(dayName({ date: '2026-12-02', wd: 'Wed' }, NOW, EST)).toBe('Today');
    expect(dayName({ date: '2026-12-03', wd: 'Thu' }, NOW, EST)).toBe('Tomorrow');
    expect(dayName({ date: '2026-12-04', wd: 'Fri' }, NOW, EST)).toBe('Fri');
  });
});

describe('display', () => {
  it('orders active alerts by seriousness, then by end time', () => {
    const a = (id: string, kind: Alert['kind'], ends: string, active = true): Alert => ({ id, event: id, kind, severity: '', headline: '', description: '', instruction: '', onset: '', ends, active });
    const out = orderAlerts([a('adv', 'advisory', '2026-12-02T20:00:00Z'), a('w2', 'warning', '2026-12-03T20:00:00Z'), a('w1', 'warning', '2026-12-02T20:00:00Z'), a('old', 'warning', '', false)]);
    expect(out.map((x) => x.id)).toEqual(['w1', 'w2', 'adv']);
  });

  it('summarises a day’s precipitation', () => {
    expect(dayPrecip({ type: 'none', pop: 5, rain: 0, snowCat: '', ice: 0 })).toBe('');
    expect(dayPrecip({ type: 'rain', pop: 80, rain: 0.4, snowCat: '', ice: 0 })).toBe('Rain 80 % · 0.4 in');
    expect(dayPrecip({ type: 'snow', pop: 90, rain: 0.3, snowCat: '3–6 in', ice: 0 })).toBe('Snow 90 % · 3–6 in');
  });

  it('picks the newest brief and validates times', () => {
    const b = (date: string): Brief => ({ id: date, date, title: '', body: '', content: null, sent_at: '' });
    expect(latestBrief([b('2026-11-30'), b('2026-12-01')])?.date).toBe('2026-12-01');
    expect(latestBrief([])).toBeNull();
    expect(validTime('19:00')).toBe(true);
    expect(validTime('24:00')).toBe(false);
  });
});
