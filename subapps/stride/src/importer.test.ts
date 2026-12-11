import { describe, expect, it } from 'vitest';
import {
  ImportError,
  MAX_FILE_BYTES,
  MAX_SESSIONS,
  isSameSession,
  parseCsvRows,
  parseFit,
  parseGarminCsv,
  parseGpx,
  parseImportFile,
  parsePelotonCsv,
  parseTcx,
  reviewImport,
  sanitizeText,
  sportsCompatible,
  toActivityPayload,
  type ExistingActivity,
  type ImportedSession,
} from './importer.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ImportError);
    return (e as ImportError).code;
  }
  return 'none';
};

const GARMIN_HEAD = 'Activity Type,Date,Favorite,Title,Distance,Calories,Time,Avg HR,Max HR,Avg Run Cadence,Max Run Cadence,Avg Pace\n';
const garmin = (rows: string[]) => GARMIN_HEAD + rows.join('\n') + '\n';

const PELOTON =
  'Workout Timestamp,Live/On-Demand,Instructor Name,Length (minutes),Fitness Discipline,Type,Title,Class Timestamp,Total Output,Avg. Watts,Avg. Resistance,Avg. Cadence (RPM),Avg. Speed (mph),Distance (mi),Calories Burned,Avg. Heartrate,Avg. Incline,Avg. Pace (min/mi)\n' +
  '2026-12-02 06:30 (-05),On Demand,Robin Arzon,45,Cycling,Power Zone,45 min Power Zone Ride,2026-11-01 10:00 (EST),520,193,50,85,19.5,14.6,540,141,,\n';

describe('text hygiene (T-104)', () => {
  it('strips controls, bidi overrides, markup and formula prefixes, and bounds length', () => {
    expect(sanitizeText('=HYPERLINK("http://evil","x")')).toBe('HYPERLINK("http://evil","x")');
    expect(sanitizeText('+cmd|calc')).toBe('cmd|calc');
    expect(sanitizeText('<img src=x onerror=alert(1)>Run')).toBe('img src=x onerror=alert(1)Run');
    expect(sanitizeText('Easy' + String.fromCharCode(0x202e) + 'Run' + String.fromCharCode(0, 0x85, 0x200b) + '\n\tnow')).toBe('Easy Run now');
    expect(sanitizeText('a'.repeat(500)).length).toBe(120);
    expect(sanitizeText(42 as unknown)).toBe('');
  });
});

describe('Garmin CSV', () => {
  const csv = garmin(['Running,2026-12-01 07:00:00,false,Morning Run,5.00,420,00:42:30,152,171,86,92,8:30', 'Cycling,2026-12-02 17:30:00,false,Ride,12.5,500,1:10:00,135,160,--,--,--']);
  it('reads miles, clock times, run cadence as steps per minute and local offsets', () => {
    const [run, ride] = parseGarminCsv(csv);
    expect(run).toMatchObject({ source: 'garmin', sport: 'run', category: 'cardio', start: '2026-12-01T07:00:00Z', duration_s: 2550, hr_avg: 152, hr_max: 171, cadence_avg: 172, kcal: 420, title: 'Morning Run' });
    expect(run!.distance_m).toBe(8047);
    expect(run!.external_id).toBe('garmin:1796108400:2550'.replace('1796108400', String(Date.parse('2026-12-01T07:00:00Z') / 1000)));
    expect(ride).toMatchObject({ sport: 'bike', duration_s: 4200, cadence_avg: null });
    expect(parseGarminCsv(csv, { localOffsetMin: -300 })[0]!.start).toBe('2026-12-01T12:00:00Z');
    expect(parseGarminCsv(csv, { distanceUnit: 'km' })[0]!.distance_m).toBe(5000);
  });
  it('sanitizes hostile titles and drops unreadable rows', () => {
    const rows = parseGarminCsv(garmin(['Running,2026-12-01 07:00:00,false,"=cmd|\'/c calc\'!A1 <script>alert(1)</script>",5,1,00:30:00,150,160,85,90,8:00', 'Running,not-a-date,false,x,5,1,00:30:00,150,160,85,90,8:00', 'Running,2026-12-01 08:00:00,false,x,5,1,garbage,150,160,85,90,8:00']));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).not.toMatch(/[<>]|^=/);
    expect(rows[0]!.title).toContain('scriptalert(1)/script');
  });
  it('handles quoted commas and newlines, and rejects unterminated quotes', () => {
    expect(parseCsvRows('a,"b,c","d\ne"\n1,2,3')).toEqual([['a', 'b,c', 'd\ne'], ['1', '2', '3']]);
    expect(code(() => parseCsvRows('a,"oops\n1,2'))).toBe('MALFORMED');
    expect(code(() => parseGarminCsv('foo,bar\n1,2'))).toBe('MALFORMED');
  });
  it('refuses more than 5,000 sessions', () => {
    const row = 'Running,2026-12-01 07:00:00,false,x,5,1,00:30:00,150,160,85,90,8:00';
    expect(code(() => parseGarminCsv(garmin(Array.from({ length: MAX_SESSIONS + 1 }, () => row))))).toBe('TOO_MANY');
    expect(parseGarminCsv(garmin(Array.from({ length: MAX_SESSIONS }, () => row)))).toHaveLength(MAX_SESSIONS);
  });
});

describe('Peloton CSV', () => {
  it('reads discipline, output, watts, cadence, HR, class metadata and the timestamp offset', () => {
    const [r] = parsePelotonCsv(PELOTON);
    expect(r).toMatchObject({ source: 'peloton', sport: 'bike', start: '2026-12-02T11:30:00Z', duration_s: 2700, output_kj: 520, power_avg_w: 193, cadence_avg: 85, hr_avg: 141, kcal: 540, title: '45 min Power Zone Ride', instructor: 'Robin Arzon' });
    expect(r!.distance_m).toBe(23496);
    expect(r!.external_id).toBe(`peloton:${Date.parse('2026-12-02T11:30:00Z') / 1000}`);
  });
  it('sanitizes hostile instructor and class names', () => {
    const [r] = parsePelotonCsv(PELOTON.replace('Robin Arzon', '@SUM(1+1)' + String.fromCharCode(0x202e) + '<b>x</b>').replace('45 min Power Zone Ride', '-2+3+cmd'));
    expect(r!.instructor).toBe('SUM(1+1) bx/b');
    expect(r!.title).toBe('2+3+cmd');
  });
  it('rejects a CSV that is not a Peloton export', () => {
    expect(code(() => parsePelotonCsv('a,b\n1,2'))).toBe('MALFORMED');
  });
});

const TCX = (extra = '', lap = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>${extra}<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Running"><Id>2026-12-01T12:00:00Z</Id>` +
  `<Lap StartTime="2026-12-01T12:00:00Z"><TotalTimeSeconds>1800</TotalTimeSeconds><DistanceMeters>5000</DistanceMeters><Calories>400</Calories><AverageHeartRateBpm><Value>150</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>170</Value></MaximumHeartRateBpm><Extensions><ns3:LX><ns3:AvgRunCadence>86</ns3:AvgRunCadence></ns3:LX></Extensions>${lap}</Lap>` +
  `</Activity></Activities></TrainingCenterDatabase>`;

describe('Garmin TCX', () => {
  it('reads laps into one session', () => {
    expect(parseTcx(TCX())).toEqual([expect.objectContaining({ sport: 'run', start: '2026-12-01T12:00:00Z', duration_s: 1800, distance_m: 5000, hr_avg: 150, hr_max: 170, cadence_avg: 172, kcal: 400 })]);
  });
  it('refuses DOCTYPE and ENTITY (XXE and billion-laughs) before reading anything', () => {
    const xxe = '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>';
    expect(code(() => parseTcx(TCX(xxe)))).toBe('XXE');
    const laughs = '<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">]>';
    expect(code(() => parseTcx(TCX(laughs)))).toBe('XXE');
    expect(code(() => parseTcx(TCX('<!doctype x SYSTEM "http://evil/x.dtd">')))).toBe('XXE');
    expect(code(() => parseTcx(TCX('<?xml-stylesheet href="http://evil/x.xsl"?>')))).toBe('XXE');
  });
  it('never expands entities in text and rejects non-TCX or non-XML content', () => {
    expect(code(() => parseTcx('<foo/>'))).toBe('MALFORMED');
    expect(code(() => parseTcx('just text'))).toBe('MALFORMED');
    const gpx = `<gpx><trk><name>Run &xxe; &amp; more</name><trkseg><trkpt lat="1" lon="1"><time>2026-12-01T12:00:00Z</time></trkpt><trkpt lat="1.01" lon="1"><time>2026-12-01T12:10:00Z</time></trkpt></trkseg></trk></gpx>`;
    expect(parseGpx(gpx)[0]!.title).toBe('Run & more');
  });
});

describe('Garmin GPX', () => {
  const pt = (lat: number, t: string, hr?: number, cad?: number) =>
    `<trkpt lat="${lat}" lon="-71.5"><ele>50</ele><time>${t}</time>${hr ? `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${hr}</gpxtpx:hr>${cad ? `<gpxtpx:cad>${cad}</gpxtpx:cad>` : ''}</gpxtpx:TrackPointExtension></extensions>` : ''}</trkpt>`;
  const gpx = `<?xml version="1.0"?><gpx version="1.1"><trk><name>Trail Run</name><type>running</type><trkseg>${pt(42, '2026-12-01T12:00:00Z', 140, 84)}${pt(42.009, '2026-12-01T12:05:00Z', 150, 86)}${pt(42.018, '2026-12-01T12:10:00Z', 160, 88)}</trkseg></trk></gpx>`;
  it('derives duration, haversine distance, HR and cadence from track points', () => {
    const [s] = parseGpx(gpx);
    expect(s).toMatchObject({ sport: 'run', title: 'Trail Run', start: '2026-12-01T12:00:00Z', duration_s: 600, hr_avg: 150, hr_max: 160, cadence_avg: 172 });
    expect(s!.distance_m).toBeGreaterThan(1990);
    expect(s!.distance_m).toBeLessThan(2010);
  });
  it('refuses entity declarations and tracks with no timestamps', () => {
    expect(code(() => parseGpx(gpx.replace('<gpx', '<!DOCTYPE gpx [<!ENTITY a "b">]><gpx')))).toBe('XXE');
    expect(parseGpx('<gpx><trk><trkseg><trkpt lat="1" lon="1"></trkpt></trkseg></trk></gpx>')).toEqual([]);
  });
});

/** Builds a minimal valid FIT file with one definition and N session messages. */
function fit(sessions: { start: number; sport: number; elapsedMs: number; distCm: number; kcal: number; hr: number; hrMax: number; cad: number; power: number }[], tweak?: (b: Uint8Array) => Uint8Array): Uint8Array {
  const body: number[] = [];
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
  const fields: [number, number][] = [[2, 4], [5, 1], [7, 4], [9, 4], [11, 2], [16, 1], [17, 1], [18, 1], [20, 2]];
  body.push(0x40, 0, 0, ...u16(18), fields.length);
  for (const [n, size] of fields) body.push(n, size, 0);
  for (const s of sessions) body.push(0x00, ...u32(s.start), s.sport, ...u32(s.elapsedMs), ...u32(s.distCm), ...u16(s.kcal), s.hr, s.hrMax, s.cad, ...u16(s.power));
  const header = [14, 0x20, 0, 0, ...u32(body.length), 0x2e, 0x46, 0x49, 0x54, 0, 0];
  const bytes = new Uint8Array([...header, ...body, 0, 0]);
  return tweak ? tweak(bytes) : bytes;
}
const FIT_START = (Date.parse('2026-12-03T11:00:00Z') - Date.UTC(1989, 11, 31)) / 1000;
const SESSION = { start: FIT_START, sport: 1, elapsedMs: 3_000_000, distCm: 1_000_000, kcal: 650, hr: 148, hrMax: 172, cad: 87, power: 0xffff };

describe('Garmin FIT', () => {
  it('reads session messages with scaled units, run cadence as spm and invalid markers as null', () => {
    const [s] = parseFit(fit([SESSION]));
    expect(s).toMatchObject({ sport: 'run', start: '2026-12-03T11:00:00Z', duration_s: 3000, distance_m: 10000, hr_avg: 148, hr_max: 172, cadence_avg: 174, kcal: 650, power_avg_w: null });
  });
  it('rejects bad headers, truncated files, undefined local types and overruns without looping', () => {
    expect(code(() => parseFit(new Uint8Array(4)))).toBe('MALFORMED');
    expect(code(() => parseFit(fit([SESSION], (b) => { b[8] = 0x58; return b; })))).toBe('MALFORMED');
    expect(code(() => parseFit(fit([SESSION], (b) => b.slice(0, 40))))).toBe('MALFORMED');
    expect(code(() => parseFit(fit([SESSION], (b) => { b[4] = 0xff; b[5] = 0xff; b[6] = 0xff; b[7] = 0x7f; return b; })))).toBe('MALFORMED');
    // The data message uses local type 3, which was never defined.
    expect(code(() => parseFit(fit([SESSION], (b) => { b[14 + 6 + 9 * 3] = 0x03; return b; })))).toBe('MALFORMED');
    // A definition claiming 255 fields at the end of the data.
    const trunc = fit([], (b) => { b[14 + 5] = 255; return b; });
    expect(code(() => parseFit(trunc))).toBe('MALFORMED');
  });
  it('stays bounded on a file of random-looking bytes', () => {
    const junk = new Uint8Array(200_000);
    for (let i = 0; i < junk.length; i++) junk[i] = (i * 31 + 7) & 0xff;
    junk.set([14, 0x20, 0, 0, 0xc0, 0x0d, 0x03, 0, 0x2e, 0x46, 0x49, 0x54, 0, 0], 0);
    const t = Date.now();
    code(() => parseFit(junk));
    expect(Date.now() - t).toBeLessThan(2000);
  });
  it('refuses more than 5,000 sessions', () => {
    expect(code(() => parseFit(fit(Array.from({ length: MAX_SESSIONS + 1 }, () => SESSION))))).toBe('TOO_MANY');
  });
});

describe('parseImportFile', () => {
  it('refuses files over 10 MiB before parsing and unsupported types', () => {
    expect(code(() => parseImportFile('big.csv', new Uint8Array(MAX_FILE_BYTES + 1)))).toBe('TOO_LARGE');
    expect(code(() => parseImportFile('big.fit', new Uint8Array(MAX_FILE_BYTES + 1)))).toBe('TOO_LARGE');
    expect(code(() => parseImportFile('x.exe', enc('MZ')))).toBe('UNSUPPORTED');
    expect(code(() => parseImportFile('x.csv', new Uint8Array([0xff, 0xfe, 0xfd])))).toBe('MALFORMED');
  });
  it('dispatches by extension and tells Peloton from Garmin CSV', () => {
    expect(parseImportFile('workouts.csv', enc(PELOTON))[0]!.source).toBe('peloton');
    expect(parseImportFile('Activities.csv', enc(garmin(['Running,2026-12-01 07:00:00,false,x,5,1,00:30:00,150,160,85,90,8:00'])))[0]!.sport).toBe('run');
    expect(parseImportFile('a.tcx', enc(TCX()))).toHaveLength(1);
    expect(parseImportFile('a.FIT', fit([SESSION]))).toHaveLength(1);
  });
});

describe('dedupe', () => {
  const base = { start: '2026-12-01T07:00:00Z', duration_s: 3000, sport: 'run' };
  it('matches starts within 120 s and durations within 15 percent', () => {
    expect(isSameSession(base, { ...base, start: '2026-12-01T07:02:00Z' })).toBe(true);
    expect(isSameSession(base, { ...base, start: '2026-12-01T06:58:00Z' })).toBe(true);
    expect(isSameSession(base, { ...base, start: '2026-12-01T07:02:01Z' })).toBe(false);
    expect(isSameSession(base, { ...base, duration_s: 3000 * 0.85 })).toBe(true);
    expect(isSameSession(base, { ...base, duration_s: 3000 * 0.84 })).toBe(false);
    expect(isSameSession(base, { ...base, duration_s: null })).toBe(false);
  });
  it('needs compatible sports', () => {
    expect(sportsCompatible('run', 'run')).toBe(true);
    expect(sportsCompatible('run', 'walk')).toBe(true);
    expect(sportsCompatible('run', 'other')).toBe(true);
    expect(sportsCompatible('run', 'bike')).toBe(false);
    expect(isSameSession(base, { ...base, sport: 'bike' })).toBe(false);
  });

  const inc = (id: string, over: Partial<ImportedSession> = {}): ImportedSession => ({
    external_id: id,
    source: 'garmin',
    sport: 'run',
    category: 'cardio',
    start: '2026-12-01T07:00:30Z',
    duration_s: 3010,
    distance_m: 10000,
    hr_avg: 150,
    hr_max: 170,
    cadence_avg: 174,
    power_avg_w: null,
    output_kj: null,
    kcal: 600,
    title: 'Run',
    instructor: '',
    ...over,
  });

  it('classifies fresh, already and merged and reports the exact summary', () => {
    const existing: ExistingActivity[] = [
      { id: 'manual000000001', sport: 'run', start: '2026-12-01T07:00:00Z', duration_s: 3000, distance_m: 9900, hr_avg: null },
      { id: 'imported00000001', sport: 'run', start: '2026-11-30T07:00:00Z', duration_s: 1800, external_id: 'garmin:old' },
    ];
    const r = reviewImport([inc('garmin:new1'), inc('garmin:old', { start: '2026-11-30T07:00:00Z' }), inc('garmin:fresh', { start: '2026-12-05T07:00:00Z' }), inc('garmin:fresh')], existing);
    expect(r.found).toBe(3);
    expect(r.already.map((a) => a.external_id)).toEqual(['garmin:old']);
    expect(r.fresh.map((a) => a.external_id)).toEqual(['garmin:fresh']);
    expect(r.merged).toHaveLength(1);
    expect(r.summary).toBe('Found 3 · 1 already in Stride · 1 merged');
    expect(r.spoken).toBe('Found 3 sessions, 1 already in Stride, 1 merged');
  });

  it('merges by filling only missing fields and recording provenance, never overwriting', () => {
    const existing: ExistingActivity[] = [{ id: 'manual000000001', sport: 'run', start: '2026-12-01T07:00:00Z', duration_s: 3000, distance_m: 9900, hr_avg: null }];
    const [m] = reviewImport([inc('garmin:new1')], existing).merged;
    expect(m!.existingId).toBe('manual000000001');
    expect(m!.patch.distance_m).toBeUndefined();
    expect(m!.patch).toMatchObject({ hr_avg: 150, hr_max: 170, cadence_avg: 174, kcal: 600, merged_from: ['garmin:new1'] });
    expect(m!.kept).toEqual(expect.arrayContaining(['hr_avg', 'hr_max', 'cadence_avg', 'kcal']));
  });

  it('is idempotent: after importing and merging, a second review finds everything already in Stride', () => {
    const parsed = [inc('garmin:a', { start: '2026-12-05T07:00:00Z' }), inc('garmin:b', { start: '2026-12-06T07:00:00Z' }), inc('garmin:c')];
    const first = reviewImport(parsed, [{ id: 'manual000000001', sport: 'run', start: '2026-12-01T07:00:00Z', duration_s: 3000 }]);
    expect(first.summary).toBe('Found 3 · 0 already in Stride · 1 merged');
    const after: ExistingActivity[] = [
      { id: 'manual000000001', sport: 'run', start: '2026-12-01T07:00:00Z', duration_s: 3000, merged_from: first.merged[0]!.patch.merged_from },
      ...first.fresh.map((f, i) => ({ id: `new00000000000${i}`, sport: f.sport, start: f.start, duration_s: f.duration_s, external_id: f.external_id })),
    ];
    expect(reviewImport(parsed, after).summary).toBe('Found 3 · 3 already in Stride · 0 merged');
  });

  it('keeps Peloton class details when merging into a manual ride', () => {
    const peloton = inc('peloton:1', { source: 'peloton', sport: 'bike', title: '45 min PZ', instructor: 'Robin', output_kj: 520 });
    const [m] = reviewImport([peloton], [{ id: 'ride00000000001', sport: 'bike', start: '2026-12-01T07:00:00Z', duration_s: 3000 }]).merged;
    expect(m!.patch.class_meta).toEqual({ title: '45 min PZ', instructor: 'Robin' });
    expect(m!.patch.output_kj).toBe(520);
  });

  it('builds a plain stride_activities payload for new sessions', () => {
    const p = toActivityPayload(inc('garmin:x', { distance_m: null }));
    expect(p).toMatchObject({ sport: 'run', category: 'cardio', external_id: 'garmin:x', sources: ['garmin'], class_meta: { title: 'Run', instructor: '' } });
    expect('distance_m' in p).toBe(false);
  });
});
