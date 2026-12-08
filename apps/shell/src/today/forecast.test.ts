import { describe, expect, it } from 'vitest';
import { driveBufferMin, driveWords, forecastFor, toForecastDays, type ForecastDay, type ForecastSlot } from './forecast.ts';
import type { AgendaItem } from './agenda.ts';

const NOW = new Date(2026, 11, 8, 14, 30); // Tue 8 Dec 2026, 14:30 local
const TODAY = '2026-12-08';
const TOMORROW = '2026-12-09';
const HOURS_AGO = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

const slot = (day: string, hhmm: string, patch: Partial<ForecastSlot> = {}): ForecastSlot => ({
  t: `${day}T${hhmm}-05:00`,
  temp: 52,
  pop: 70,
  type: 'rain',
  sky: 90,
  thunder: 0,
  gust: 5,
  out: 'likely',
  out_why: 'Rain 70 %',
  drive: 'ok',
  drive_why: '',
  ...patch,
});
const quarter = (day: string, from: number, to: number, patch: Partial<ForecastSlot> = {}) => {
  const out: ForecastSlot[] = [];
  for (let m = from; m < to; m += 15) out.push(slot(day, `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, patch));
  return out;
};
const day = (date: string, slots: ForecastSlot[], issued = '2026-12-08T14:15:00-05:00'): ForecastDay => ({ date, issued_at: issued, slots });
const item = (patch: Partial<AgendaItem> = {}): AgendaItem => ({ id: 'a1', kind: 'event', title: 'Soccer practice', start: `${TOMORROW}T15:00`, end: `${TOMORROW}T16:30`, source_app: 'shell', status: 'open', ...patch });

describe('forecastFor (P23-W3..W5)', () => {
  const days = [day(TODAY, quarter(TODAY, 0, 1440)), day(TOMORROW, quarter(TOMORROW, 0, 1440))];

  it('shows compact outdoor text for a timed event tomorrow', () => {
    const f = forecastFor(item(), days, [], NOW)!;
    expect(f).toMatchObject({ glyph: 'rain', text: 'Rain 70% · 52°', warn: false, stale: false, asOf: null });
    expect(f.a11y).toBe('Weather: Rain 70%, 52 degrees.');
    expect(f.card.condition).toBe('Rain, 70% chance · 52°');
  });

  it('drops the percentage when pop is under 20 and for dry skies', () => {
    const clear = [day(TODAY, quarter(TODAY, 0, 1440, { type: 'none', pop: 5, sky: 10, temp: 61, out: 'ok', out_why: '' }))];
    expect(forecastFor(item({ start: `${TODAY}T15:00`, end: `${TODAY}T16:00` }), clear, [], NOW)).toMatchObject({ glyph: 'sun', text: 'Clear · 61°' });
    const drizzle = [day(TODAY, quarter(TODAY, 0, 1440, { type: 'rain', pop: 10 }))];
    expect(forecastFor(item({ start: `${TODAY}T15:00`, end: `${TODAY}T16:00` }), drizzle, [], NOW)!.text).toBe('Rain · 52°');
  });

  it('returns null for all-day items, days beyond tomorrow, untimed items and no matching slot', () => {
    expect(forecastFor(item({ all_day: true, start: TOMORROW, end: '' }), days, [], NOW)).toBeNull();
    expect(forecastFor(item({ start: TOMORROW, all_day: false }), days, [], NOW)).toBeNull();
    expect(forecastFor(item({ start: '2026-12-10T15:00', end: '2026-12-10T16:00' }), [...days, day('2026-12-10', quarter('2026-12-10', 0, 1440))], [], NOW)).toBeNull();
    expect(forecastFor(item(), [day(TOMORROW, quarter(TOMORROW, 0, 600))], [], NOW)).toBeNull();
    expect(forecastFor(item(), [], [], NOW)).toBeNull();
  });

  it('matches the worst overlapping slot, and a zero-length item hits the slot it falls in', () => {
    const mixed = [day(TOMORROW, [...quarter(TOMORROW, 15 * 60, 16 * 60, { type: 'none', pop: 0, out: 'ok', sky: 10, temp: 60 }), slot(TOMORROW, '16:00', { pop: 90, temp: 50 })])];
    expect(forecastFor(item(), mixed, [], NOW)!.text).toBe('Rain 90% · 50°');
    expect(forecastFor(item({ end: '' }), mixed, [], NOW)!.text).toBe('Clear · 60°');
    expect(forecastFor(item({ start: `${TOMORROW}T15:20`, end: `${TOMORROW}T15:30` }), mixed, [], NOW)!.text).toBe('Clear · 60°');
  });

  it('labels a forecast older than 3 hours with "as of HH:MM"', () => {
    const stale = [day(TOMORROW, quarter(TOMORROW, 0, 1440), HOURS_AGO(5))];
    const f = forecastFor(item(), stale, [], new Date(NOW.getTime()))!;
    expect(f.stale).toBe(true);
    expect(f.text).toMatch(/^Rain 70% · 52° · as of \d{2}:\d{2}$/);
    expect(f.a11y).toMatch(/Forecast as of \d{2}:\d{2}\.$/);
    const exactly = [day(TOMORROW, quarter(TOMORROW, 0, 1440), new Date(NOW.getTime() - 3 * 3600_000).toISOString())];
    expect(forecastFor(item(), exactly, [], NOW)!.stale).toBe(false); // "older than 3 h", not "3 h or older"
  });
});

describe('drive verdict (P23-W4)', () => {
  const pick = { id: 'p1', kind: 'event', title: 'Pick up Maya', start: `${TOMORROW}T17:30`, end: `${TOMORROW}T18:00`, source_app: 'shell', status: 'open' } as AgendaItem;
  const drive = { id: 'p0', kind: 'event', title: 'Drive: Pick up Maya', start: `${TOMORROW}T17:05`, end: `${TOMORROW}T17:30`, source_app: 'shell', status: 'open' } as AgendaItem;
  const icy = [day(TOMORROW, quarter(TOMORROW, 17 * 60, 18 * 60, { type: 'snow', drive: 'likely', drive_why: 'Freezing rain' }))];

  it('finds the "+25m drive" buffer', () => {
    expect(driveBufferMin(pick, [pick, drive])).toBe(25);
    expect(driveBufferMin(pick, [pick])).toBe(0);
    expect(driveBufferMin(pick, [pick, { ...drive, source_app: 'calendar' }])).toBe(0);
  });

  it('replaces the outdoor line with the warning words when the item has a buffer', () => {
    const f = forecastFor(pick, icy, [pick, drive], NOW)!;
    expect(f).toMatchObject({ glyph: 'warning', warn: true, text: 'Slippery roads: allow extra time' });
    expect(f.a11y).toBe('Drive warning: Slippery roads, allow extra time.');
    expect(f.card.drive).toEqual({ warn: true, text: 'Slippery roads. Leave about 25 min early.' });
  });

  it('shows the normal outdoor line with verdict ok, or with no buffer', () => {
    const ok = [day(TOMORROW, quarter(TOMORROW, 17 * 60, 18 * 60, { type: 'rain' }))];
    expect(forecastFor(pick, ok, [pick, drive], NOW)).toMatchObject({ warn: false, glyph: 'rain' });
    expect(forecastFor(pick, ok, [pick, drive], NOW)!.card.drive).toEqual({ warn: false, text: 'no problems expected' });
    expect(forecastFor(pick, icy, [pick], NOW)).toMatchObject({ warn: false });
    expect(forecastFor(pick, icy, [pick], NOW)!.card.drive).toBeNull();
  });

  it('keeps the stale label on a warning, and maps words within 36 characters', () => {
    const stale = [day(TOMORROW, quarter(TOMORROW, 17 * 60, 18 * 60, { drive: 'heads_up', drive_why: 'Visibility 0.8 mi' }), HOURS_AGO(6))];
    expect(forecastFor(pick, stale, [pick, drive], NOW)!.text).toMatch(/^Poor visibility: allow extra time · as of \d{2}:\d{2}$/);
    for (const [v, why] of [['warning', 'Winter Storm Warning'], ['likely', 'Fog, visibility under ¼ mi'], ['likely', 'Flood Watch'], ['weird', 'x']] as const) expect(driveWords(v, why).length).toBeLessThanOrEqual(36);
    expect(driveWords('weird', 'x')).toBe('Check the drive');
    expect(driveWords('likely', 'Flood Watch')).toBe('Check the drive');
  });
});

describe('toForecastDays (P23-W2)', () => {
  it('reads mirror records, parses string slots and drops malformed ones', () => {
    const out = toForecastDays([
      { date: TODAY, issued_at: 'x', slots: JSON.stringify([slot(TODAY, '09:00'), { t: 'bad' }]) },
      { date: TOMORROW, slots: [slot(TOMORROW, '09:00')], deleted: true },
      { date: 5, slots: [] },
      { date: '2026-12-10', slots: 'not json' },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]!.slots).toHaveLength(1);
    expect(out[1]!.slots).toHaveLength(0); // an unreadable slot list is an empty day, not an error
  });
});

describe('privacy (P23-W6, T-54, T-59)', () => {
  it('reads its inputs without changing them and returns no title, location or attendee', () => {
    const days = Object.freeze([day(TOMORROW, quarter(TOMORROW, 0, 1440))]);
    const cal = Object.freeze({ id: 'cal-1-1', kind: 'event', title: 'Therapy with Dr Rivera', start: `${TOMORROW}T15:00`, end: `${TOMORROW}T16:00`, source_app: 'calendar', status: 'open', notes: '1:1:2:' }) as AgendaItem;
    const f = forecastFor(cal, days, Object.freeze([cal]), NOW)!;
    expect(JSON.stringify(f)).not.toMatch(/Therapy|Rivera/);
  });
});
