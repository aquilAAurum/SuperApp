// Secondary Garmin / Peloton file importer and dedupe (SA-2026-012 §3.6, ST-2, T-104).
// Pure TypeScript, zero dependencies: Garmin CSV / TCX / GPX / FIT and Peloton workouts.csv. Every file is
// hostile until parsed: <= 10 MiB, <= 5,000 sessions, DOCTYPE / ENTITY refused (no XXE, no entity
// expansion), bounded binary reads, and every string is reduced to plain text (C0/C1 controls, bidi
// overrides, markup and spreadsheet-formula prefixes removed). Parsers never touch the DOM; the review
// screen renders results with textContent only.

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_SESSIONS = 5000;
export const MAX_TRACK_POINTS = 500_000;
export const DEDUPE_START_S = 120;
export const DEDUPE_DURATION_RATIO = 0.15;

export type ImportErrorCode = 'TOO_LARGE' | 'XXE' | 'MALFORMED' | 'TOO_MANY' | 'UNSUPPORTED';

/** The only error the importer throws. The message is safe to log (no file content). */
export class ImportError extends Error {
  readonly code: ImportErrorCode;
  constructor(code: ImportErrorCode, message: string) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
  }
}

export type Sport = 'run' | 'bike' | 'walk' | 'strength' | 'mobility' | 'swim' | 'other';

export interface ImportedSession {
  /** Stable per source activity, so a re-import is idempotent. */
  external_id: string;
  source: 'garmin' | 'peloton';
  sport: Sport;
  category: 'cardio' | 'strength' | 'mobility';
  /** ISO 8601 UTC, seconds precision. */
  start: string;
  duration_s: number;
  distance_m: number | null;
  hr_avg: number | null;
  hr_max: number | null;
  cadence_avg: number | null;
  power_avg_w: number | null;
  output_kj: number | null;
  kcal: number | null;
  /** Plain-text title and instructor (class_meta). */
  title: string;
  instructor: string;
}

export interface ParseOptions {
  /** Garmin CSV has no unit marker: distances are miles unless the account exports km. */
  distanceUnit?: 'mi' | 'km';
  /** Garmin CSV dates are local wall time; minutes east of UTC to convert them (default 0). */
  localOffsetMin?: number;
}

// ---------------------------------------------------------------- text hygiene

// C0 (except nothing: tab/CR/LF too), DEL, C1, zero-width and bidi controls, line/paragraph separators, BOM.
const INVISIBLE_RANGES: readonly (readonly [number, number])[] = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x061c, 0x061c],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x206f],
  [0xfeff, 0xfeff],
];
const isInvisible = (cp: number): boolean => INVISIBLE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);

/** Plain text only: no controls, bidi overrides, markup or formula prefixes; collapsed spaces; bounded. */
export function sanitizeText(input: unknown, max = 120): string {
  let s = typeof input === 'string' ? input : '';
  s = Array.from(s, (ch) => (isInvisible(ch.codePointAt(0)!) ? ' ' : ch)).join('');
  s = s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[=+\-@|%\s]+/, '');
  return s.slice(0, max).trim();
}

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/,/g, '');
  if (t === '' || t === '--') return null;
  const n = Number(t);
  return isFinite(n) ? n : null;
};

const inRange = (n: number | null, lo: number, hi: number): number | null => (n !== null && n >= lo && n <= hi ? n : null);
const round = (n: number | null, d = 0): number | null => (n === null ? null : Math.round(n * 10 ** d) / 10 ** d);

export function normalizeSport(raw: unknown): Sport {
  const s = sanitizeText(raw, 60).toLowerCase();
  if (/run|treadmill|jog/.test(s)) return 'run';
  if (/cycl|bik|ride|spin/.test(s)) return 'bike';
  if (/walk|hik/.test(s)) return 'walk';
  if (/strength|weight|gym|lift/.test(s)) return 'strength';
  if (/yoga|pilates|mobility|stretch|meditat|core|barre/.test(s)) return 'mobility';
  if (/swim/.test(s)) return 'swim';
  return 'other';
}

const categoryOf = (sport: Sport): ImportedSession['category'] => (sport === 'strength' ? 'strength' : sport === 'mobility' ? 'mobility' : 'cardio');

function guardSize(len: number): void {
  if (len > MAX_FILE_BYTES) throw new ImportError('TOO_LARGE', 'file is larger than 10 MiB');
}

function guardCount(n: number): void {
  if (n > MAX_SESSIONS) throw new ImportError('TOO_MANY', 'file has more than 5,000 sessions');
}

const isoSeconds = (ms: number): string => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');

function finish(s: Omit<ImportedSession, 'category'>): ImportedSession | null {
  const start = Date.parse(s.start);
  const duration = inRange(s.duration_s, 1, 7 * 86400);
  if (!isFinite(start) || start < Date.UTC(1990, 0, 1) || start > Date.now() + 366 * 86400000 || duration === null) return null;
  return {
    ...s,
    start: isoSeconds(start),
    duration_s: Math.round(duration),
    distance_m: round(inRange(s.distance_m, 0, 1_000_000)),
    hr_avg: round(inRange(s.hr_avg, 20, 260)),
    hr_max: round(inRange(s.hr_max, 20, 260)),
    cadence_avg: round(inRange(s.cadence_avg, 1, 300)),
    power_avg_w: round(inRange(s.power_avg_w, 1, 3000)),
    output_kj: round(inRange(s.output_kj, 0, 20000)),
    kcal: round(inRange(s.kcal, 0, 50000)),
    title: sanitizeText(s.title),
    instructor: sanitizeText(s.instructor),
    category: categoryOf(s.sport),
  };
}

// ---------------------------------------------------------------- CSV

/** RFC 4180 reader with a hard row cap; never evaluates anything. Returns rows of cells (header included). */
export function parseCsvRows(text: string, maxRows = MAX_SESSIONS + 1): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
      if (rows.length > maxRows) throw new ImportError('TOO_MANY', 'file has more than 5,000 sessions');
    } else cell += c;
  }
  if (quoted) throw new ImportError('MALFORMED', 'unterminated quoted field');
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  if (rows.length > maxRows) throw new ImportError('TOO_MANY', 'file has more than 5,000 sessions');
  return rows;
}

function table(text: string): { head: string[]; rows: string[][] } {
  const all = parseCsvRows(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  if (all.length === 0) return { head: [], rows: [] };
  return { head: all[0]!.map((h) => h.trim().toLowerCase()), rows: all.slice(1) };
}

const col = (head: string[], ...names: string[]): number => {
  for (const n of names) {
    const i = head.indexOf(n);
    if (i >= 0) return i;
  }
  for (const n of names) {
    const i = head.findIndex((h) => h.startsWith(n));
    if (i >= 0) return i;
  }
  return -1;
};

/** "1:02:03", "62:03" or "3723" to seconds. */
export function parseClock(v: string): number | null {
  const t = v.trim();
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(t)) return null;
  const parts = t.split(':').map(Number);
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

const NAMED_OFFSET: Record<string, number> = { UTC: 0, GMT: 0, EST: -300, EDT: -240, CST: -360, CDT: -300, MST: -420, MDT: -360, PST: -480, PDT: -420 };

/** "2026-12-01 07:30:00", "2026-12-01 07:30 (-05)", "2026-12-01 07:30 (EST)" or ISO to epoch ms. */
export function parseLocalTimestamp(v: string, defaultOffsetMin = 0): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(?:Z|\(?([+-]\d{2}(?::?\d{2})?|[A-Za-z]{2,4})\)?)?$/.exec(v.trim());
  if (!m) return null;
  let off = defaultOffsetMin;
  const z = m[7];
  if (v.trim().endsWith('Z')) off = 0;
  else if (z) {
    const named = NAMED_OFFSET[z.toUpperCase()];
    if (named !== undefined) off = named;
    else if (/^[+-]\d/.test(z)) {
      const d = z.replace(':', '');
      off = (z.startsWith('-') ? -1 : 1) * (Number(d.slice(1, 3)) * 60 + Number(d.slice(3, 5) || 0));
    }
  }
  const ms = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +(m[6] ?? 0)) - off * 60000;
  return isFinite(ms) ? ms : null;
}

export function parseGarminCsv(text: string, opts: ParseOptions = {}): ImportedSession[] {
  guardSize(text.length);
  const { head, rows } = table(text);
  const iType = col(head, 'activity type');
  const iDate = col(head, 'date');
  const iTime = col(head, 'time', 'elapsed time');
  if (iDate < 0 || iTime < 0) throw new ImportError('MALFORMED', 'not a Garmin activities CSV');
  const iTitle = col(head, 'title');
  const iDist = col(head, 'distance');
  const iCal = col(head, 'calories');
  const iHr = col(head, 'avg hr');
  const iMax = col(head, 'max hr');
  const iCad = col(head, 'avg run cadence', 'avg bike cadence', 'avg cadence');
  const iPow = col(head, 'avg power');
  const factor = opts.distanceUnit === 'km' ? 1000 : 1609.344;
  const out: ImportedSession[] = [];
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '') : '');
  for (const r of rows) {
    const ms = parseLocalTimestamp(cell(r, iDate), opts.localOffsetMin ?? 0);
    const sport = normalizeSport(cell(r, iType));
    const dist = num(cell(r, iDist));
    const cad = num(cell(r, iCad));
    const s = ms === null ? null : finish({
      external_id: `garmin:${Math.floor(ms / 1000)}:${Math.round(parseClock(cell(r, iTime)) ?? 0)}`,
      source: 'garmin',
      sport,
      start: new Date(ms).toISOString(),
      duration_s: parseClock(cell(r, iTime)) ?? 0,
      distance_m: dist === null ? null : dist * factor,
      hr_avg: num(cell(r, iHr)),
      hr_max: num(cell(r, iMax)),
      cadence_avg: cad !== null && sport === 'run' && cad < 120 ? cad * 2 : cad,
      power_avg_w: num(cell(r, iPow)),
      output_kj: null,
      kcal: num(cell(r, iCal)),
      title: cell(r, iTitle),
      instructor: '',
    });
    if (s) out.push(s);
  }
  return out;
}

export function parsePelotonCsv(text: string): ImportedSession[] {
  guardSize(text.length);
  const { head, rows } = table(text);
  const iTs = col(head, 'workout timestamp');
  const iLen = col(head, 'length (minutes)');
  if (iTs < 0 || iLen < 0) throw new ImportError('MALFORMED', 'not a Peloton workouts CSV');
  const iDisc = col(head, 'fitness discipline');
  const iTitle = col(head, 'title');
  const iInstr = col(head, 'instructor name');
  const iOut = col(head, 'total output');
  const iW = col(head, 'avg. watts');
  const iCad = col(head, 'avg. cadence');
  const iDist = col(head, 'distance (mi)');
  const iCal = col(head, 'calories burned');
  const iHr = col(head, 'avg. heartrate');
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '') : '');
  const out: ImportedSession[] = [];
  for (const r of rows) {
    const ms = parseLocalTimestamp(cell(r, iTs));
    const minutes = num(cell(r, iLen));
    const dist = num(cell(r, iDist));
    const s = ms === null || minutes === null ? null : finish({
      external_id: `peloton:${Math.floor(ms / 1000)}`,
      source: 'peloton',
      sport: normalizeSport(cell(r, iDisc) || cell(r, iTitle)),
      start: new Date(ms).toISOString(),
      duration_s: minutes * 60,
      distance_m: dist === null ? null : dist * 1609.344,
      hr_avg: num(cell(r, iHr)),
      hr_max: null,
      cadence_avg: num(cell(r, iCad)),
      power_avg_w: num(cell(r, iW)),
      output_kj: num(cell(r, iOut)),
      kcal: num(cell(r, iCal)),
      title: cell(r, iTitle),
      instructor: cell(r, iInstr),
    });
    if (s) out.push(s);
  }
  return out;
}

// ---------------------------------------------------------------- XML (TCX, GPX): text scanning only

/** Refuses any DOCTYPE or ENTITY declaration before a single tag is read (XXE and entity expansion). */
export function assertNoDtd(xml: string): void {
  if (/<!\s*(?:DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION)|<\?xml-stylesheet|\bSYSTEM\s+["']|\bPUBLIC\s+["']/i.test(xml)) {
    throw new ImportError('XXE', 'DOCTYPE and ENTITY declarations are not accepted');
  }
}

const decodeXml = (s: string): string =>
  s.replace(/&(amp|lt|gt|quot|apos);/g, (_, n: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[n]!).replace(/&#?\w+;/g, '');

const tag = (xml: string, name: string): string | null => {
  const m = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${name}>`).exec(xml);
  return m ? decodeXml(m[1]!.trim()) : null;
};

const attr = (open: string, name: string): string | null => {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(open);
  return m ? decodeXml(m[1]!) : null;
};

const blocks = (xml: string, name: string): { open: string; body: string }[] => {
  const re = new RegExp(`<(?:\\w+:)?${name}(\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g');
  const out: { open: string; body: string }[] = [];
  for (const m of xml.matchAll(re)) {
    out.push({ open: m[1] ?? '', body: m[2]! });
    guardCount(out.length);
  }
  return out;
};

function xmlText(text: string): string {
  guardSize(text.length);
  assertNoDtd(text);
  if (!/<\w/.test(text)) throw new ImportError('MALFORMED', 'not XML');
  return text;
}

export function parseTcx(text: string): ImportedSession[] {
  const xml = xmlText(text);
  if (!/<(?:\w+:)?TrainingCenterDatabase\b/.test(xml)) throw new ImportError('MALFORMED', 'not a TCX file');
  const out: ImportedSession[] = [];
  for (const act of blocks(xml, 'Activity')) {
    const id = tag(act.body, 'Id');
    const laps = blocks(act.body, 'Lap');
    if (!id || laps.length === 0) continue;
    const startMs = Date.parse(laps[0] ? (attr(laps[0].open, 'StartTime') ?? id) : id);
    let dur = 0;
    let dist = 0;
    let kcal = 0;
    let hrW = 0;
    let hrMax = 0;
    let cadW = 0;
    let cadT = 0;
    for (const lap of laps) {
      const t = num(tag(lap.body, 'TotalTimeSeconds')) ?? 0;
      dur += t;
      dist += num(tag(lap.body, 'DistanceMeters')) ?? 0;
      kcal += num(tag(lap.body, 'Calories')) ?? 0;
      const avg = num(tag(tag2(lap.body, 'AverageHeartRateBpm'), 'Value'));
      hrW += (avg ?? 0) * t;
      hrMax = Math.max(hrMax, num(tag(tag2(lap.body, 'MaximumHeartRateBpm'), 'Value')) ?? 0);
      const cad = num(tag(lap.body, 'AvgRunCadence')) ?? num(tag(lap.body, 'Cadence'));
      if (cad !== null) {
        cadW += cad * t;
        cadT += t;
      }
    }
    const sport = normalizeSport(attr(act.open, 'Sport'));
    const cad = cadT > 0 ? cadW / cadT : null;
    const s = finish({
      external_id: `garmin:${Math.floor(startMs / 1000)}:${Math.round(dur)}`,
      source: 'garmin',
      sport,
      start: new Date(startMs).toISOString(),
      duration_s: dur,
      distance_m: dist || null,
      hr_avg: hrW > 0 && dur > 0 ? hrW / dur : null,
      hr_max: hrMax || null,
      cadence_avg: cad !== null && sport === 'run' && cad < 120 ? cad * 2 : cad,
      power_avg_w: null,
      output_kj: null,
      kcal: kcal || null,
      title: '',
      instructor: '',
    });
    if (s) out.push(s);
    guardCount(out.length);
  }
  return out;
}

/** Inner XML of the first element, for nested lookups. */
function tag2(xml: string, name: string): string {
  const m = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(xml);
  return m ? m[1]! : '';
}

function haversineM(a: [number, number], b: [number, number]): number {
  const R = 6371008.8;
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLon = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function parseGpx(text: string): ImportedSession[] {
  const xml = xmlText(text);
  if (!/<(?:\w+:)?gpx\b/.test(xml)) throw new ImportError('MALFORMED', 'not a GPX file');
  const out: ImportedSession[] = [];
  for (const trk of blocks(xml, 'trk')) {
    let n = 0;
    let first = NaN;
    let last = NaN;
    let dist = 0;
    let prev: [number, number] | null = null;
    let hrSum = 0;
    let hrN = 0;
    let hrMax = 0;
    let cadSum = 0;
    let cadN = 0;
    for (const pt of blocks(trk.body, 'trkpt')) {
      if (++n > MAX_TRACK_POINTS) throw new ImportError('TOO_MANY', 'track has too many points');
      const lat = num(attr(pt.open, 'lat'));
      const lon = num(attr(pt.open, 'lon'));
      const t = Date.parse(tag(pt.body, 'time') ?? '');
      if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      if (isFinite(t)) {
        if (!isFinite(first)) first = t;
        last = t;
      }
      if (prev) dist += haversineM(prev, [lat, lon]);
      prev = [lat, lon];
      const hr = num(tag(pt.body, 'hr'));
      if (hr !== null && hr > 0) {
        hrSum += hr;
        hrN++;
        hrMax = Math.max(hrMax, hr);
      }
      const cad = num(tag(pt.body, 'cad'));
      if (cad !== null && cad > 0) {
        cadSum += cad;
        cadN++;
      }
    }
    if (!isFinite(first) || !isFinite(last)) continue;
    const sport = normalizeSport(tag(trk.body.replace(/<(?:\w+:)?trkseg[\s\S]*$/, ''), 'type') ?? tag(trk.body, 'name'));
    const cad = cadN ? cadSum / cadN : null;
    const dur = (last - first) / 1000;
    const s = finish({
      external_id: `garmin:${Math.floor(first / 1000)}:${Math.round(dur)}`,
      source: 'garmin',
      sport,
      start: new Date(first).toISOString(),
      duration_s: dur,
      distance_m: dist || null,
      hr_avg: hrN ? hrSum / hrN : null,
      hr_max: hrMax || null,
      cadence_avg: cad !== null && sport === 'run' && cad < 120 ? cad * 2 : cad,
      power_avg_w: null,
      output_kj: null,
      kcal: null,
      title: tag(trk.body.replace(/<(?:\w+:)?trkseg[\s\S]*$/, ''), 'name') ?? '',
      instructor: '',
    });
    if (s) out.push(s);
    guardCount(out.length);
  }
  return out;
}

// ---------------------------------------------------------------- FIT (binary, bounded)

const FIT_EPOCH_MS = Date.UTC(1989, 11, 31);
const FIT_SPORT: Record<number, Sport> = { 1: 'run', 2: 'bike', 4: 'strength', 5: 'swim', 11: 'walk', 10: 'strength', 15: 'other', 21: 'mobility' };

interface FitDef {
  global: number;
  little: boolean;
  fields: { num: number; size: number }[];
  dev: number;
  size: number;
}

/**
 * Reads session messages (global 18) from a .FIT activity file. Every read is bounds-checked against the
 * declared data size; each loop turn consumes at least one byte, so malformed input cannot spin.
 */
export function parseFit(bytes: Uint8Array): ImportedSession[] {
  guardSize(bytes.length);
  if (bytes.length < 14) throw new ImportError('MALFORMED', 'FIT file too short');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = view.getUint8(0);
  if ((headerSize !== 12 && headerSize !== 14) || String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!) !== '.FIT') {
    throw new ImportError('MALFORMED', 'not a FIT file');
  }
  const dataSize = view.getUint32(4, true);
  const end = headerSize + dataSize;
  if (end > bytes.length) throw new ImportError('MALFORMED', 'FIT data size exceeds the file');

  const defs = new Map<number, FitDef>();
  const out: ImportedSession[] = [];
  const need = (pos: number, n: number) => {
    if (pos + n > end) throw new ImportError('MALFORMED', 'FIT record runs past the end of data');
  };
  const uint = (pos: number, size: number, little: boolean): number | null => {
    let v = 0;
    let allFf = true;
    for (let i = 0; i < size; i++) {
      const b = bytes[pos + (little ? size - 1 - i : i)]!;
      if (b !== 0xff) allFf = false;
      v = v * 256 + b;
    }
    return allFf || size > 4 ? null : v;
  };

  let pos = headerSize;
  while (pos < end) {
    const h = bytes[pos++]!;
    let local: number;
    let isDef = false;
    let hasDev = false;
    if (h & 0x80) local = (h >> 5) & 0x03; // compressed timestamp header (data message)
    else {
      local = h & 0x0f;
      isDef = (h & 0x40) !== 0;
      hasDev = (h & 0x20) !== 0;
    }
    if (isDef) {
      need(pos, 5);
      const little = bytes[pos + 1] === 0;
      const global = uint(pos + 2, 2, little) ?? 0xffff;
      const count = bytes[pos + 4]!;
      pos += 5;
      need(pos, count * 3);
      const fields: FitDef['fields'] = [];
      let size = 0;
      for (let i = 0; i < count; i++) {
        fields.push({ num: bytes[pos]!, size: bytes[pos + 1]! });
        size += bytes[pos + 1]!;
        pos += 3;
      }
      let dev = 0;
      if (hasDev) {
        need(pos, 1);
        const dc = bytes[pos++]!;
        need(pos, dc * 3);
        for (let i = 0; i < dc; i++) {
          dev += bytes[pos + 1]!;
          pos += 3;
        }
      }
      defs.set(local, { global, little, fields, dev, size });
      continue;
    }
    const def = defs.get(local);
    if (!def) throw new ImportError('MALFORMED', 'FIT data message without a definition');
    need(pos, def.size + def.dev);
    if (def.global === 18) {
      const f: Record<number, number | null> = {};
      let p = pos;
      for (const fd of def.fields) {
        f[fd.num] = uint(p, fd.size, def.little);
        p += fd.size;
      }
      const sport: Sport = FIT_SPORT[f[5] ?? -1] ?? 'other';
      const startMs = f[2] === null || f[2] === undefined ? NaN : FIT_EPOCH_MS + f[2] * 1000;
      const dur = (f[7] ?? f[8] ?? NaN) / 1000;
      const cad = f[18] ?? null;
      if (isFinite(startMs) && isFinite(dur)) {
        const s = finish({
          external_id: `garmin:${Math.floor(startMs / 1000)}:${Math.round(dur)}`,
          source: 'garmin',
          sport,
          start: new Date(startMs).toISOString(),
          duration_s: dur,
          distance_m: f[9] === null || f[9] === undefined ? null : f[9] / 100,
          hr_avg: f[16] ?? null,
          hr_max: f[17] ?? null,
          cadence_avg: cad !== null && sport === 'run' ? cad * 2 : cad,
          power_avg_w: f[20] ?? null,
          output_kj: null,
          kcal: f[11] ?? null,
          title: '',
          instructor: '',
        });
        if (s) out.push(s);
        guardCount(out.length);
      }
    }
    pos += def.size + def.dev;
  }
  return out;
}

// ---------------------------------------------------------------- entry point

/** Parses one picked file by extension and content. Throws ImportError only. */
export function parseImportFile(name: string, bytes: Uint8Array, opts: ParseOptions = {}): ImportedSession[] {
  guardSize(bytes.length);
  const ext = /\.([a-z0-9]{2,4})$/i.exec(name.trim())?.[1]?.toLowerCase() ?? '';
  if (ext === 'fit') return parseFit(bytes);
  if (ext !== 'csv' && ext !== 'tcx' && ext !== 'gpx') throw new ImportError('UNSUPPORTED', 'unsupported file type');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ImportError('MALFORMED', 'file is not valid UTF-8 text');
  }
  if (ext === 'tcx') return parseTcx(text);
  if (ext === 'gpx') return parseGpx(text);
  return /workout timestamp/i.test(text.slice(0, 2000)) ? parsePelotonCsv(text) : parseGarminCsv(text, opts);
}

// ---------------------------------------------------------------- dedupe and review

/** What Stride already holds for a session (a `stride_activities` row, reduced). */
export interface ExistingActivity {
  id: string;
  sport: string;
  start: string;
  duration_s: number | null;
  external_id?: string | null;
  merged_from?: string[] | null;
  distance_m?: number | null;
  hr_avg?: number | null;
  hr_max?: number | null;
  cadence_avg?: number | null;
  power_avg_w?: number | null;
  output_kj?: number | null;
  kcal?: number | null;
  class_meta?: { title?: string; instructor?: string } | null;
}

export const sportsCompatible = (a: string, b: string): boolean => {
  if (a === b) return true;
  if (a === 'other' || b === 'other') return true;
  return (a === 'run' && b === 'walk') || (a === 'walk' && b === 'run');
};

/** Same effort seen twice: starts within 120 s, durations within 15 percent, compatible sports. */
export function isSameSession(a: { start: string; duration_s: number | null; sport: string }, b: { start: string; duration_s: number | null; sport: string }): boolean {
  const sa = Date.parse(a.start);
  const sb = Date.parse(b.start);
  if (!isFinite(sa) || !isFinite(sb) || Math.abs(sa - sb) > DEDUPE_START_S * 1000) return false;
  if (!sportsCompatible(a.sport, b.sport)) return false;
  const da = a.duration_s ?? 0;
  const db = b.duration_s ?? 0;
  if (da <= 0 || db <= 0) return false;
  return Math.abs(da - db) / Math.max(da, db) <= DEDUPE_DURATION_RATIO;
}

const FILLABLE = ['distance_m', 'hr_avg', 'hr_max', 'cadence_avg', 'power_avg_w', 'output_kj', 'kcal'] as const;

export interface MergedRow {
  incoming: ImportedSession;
  existingId: string;
  /** Only fields the existing row lacked, plus the updated provenance. Existing values are never overwritten. */
  patch: Partial<Record<(typeof FILLABLE)[number], number>> & { class_meta?: { title: string; instructor: string }; merged_from: string[] };
  kept: string[];
}

export interface ImportReview {
  found: number;
  fresh: ImportedSession[];
  merged: MergedRow[];
  already: ImportedSession[];
  /** `Found N · M already in Stride · K merged` */
  summary: string;
  /** Plain words for screen readers. */
  spoken: string;
}

const known = (e: ExistingActivity): Set<string> => new Set([...(e.external_id ? [e.external_id] : []), ...(e.merged_from ?? [])]);

/**
 * Classifies parsed sessions against what Stride holds. Idempotent: anything whose external_id is already
 * recorded (as the row's own id or in merged_from) is `already`, so a second import reads
 * "Found 14 · 14 already in Stride · 0 merged" and imports nothing. Never writes; the owner confirms.
 */
export function reviewImport(parsed: readonly ImportedSession[], existing: readonly ExistingActivity[]): ImportReview {
  const seen = new Set<string>();
  const unique = parsed.filter((p) => (seen.has(p.external_id) ? false : (seen.add(p.external_id), true)));
  const byId = new Map<string, ExistingActivity>();
  for (const e of existing) for (const id of known(e)) byId.set(id, e);
  const fresh: ImportedSession[] = [];
  const merged: MergedRow[] = [];
  const already: ImportedSession[] = [];
  const claimed = new Set<string>();
  for (const inc of unique) {
    if (byId.has(inc.external_id)) {
      already.push(inc);
      continue;
    }
    const twin = existing.find((e) => !claimed.has(e.id) && isSameSession(inc, { start: e.start, duration_s: e.duration_s, sport: e.sport }));
    if (!twin) {
      fresh.push(inc);
      continue;
    }
    claimed.add(twin.id);
    const patch: MergedRow['patch'] = { merged_from: [...(twin.merged_from ?? []), inc.external_id] };
    const kept: string[] = [];
    for (const f of FILLABLE) {
      const have = twin[f];
      const add = inc[f];
      if ((have === null || have === undefined) && add !== null) {
        patch[f] = add;
        kept.push(f);
      }
    }
    if (inc.instructor || inc.title) {
      if (!twin.class_meta || (!twin.class_meta.title && !twin.class_meta.instructor)) {
        patch.class_meta = { title: inc.title, instructor: inc.instructor };
        kept.push('class_meta');
      }
    }
    merged.push({ incoming: inc, existingId: twin.id, patch, kept });
  }
  const n = unique.length;
  return {
    found: n,
    fresh,
    merged,
    already,
    summary: `Found ${n} · ${already.length} already in Stride · ${merged.length} merged`,
    spoken: `Found ${n} sessions, ${already.length} already in Stride, ${merged.length} merged`,
  };
}

/** Deterministic `stride_activities` payload for a new session (the owner confirmed it on the review screen). */
export function toActivityPayload(s: ImportedSession): Record<string, unknown> {
  return {
    sport: s.sport,
    category: s.category,
    start: s.start,
    duration_s: s.duration_s,
    ...(s.distance_m !== null ? { distance_m: s.distance_m } : {}),
    ...(s.hr_avg !== null ? { hr_avg: s.hr_avg } : {}),
    ...(s.hr_max !== null ? { hr_max: s.hr_max } : {}),
    ...(s.cadence_avg !== null ? { cadence_avg: s.cadence_avg } : {}),
    ...(s.power_avg_w !== null ? { power_avg_w: s.power_avg_w } : {}),
    ...(s.output_kj !== null ? { output_kj: s.output_kj } : {}),
    ...(s.kcal !== null ? { kcal: s.kcal } : {}),
    external_id: s.external_id,
    sources: [s.source],
    ...(s.title || s.instructor ? { class_meta: { title: s.title, instructor: s.instructor } } : {}),
  };
}
