import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// The library is plain CommonJS for the JSVM; its results are checked by shape, not by type.
type Row = Record<string, unknown>;
const w = require('../../pb_hooks/lib/weather-core.js') as Record<string, CallableFunction>;

const fx = (f: string) => JSON.parse(readFileSync(new URL(`../fixtures/weather/${f}`, import.meta.url), 'utf8')).properties;
const GRID = fx('grid-BOX-58-88.json');
const HOURLY = fx('hourly-BOX-58-88.json');
const OBS = fx('obs-KSFZ.json');
const NOW = Date.parse('2026-12-02T03:00:00Z'); // 10 pm EST on Tue 1 Dec
const EST = -300;
const HOUR = 3600_000;

/** A synthetic hourly row with defaults, at hour `h` after NOW. */
const row = (h: number, o: Row = {}): Row => ({ t: NOW + h * HOUR, off: EST, temp: 40, feels: 40, dew: 30, rh: 60, wind: 5, gust: 8, dir: 0, pop: 0, qpf: 0, snow: 0, ice: 0, sky: 20, thunder: 0, vis: 10, type: 'none', fog: false, short: 'Sunny', ...o });

describe('NWS parsing', () => {
  it('reads ISO-8601 interval series in US units and spreads amounts per hour', () => {
    expect(w.parseDuration('PT5H')).toBe(5 * HOUR);
    expect(w.parseDuration('P1DT6H')).toBe(30 * HOUR);
    expect(w.parseDuration('PT30M')).toBe(1800_000);
    expect(w.parseDuration('bogus')).toBe(0);
    expect(Math.round(w.toUS(0, 'wmoUnit:degC'))).toBe(32);
    expect(Math.round(w.toUS(16.09344, 'wmoUnit:km_h-1'))).toBe(10);
    expect(w.toUS(25.4, 'wmoUnit:mm')).toBe(1);
    const s = w.series({ uom: 'wmoUnit:mm', values: [{ validTime: '2026-12-02T00:00:00+00:00/PT2H', value: 25.4 }] }, true);
    expect(s[0].value).toBe(0.5); // 1 in over 2 h
  });

  it('builds hourly rows from the real Milford grid, with local offsets and short forecasts', () => {
    const hr = w.buildHourly(GRID, HOURLY, NOW, 168);
    expect(hr.length).toBeGreaterThan(150);
    expect(hr[0].t).toBe(NOW);
    expect(hr[0].off).toBe(EST);
    expect(hr[0].temp).toBe(32);
    expect(hr[0].short).toBe('Mostly Cloudy');
    for (const r of hr.slice(0, 48)) {
      expect(typeof r.temp).toBe('number');
      expect(r.pop).toBeGreaterThanOrEqual(0);
    }
  });

  it('groups days by local date with rain totals and a dominant type', () => {
    const daily = w.buildDaily(w.buildHourly(GRID, HOURLY, NOW, 168));
    expect(daily[0]).toMatchObject({ date: '2026-12-01', partial: true });
    const sat = daily.find((d: Row) => d.date === '2026-12-05');
    expect(sat).toMatchObject({ wd: 'Sat', type: 'rain' });
    expect(sat.pop).toBeGreaterThanOrEqual(90);
    expect(sat.rain).toBeGreaterThan(0);
    expect(daily.find((d: Row) => d.date === '2026-12-03').type).toBe('none');
  });

  it('maps NWS weather codes to one precipitation type', () => {
    expect(w.weatherKind([{ weather: 'rain', coverage: 'likely' }]).type).toBe('rain');
    expect(w.weatherKind([{ weather: 'rain' }, { weather: 'snow' }]).type).toBe('mix');
    expect(w.weatherKind([{ weather: 'freezing_rain' }]).type).toBe('ice');
    expect(w.weatherKind([{ weather: 'snow_showers' }]).type).toBe('snow');
    expect(w.weatherKind([{ weather: null }]).type).toBe('none');
    expect(w.weatherKind([{ weather: 'thunderstorms' }])).toMatchObject({ type: 'rain', thunder: true });
  });

  it('reads the station observation, dropping failed QC and stale reports', () => {
    const o = w.parseObservation(OBS, NOW);
    expect(o).toMatchObject({ station: 'KSFZ', text: 'Clear', temp: 34, dew: null, feels: 31 });
    expect(w.parseObservation(OBS, NOW + 3 * HOUR)).toBeNull();
    expect(w.parseObservation({ ...OBS, temperature: { unitCode: 'wmoUnit:degC', value: 50, qualityControl: 'X' } }, NOW).temp).toBeNull();
  });
});

describe('local time', () => {
  it('formats wall-clock times at the forecast offset', () => {
    expect(w.local(NOW, EST)).toMatchObject({ date: '2026-12-01', hour: 22, minute: 0 });
    expect(w.isoLocal(NOW + 15 * 60_000, EST)).toBe('2026-12-01T22:15-05:00');
    expect(w.clock(NOW, EST)).toBe('10 pm');
    expect(w.clock(NOW + 14 * HOUR, EST)).toBe('noon');
    expect(w.clock(NOW + 2 * HOUR, EST)).toBe('midnight');
    expect(w.clock(NOW + 17 * HOUR + 20 * 60_000, EST)).toBe('3:20 pm');
  });

  it('handles quiet-hour windows that wrap midnight', () => {
    expect(w.inWindow(23 * 60, 22 * 60, 7 * 60)).toBe(true);
    expect(w.inWindow(6 * 60, 22 * 60, 7 * 60)).toBe(true);
    expect(w.inWindow(12 * 60, 22 * 60, 7 * 60)).toBe(false);
    expect(w.inWindow(12 * 60, 9 * 60, 17 * 60)).toBe(true);
  });
});

describe('upcoming changes (§6.2)', () => {
  it('names the start of rain, gusts and a temperature drop', () => {
    const rows = [row(0), row(1), row(2, { pop: 70, type: 'rain', qpf: 0.05 }), row(3, { pop: 80, type: 'rain', gust: 45, temp: 20 })];
    const c = w.upcomingChanges(rows, NOW);
    expect(c[0]).toMatchObject({ kind: 'precip_start', text: 'Rain likely from about midnight (70 %)' });
    expect(c.map((x: Row) => x.kind)).toEqual(expect.arrayContaining(['gusts', 'temp']));
  });

  it('says when precipitation ends and when rain turns to snow', () => {
    const rows = [row(0, { pop: 90, type: 'rain' }), row(1, { pop: 90, type: 'snow' }), row(2)];
    const kinds = w.upcomingChanges(rows, NOW).map((x: Row) => x.kind);
    expect(kinds).toContain('precip_end');
    expect(kinds).toContain('type_change');
  });

  it('is empty on a quiet day', () => {
    expect(w.upcomingChanges([row(0), row(1), row(2)], NOW)).toEqual([]);
  });
});

describe('alerts (§6.1, §6.4)', () => {
  const geo = {
    features: [
      { properties: { id: 'urn:a1', event: 'Winter Storm Warning', status: 'Actual', messageType: 'Alert', severity: 'Severe', headline: 'Winter Storm Warning until Thu 7 AM', onset: '2026-12-02T05:00:00Z', ends: '2026-12-03T12:00:00Z' } },
      { properties: { id: 'urn:a2', event: 'Flood Watch', status: 'Actual', messageType: 'Update', references: [{ identifier: 'urn:a0' }], headline: 'Flood Watch' } },
      { properties: { id: 'urn:a3', event: 'Wind Advisory', status: 'Actual' } },
      { properties: { id: 'urn:a4', event: 'Special Weather Statement', status: 'Actual' } },
      { properties: { id: 'urn:t', event: 'Test Message', status: 'Test' } },
    ],
  };
  const alerts = w.parseAlerts(geo);

  it('keeps actual alerts and classifies them', () => {
    expect(alerts.map((a: Row) => a.kind)).toEqual(['warning', 'watch', 'advisory', 'statement']);
    expect(w.alertCovers(alerts[0], NOW)).toBe(false);
    expect(w.alertCovers(alerts[0], NOW + 3 * HOUR)).toBe(true);
  });

  it('pushes warnings on alerts even in quiet hours; watches are budget-exempt nudges held overnight', () => {
    expect(w.alertPush(alerts[0], {}, {}, true)).toMatchObject({ channel: 'alerts', exempt: true });
    expect(w.alertPush(alerts[1], {}, {}, false)).toMatchObject({ channel: 'nudges', exempt: true });
    expect(w.alertPush(alerts[1], {}, {}, true)).toBeNull();
    expect(w.alertPush(alerts[2], {}, {}, false)).toMatchObject({ channel: 'nudges', exempt: false });
    expect(w.alertPush(alerts[3], {}, {}, false)).toBeNull();
  });

  it('never pushes the same alert twice and labels updates', () => {
    expect(w.alertPush(alerts[0], { 'urn:a1': true }, {}, false)).toBeNull();
    expect(w.alertPush(alerts[1], { 'urn:a0': true }, {}, false)).toMatchObject({ update: true, title: 'Updated: Flood Watch' });
  });

  it('respects the owner turning warnings or watches off', () => {
    expect(w.alertPush(alerts[0], {}, { notify_warnings: false }, false)).toBeNull();
    expect(w.alertPush(alerts[1], {}, { notify_watches: false }, false)).toBeNull();
  });
});

describe('core_forecast alert projection (T-112)', () => {
  const raw = {
    cap_id: 'urn:a1',
    event: 'High Wind Warning',
    kind: 'warning',
    severity: 'Severe',
    urgency: 'Immediate',
    certainty: 'Likely',
    headline: '<b>High Wind Warning</b> until 7 AM',
    description: '<script>alert(1)</script> Gusts to 60 mph.',
    instruction: 'Secure outdoor objects <img src=x onerror=1>',
    onset: '2026-12-02T05:00:00Z',
    ends: '2026-12-03T12:00:00Z',
    refs: ['urn:a0'],
  };

  it('keeps only cap_id, event, kind, severity, onset, ends and active', () => {
    const [p] = w.projectCoreAlerts([raw]) as Row[];
    expect(p).toEqual({ cap_id: 'urn:a1', event: 'High Wind Warning', kind: 'warning', severity: 'Severe', onset: '2026-12-02T05:00:00Z', ends: '2026-12-03T12:00:00Z', active: true });
    for (const k of ['description', 'instruction', 'headline', 'urgency', 'certainty', 'refs']) expect(p).not.toHaveProperty(k);
  });

  it('honors an explicit active flag, caps strings and the list, and strips markup and control characters', () => {
    const hostile = { ...raw, cap_id: 'x'.repeat(500), event: '<img src=x>Wind\u0000‮' + 'y'.repeat(300), active: false };
    const [p] = w.projectCoreAlerts([hostile]) as Row[];
    expect(p!.active).toBe(false);
    expect(String(p!.cap_id)).toHaveLength(200);
    expect(String(p!.event).length).toBeLessThanOrEqual(120);
    expect(String(p!.event)).not.toMatch(/[<>]/);
    expect([...String(p!.event)].every((ch) => ch.charCodeAt(0) >= 0x20)).toBe(true);
    const many = Array.from({ length: 50 }, (_, i) => ({ ...raw, cap_id: `urn:${i}` }));
    expect((w.projectCoreAlerts(many) as Row[]).length).toBe(20);
  });

  it('drops aurora and id-less entries and tolerates non-arrays', () => {
    expect(w.projectCoreAlerts([{ ...raw, cap_id: 'aurora:2026-12-02' }, { ...raw, cap_id: '' }])).toEqual([]);
    expect(w.projectCoreAlerts(null)).toEqual([]);
  });
});

describe('15-min slots and verdicts (§3.5, §7.3)', () => {
  it('fills today and tomorrow in 15-min steps with interpolated temperature', () => {
    const hr = w.buildHourly(GRID, HOURLY, NOW, 168);
    const [today, tomorrow] = w.buildSlots(hr, [], ['2026-12-01', '2026-12-02']);
    expect(today.slots.length).toBe(8); // 10 pm to midnight
    expect(tomorrow.slots.length).toBe(96);
    expect(tomorrow.slots[0].t).toBe('2026-12-02T00:00-05:00');
    expect(tomorrow.slots[1].t).toBe('2026-12-02T00:15-05:00');
    expect(tomorrow.slots[0]).toMatchObject({ src: 'nws', out: 'ok', drive: 'ok' });
  });

  it('rates outdoor and driving conditions', () => {
    const s = (o: Row) => ({ temp: 40, feels: 40, pop: 0, type: 'none', qpf: 0, snow: 0, ice: 0, gust: 5, thunder: 0, vis: 10, ...o });
    expect(w.outdoorVerdict(s({ pop: 60, type: 'rain' }), [])).toEqual(['likely', 'Rain 60 %']);
    expect(w.outdoorVerdict(s({ pop: 35, type: 'rain' }), [])).toEqual(['heads_up', 'Rain 35 %']);
    expect(w.outdoorVerdict(s({ gust: 40 }), [])[0]).toBe('likely');
    expect(w.outdoorVerdict(s({ feels: 5 }), [])).toEqual(['likely', 'Wind chill 5°']);
    expect(w.outdoorVerdict(s({}), [{ kind: 'warning', event: 'Heat Warning' }])).toEqual(['warning', 'Heat Warning']);
    expect(w.driveVerdict(s({ ice: 0.01 }), [])).toEqual(['likely', 'Freezing rain']);
    expect(w.driveVerdict(s({ snow: 0.1 }), [])[0]).toBe('likely');
    expect(w.driveVerdict(s({ vis: 0.2 }), [])[0]).toBe('likely');
    expect(w.driveVerdict(s({}), [{ kind: 'advisory', event: 'Winter Weather Advisory' }])).toEqual(['likely', 'Winter Weather Advisory']);
    expect(w.driveVerdict(s({ pop: 60, type: 'rain' }), [])).toEqual(['ok', '']);
  });

  it('applies an alert only while it is in force', () => {
    const hr = [row(0), row(1), row(2), row(3)];
    const alert = { kind: 'warning', event: 'Winter Storm Warning', onset: new Date(NOW + 2 * HOUR).toISOString(), ends: new Date(NOW + 3 * HOUR).toISOString() };
    const day = w.buildSlots(hr, [alert], ['2026-12-01', '2026-12-02']);
    const all = [...day[0].slots, ...day[1].slots];
    expect(all.filter((x: Row) => x.out === 'warning').length).toBe(4);
    expect(all.filter((x: Row) => x.drive === 'warning').length).toBe(4);
  });
});

describe('Today glance (§3.4)', () => {
  it('shows temperature, condition, the next change and the data time', () => {
    const g = w.nowGlance('2026-12-01', { temp: 34, text: 'Clear', station: 'KSFZ' }, row(0), [{ text: 'Rain likely from about 3 pm (70 %)' }], [], NOW, EST, false);
    expect(g).toMatchObject({ app_id: 'weather', key: 'now', date: '2026-12-01', title: '34° Clear', value: 34, unit: '°F', deep_link: 'superapp://weather' });
    expect(g.detail).toBe('Rain likely from about 3 pm (70 %) · KSFZ 10 pm');
  });

  it('leads with a warning over a watch, and says when it is using Milford', () => {
    const alerts = [{ kind: 'watch', event: 'Flood Watch' }, { kind: 'warning', event: 'Winter Storm Warning' }];
    const g = w.nowGlance('2026-12-01', null, row(0, { temp: 30, short: 'Snow' }), [], alerts, NOW, EST, true);
    expect(g.title).toBe('30° Snow');
    expect(g.detail).toBe('Winter Storm Warning · Milford, MA · NWS 10 pm');
    expect(g.title.length).toBeLessThanOrEqual(60);
  });
});

describe('week outlook changes (§6.3, WX-3)', () => {
  const day = (date: string, o: Row = {}) => ({ date, wd: 'Thu', pop: 10, rain: 0, snow: 0, snowCat: '', ice: 0, type: 'none', partial: false, ...o });

  it('reports nothing when the forecast has not changed', () => {
    const daily = [day('2026-12-03'), day('2026-12-04', { pop: 70, type: 'snow', snow: 2, snowCat: '1–3 in' })];
    expect(w.diffOutlook(w.baselineOf(daily), daily)).toEqual([]);
  });

  it('reports a snow category change, new precipitation and a big rain change', () => {
    const base = w.baselineOf([day('2026-12-03', { pop: 70, type: 'snow', snow: 2, snowCat: '1–3 in' }), day('2026-12-04'), day('2026-12-05', { pop: 80, type: 'rain', rain: 0.3 })]);
    const now = [day('2026-12-03', { pop: 80, type: 'snow', snow: 4, snowCat: '3–6 in' }), day('2026-12-04', { pop: 60, type: 'rain' }), day('2026-12-05', { pop: 80, type: 'rain', rain: 1.1 })];
    const c = w.diffOutlook(base, now);
    expect(c.map((x: Row) => x.text)).toEqual(['Thu snow now 3–6 in (was 1–3 in)', 'Rain now likely Thu (60 %)', 'Thu rain now 1.1 in (was 0.3 in)']);
    expect(c.every((x: Row) => x.up)).toBe(true);
  });

  it('pushes only worsening days within 48 h, once a local day', () => {
    const changes = [{ date: '2026-12-02', text: 'Snow now 3–6 in', up: true }, { date: '2026-12-06', text: 'Later', up: true }, { date: '2026-12-02', text: 'Drier', up: false }];
    expect(w.outlookPush(changes, NOW, EST, '')).toMatchObject({ body: 'Snow now 3–6 in', date: '2026-12-01' });
    expect(w.outlookPush(changes, NOW, EST, '2026-12-01')).toBeNull();
    expect(w.outlookPush([changes[1]], NOW, EST, '')).toBeNull();
  });
});

describe('the 7 pm brief (§5, WX-2, WX-11)', () => {
  const at = (iso: string) => Date.parse(iso);
  it('fires at 19:00 local once per date, not before, and not after the 3-h window', () => {
    expect(w.briefDue(at('2026-12-02T23:59:00Z'), EST, {}, null)).toBeNull(); // 6:59 pm
    expect(w.briefDue(at('2026-12-03T00:00:00Z'), EST, {}, null)).toBe('2026-12-02');
    expect(w.briefDue(at('2026-12-03T03:00:00Z'), EST, {}, null)).toBeNull(); // 10 pm
    expect(w.briefDue(at('2026-12-03T00:05:00Z'), EST, {}, { date: '2026-12-02', sent_at: '2026-12-03T00:00:00Z' })).toBeNull();
  });

  it('is DST-safe because the offset comes from the forecast (EDT in summer)', () => {
    expect(w.briefDue(at('2026-07-01T23:00:00Z'), -240, {}, null)).toBe('2026-07-01');
  });

  it('never sends twice after travelling west, and honours the owner turning it off or moving it', () => {
    const last = { date: '2026-12-02', sent_at: '2026-12-03T00:00:00Z' }; // 7 pm Eastern
    expect(w.briefDue(at('2026-12-03T03:00:00Z'), -480, {}, last)).toBeNull(); // 7 pm Pacific, same date
    expect(w.briefDue(at('2026-12-04T00:00:00Z'), EST, {}, last)).toBe('2026-12-03');
    expect(w.briefDue(at('2026-12-03T00:00:00Z'), EST, { brief_enabled: false }, null)).toBeNull();
    expect(w.briefDue(at('2026-12-02T23:00:00Z'), EST, { brief_time: '18:00' }, null)).toBe('2026-12-02');
  });

  it('builds tomorrow, the wet window and the week from real data', () => {
    const hr = w.buildHourly(GRID, HOURLY, NOW, 168);
    const daily = w.buildDaily(hr);
    const b = w.buildBrief('2026-12-03', hr, daily, [], null, 'Milford, MA', false);
    expect(b.content.tomorrow.date).toBe('2026-12-04');
    expect(b.content.tomorrow.hourly.length).toBe(18); // 6 am to 11 pm
    expect(b.content.week[0].date).toBe('2026-12-04');
    expect(b.body.startsWith('Tomorrow: ')).toBe(true);
    expect(b.body.length).toBeLessThanOrEqual(240);
  });

  it('marks week changes since the last brief and names active warnings', () => {
    const rows = [];
    for (let h = 0; h < 72; h++) rows.push(row(h, h >= 10 && h < 14 ? { pop: 80, type: 'rain', qpf: 0.1 } : {}));
    const daily = w.buildDaily(rows);
    const prev = w.baselineOf(daily.map((d: Row) => ({ ...d, pop: 5, type: 'none', rain: 0 })));
    const b = w.buildBrief('2026-12-01', rows, daily, [{ kind: 'warning', event: 'Wind Warning', headline: '', ends: '' }], prev, 'Milford, MA', false);
    expect(b.content.tomorrow.window).toBe('rain 8 am–noon (80 %)');
    expect(b.body).toContain('Rain now likely');
    expect(b.body).toContain('Wind Warning in effect');
    expect(b.content.week[0].change.up).toBe(true);
  });
});

describe('place (§3.3, WX-11)', () => {
  it('uses the phone position when fresh, else Milford', () => {
    const fresh = { name: 'Here', lat: 42.3601, lon: -71.0589, source: 'gps', located_at: new Date(NOW - HOUR).toISOString() };
    expect(w.resolvePlace(fresh, NOW)).toEqual({ name: 'Here', lat: 42.36, lon: -71.06, fallback: false });
    expect(w.resolvePlace({ ...fresh, located_at: new Date(NOW - 25 * HOUR).toISOString() }, NOW)).toMatchObject({ name: 'Milford, MA', fallback: true });
    expect(w.resolvePlace(null, NOW)).toMatchObject({ lat: 42.14, lon: -71.52, fallback: true });
    expect(w.resolvePlace({ ...fresh, source: 'fallback' }, NOW).fallback).toBe(true);
  });
});

describe('aurora (CA-19, T-108)', () => {
  const header = ['time_tag', 'kp', 'observed', 'noaa_scale'];
  const t0 = Date.parse('2026-12-09T00:00:00Z'); // 7 pm EST on 8 Dec

  it('keeps only predicted integer Kp >= 5 slots with a valid time, in order', () => {
    const slots = w.parseKpForecast([
      header,
      ['2026-12-09 03:00:00', '6.33', 'predicted', 'G2'],
      ['2026-12-09 00:00:00', '5.00', 'predicted', 'G1'],
      ['2026-12-09 06:00:00', '4.67', 'predicted', 'None'],
      ['2026-12-08 21:00:00', '7.00', 'observed', 'G3'],
      ['not a time', '8.00', 'predicted', 'G4'],
      ['2026-12-09 09:00:00', '99', 'predicted', 'G5'],
    ]);
    expect(slots).toEqual([
      { start: t0, kp: 5 },
      { start: t0 + 3 * HOUR, kp: 6 },
    ]);
  });

  it('rejects malformed feeds and drops any feed text', () => {
    expect(w.parseKpForecast({ not: 'an array' })).toEqual([]);
    expect(w.parseKpForecast([['a', 'b']])).toEqual([]);
    expect(w.parseKpForecast([{ time_tag: '2026-12-09T00:00:00', kp: 6, observed: 'predicted', evil: '<b>x</b>' }])).toEqual([{ start: t0, kp: 6 }]);
  });

  it('joins contiguous dark slots into one window and skips daylight and past slots', () => {
    const slots = [
      { start: t0 - 12 * HOUR, kp: 6 }, // 7 am EST: daylight
      { start: t0, kp: 5 },
      { start: t0 + 3 * HOUR, kp: 7 },
      { start: t0 + 15 * HOUR, kp: 6 }, // 10 am EST next day: daylight
    ];
    expect(w.auroraWindows(slots, t0 - HOUR, EST)).toEqual([{ start: t0, end: t0 + 6 * HOUR, kp: 7 }]);
    expect(w.auroraWindows(slots, t0 + 7 * HOUR, EST)).toEqual([]); // the window already ended
  });

  it('uses the fixed SWPC host, a 256 KB cap, and marks aurora records apart from NWS alerts', () => {
    expect(new URL(w.KP_URL as unknown as string).hostname).toBe('services.swpc.noaa.gov');
    expect(w.KP_MAX_BYTES).toBe(256 * 1024);
    expect(w.isAurora({ cap_id: 'aurora:2026-12-09T00:00:00.000Z' })).toBe(true);
    expect(w.isAurora({ cap_id: 'urn:oid:1' })).toBe(false);
  });
});

// SA-2026-019 EW-3/EW-4, T-113: Open-Meteo air quality, pollen and 24 h pressure delta.
describe('air quality (T-113)', () => {
  it('builds a fixed-host URL with coordinates rounded to 0.01° and no key', () => {
    const u = w.airQualityUrl(42.14159, -71.51987) as string;
    expect(u.startsWith('https://air-quality-api.open-meteo.com/v1/air-quality?')).toBe(true);
    expect(u).toContain('latitude=42.14&');
    expect(u).toContain('longitude=-71.52&');
    expect(u).toContain('hourly=us_aqi,pm2_5,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen');
    expect(u).toContain('timezone=auto&forecast_days=1');
    expect(u).not.toMatch(/key|token|42\.141/i);
  });

  it('extracts finite numeric maxima only and stores no feed text', () => {
    const raw = JSON.stringify({
      note: '<script>evil</script>',
      hourly: {
        time: ['2026-12-02T00:00', '2026-12-02T01:00'],
        us_aqi: [40, 85, null, 'x'],
        pm2_5: [3.14, 12.26],
        alder_pollen: [1, 5],
        birch_pollen: [2, 9],
        olive_pollen: [null, null],
        grass_pollen: [4, 0],
        mugwort_pollen: [0, 7],
        ragweed_pollen: [11, 2],
      },
    });
    expect(w.parseAirQuality(raw)).toEqual({ us_aqi: 85, pm2_5: 12.3, pollen_tree: 9, pollen_grass: 4, pollen_weed: 11, mold: 0 });
    // Missing series: aqi / pm are null, pollen defaults to 0; out-of-range values are clamped.
    expect(w.parseAirQuality(JSON.stringify({ hourly: { us_aqi: [9999] } }))).toEqual({ us_aqi: 500, pm2_5: null, pollen_tree: 0, pollen_grass: 0, pollen_weed: 0, mold: 0 });
  });

  it('rejects payloads over 256 KB and malformed JSON', () => {
    expect(w.AQ_MAX_BYTES).toBe(256 * 1024);
    const big = JSON.stringify({ hourly: { us_aqi: [1] }, pad: 'x'.repeat(262144) });
    expect(() => w.parseAirQuality(big)).toThrow(/too large/);
    expect(() => w.parseAirQuality('{"hourly":', 262144)).toThrow();
    expect(() => w.parseAirQuality('{"nothing":1}')).toThrow(/no hourly/);
    expect(() => w.parseAirQuality(JSON.stringify({ hourly: { us_aqi: [1] } }), 5)).toThrow(/too large/);
  });

  it('computes the 24 h pressure delta to one decimal, or null when a reading is missing', () => {
    expect(w.computePressureDelta(1008.46, 1013.2)).toBe(-4.7);
    expect(w.computePressureDelta(1020, 1013.25)).toBe(6.8);
    expect(w.computePressureDelta(null, 1013)).toBeNull();
    expect(w.computePressureDelta(1013, undefined)).toBeNull();
    expect(w.computePressureDelta(NaN, 1013)).toBeNull();
  });
});
