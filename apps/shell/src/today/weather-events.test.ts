import { describe, expect, it } from 'vitest';
import { auroraOn, detectPrecipStarts, hasSevere, parseWxPrefs, severeFor, toWxAlerts, wxDay, type WxAlert } from './weather-events.ts';
import { toForecastDays, type ForecastDay, type ForecastSlot } from './forecast.ts';

const NOW = new Date(2026, 11, 8, 14, 30); // Tue 8 Dec 2026, 14:30 local
const DAY = '2026-12-08';
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

const slot = (m: number, patch: Partial<ForecastSlot> = {}): ForecastSlot => ({
  t: `${DAY}T${hhmm(m)}-05:00`,
  temp: 40,
  pop: 0,
  type: 'none',
  sky: 50,
  thunder: 0,
  gust: 5,
  out: 'ok',
  out_why: '',
  drive: 'ok',
  drive_why: '',
  ...patch,
});
/** 96 quarter-hour slots; `wet(min)` returns a patch for wet minutes. */
const dayOf = (wet: (m: number) => Partial<ForecastSlot> | null, issued = new Date(NOW.getTime() - 15 * 60_000).toISOString()): ForecastDay => ({
  date: DAY,
  issued_at: issued,
  slots: Array.from({ length: 96 }, (_, i) => slot(i * 15, wet(i * 15) ?? {})),
});
const rainFrom = (from: number, to: number, pop = 70, type = 'rain') => (m: number) => (m >= from && m < to ? { pop, type } : null);

describe('detectPrecipStarts (CA-17)', () => {
  it('marks a dry → rain onset with the rounded probability', () => {
    const [m, ...rest] = detectPrecipStarts(dayOf(rainFrom(15 * 60 + 15, 18 * 60, 68)), NOW);
    expect(rest).toEqual([]);
    expect(m).toMatchObject({ startMin: 15 * 60 + 15, kind: 'precip', glyph: 'rain', text: 'Rain starts (70%)' });
    expect(m!.spoken).toBe('Rain starts at 3:15 PM, 70 percent. Opens Weather.');
  });

  it('names snow, sleet and mixed precipitation', () => {
    expect(detectPrecipStarts(dayOf(rainFrom(18 * 60 + 30, 20 * 60, 50, 'snow')), NOW)[0]).toMatchObject({ glyph: 'snow', text: 'Snow starts (50%)' });
    expect(detectPrecipStarts(dayOf(rainFrom(600, 700, 60, 'ice')), NOW)[0]!.text).toBe('Sleet starts (60%)');
    expect(detectPrecipStarts(dayOf(rainFrom(600, 700, 60, 'mix')), NOW)[0]!.text).toBe('Mixed precipitation starts (60%)');
  });

  it('ignores low probability without measurable precipitation, accepts measurable precipitation', () => {
    expect(detectPrecipStarts(dayOf(rainFrom(600, 700, 30)), NOW)).toEqual([]);
    const d = dayOf((m) => (m >= 600 && m < 700 ? { pop: 20, type: 'rain', precip: 0.02 } : null));
    expect(detectPrecipStarts(d, NOW)).toHaveLength(1);
  });

  it('does not treat a day that opens wet as an onset', () => {
    expect(detectPrecipStarts(dayOf(rainFrom(0, 300)), NOW)).toEqual([]);
  });

  it('debounces patchy drizzle within 90 minutes but marks a later, separate onset', () => {
    // wet 10:00–10:30, dry 10:30–11:30 (60 min), wet again 11:30–12:00, dry, wet again 15:00.
    const wet = (m: number) => ((m >= 600 && m < 630) || (m >= 690 && m < 720) || (m >= 900 && m < 960) ? { pop: 60, type: 'rain' } : null);
    const out = detectPrecipStarts(dayOf(wet), NOW);
    expect(out.map((x) => x.startMin)).toEqual([600, 900]);
  });

  it('shows nothing for a stale or missing forecast', () => {
    expect(detectPrecipStarts(dayOf(rainFrom(900, 960), new Date(NOW.getTime() - 4 * 3600_000).toISOString()), NOW)).toEqual([]);
    expect(detectPrecipStarts(undefined, NOW)).toEqual([]);
  });

  it('reads measurable precipitation from raw mirror records', () => {
    const days = toForecastDays([{ date: DAY, issued_at: '2026-12-08T14:15:00-05:00', slots: [{ t: `${DAY}T10:00-05:00`, pop: 0, type: 'none' }, { t: `${DAY}T10:15-05:00`, pop: 10, type: 'rain', qpf: 0.01 }] }]);
    expect(detectPrecipStarts(days[0], NOW)).toHaveLength(1);
  });
});

const alert = (patch: Partial<WxAlert> = {}): WxAlert => ({ id: 'a', event: 'Winter Storm Warning', kind: 'warning', onsetMs: new Date(2026, 11, 8, 6).getTime(), endsMs: new Date(2026, 11, 9, 21).getTime(), capId: 'urn:oid:1', ...patch });

describe('severe weather (CA-18)', () => {
  it('covers every day the window touches and describes the end', () => {
    const b = severeFor(DAY, [alert()], NOW.getTime())!;
    expect(b).toMatchObject({ title: 'Winter Storm Warning', line: 'Until Wed 9:00 PM', more: '' });
    expect(b.spoken).toBe('Severe weather: Winter Storm Warning, until Wednesday 9 PM. Opens Weather.');
    expect(severeFor('2026-12-09', [alert()], NOW.getTime())).not.toBeNull();
    expect(severeFor('2026-12-10', [alert()], NOW.getTime())).toBeNull();
    expect(severeFor('2026-12-07', [alert()], NOW.getTime())).toBeNull();
  });

  it('shows the highest severity and counts the rest', () => {
    const b = severeFor(DAY, [alert({ event: 'Flood Advisory', kind: 'advisory' }), alert({ event: 'Tornado Watch', kind: 'watch' }), alert({ event: 'Blizzard Warning' })], NOW.getTime())!;
    expect(b.title).toBe('Blizzard Warning');
    expect(b.more).toBe('+2 more');
  });

  it('says "Active today" with no end, and drops ended, minor and aurora alerts', () => {
    expect(severeFor(DAY, [alert({ endsMs: null })], NOW.getTime())!.line).toBe('Active today');
    expect(severeFor(DAY, [alert({ endsMs: NOW.getTime() - 1 })], NOW.getTime())).toBeNull();
    expect(severeFor(DAY, [alert({ event: 'Frost Advisory', kind: 'advisory' })], NOW.getTime())).toBeNull();
    expect(severeFor(DAY, [alert({ event: 'Aurora Kp 6', kind: 'statement', capId: 'aurora:1' })], NOW.getTime())).toBeNull();
  });

  it('marks the week strip for covered days only', () => {
    expect(hasSevere(DAY, [alert()], NOW.getTime())).toBe(true);
    expect(hasSevere('2026-12-12', [alert()], NOW.getTime())).toBe(false);
  });

  it('drops inactive and deleted mirror records', () => {
    const out = toWxAlerts([
      { id: '1', event: 'Blizzard Warning', kind: 'warning', active: true, onset: '2026-12-08T10:00:00Z', ends: '2026-12-09T10:00:00Z' },
      { id: '2', event: 'Blizzard Warning', kind: 'warning', active: false },
      { id: '3', event: 'Blizzard Warning', kind: 'warning', deleted: true },
    ]);
    expect(out.map((a) => a.id)).toEqual(['1']);
  });
});

describe('aurora and day assembly (CA-19, CA-20)', () => {
  const kpAlert = (kp: number, at = new Date(2026, 11, 8, 21, 0)): WxAlert => ({ id: 'k', event: `Aurora Kp ${kp}`, kind: 'statement', onsetMs: at.getTime(), endsMs: at.getTime() + 3 * 3600_000, capId: `aurora:${at.toISOString()}` });

  it('renders only a validated Kp >= 5 at the local forecast hour', () => {
    expect(auroraOn(DAY, [kpAlert(6)])[0]).toMatchObject({ startMin: 21 * 60, glyph: 'aurora', text: 'Possible Northern Lights (Kp 6)' });
    expect(auroraOn(DAY, [kpAlert(6)])[0]!.spoken).toBe('Possible Northern Lights, Kp 6, around 9:00 PM. Opens Weather.');
    expect(auroraOn(DAY, [kpAlert(4)])).toEqual([]);
    expect(auroraOn(DAY, [{ ...kpAlert(6), event: 'Aurora Kp 6 <script>' }])).toEqual([]);
    expect(auroraOn('2026-12-09', [kpAlert(6)])).toEqual([]);
  });

  it('gates each category independently and orders markers chronologically', () => {
    const fc = [dayOf(rainFrom(15 * 60 + 15, 17 * 60))];
    const alerts = [alert(), kpAlert(6)];
    const all = wxDay(DAY, fc, alerts, { precipStarts: true, severeWeather: true, astroEvents: true }, NOW);
    expect(all.banner?.title).toBe('Winter Storm Warning');
    expect(all.timed.map((m) => m.kind)).toEqual(['precip', 'aurora']);
    const noSevere = wxDay(DAY, fc, alerts, { precipStarts: true, severeWeather: false, astroEvents: true }, NOW);
    expect(noSevere.banner).toBeNull();
    expect(noSevere.timed).toHaveLength(2);
    const noPrecip = wxDay(DAY, fc, alerts, { precipStarts: false, severeWeather: true, astroEvents: true }, NOW);
    expect(noPrecip.timed.map((m) => m.kind)).toEqual(['aurora']);
    const noAstro = wxDay(DAY, fc, alerts, { precipStarts: true, severeWeather: true, astroEvents: false }, NOW);
    expect(noAstro.timed.map((m) => m.kind)).toEqual(['precip']);
  });

  it('pins all-day ephemeris entries (Geminids on 14 Dec 2026)', () => {
    const d = wxDay('2026-12-14', [], [], { precipStarts: true, severeWeather: true, astroEvents: true }, NOW);
    expect(d.allDay.map((m) => m.text)).toContain('Geminid Meteor Shower Peak');
    expect(d.timed).toEqual([]);
  });
});

describe('parseWxPrefs (CA-20)', () => {
  it('defaults everything to shown', () => {
    expect(parseWxPrefs(null)).toEqual({ precipStarts: true, severeWeather: true, astroEvents: true });
    expect(parseWxPrefs('not json')).toEqual({ precipStarts: true, severeWeather: true, astroEvents: true });
  });
  it('reads each flag independently and ignores non-booleans', () => {
    expect(parseWxPrefs('{"precipStarts":false,"severeWeather":"no"}')).toEqual({ precipStarts: false, severeWeather: true, astroEvents: true });
  });
});
