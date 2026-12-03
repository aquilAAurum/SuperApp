// Test checklist (SA-2026-013): the checklist data model, results, progress and filters. Pure, so
// the report generator, the UI and the unit tests share one definition.

/** Keep equal to app.json and package.json (model.test.ts checks). */
export const APP_VERSION = '0.1.0';

export type Severity = 'Critical' | 'High' | 'Medium' | 'Low';
export type Result = '' | 'pass' | 'fail' | 'blocked' | 'na';

export const RESULTS: readonly Exclude<Result, ''>[] = ['pass', 'fail', 'blocked', 'na'];
export const RESULT_LABEL: Record<Result, string> = { '': 'Not done', pass: 'PASS', fail: 'FAIL', blocked: 'BLOCKED', na: 'N/A' };

/** A number to record, `runs` times (e.g. three cold starts in ms). */
export interface Measure {
  key: string;
  label: string;
  unit: string;
  runs: number;
}

/** A screenshot Nick takes with Android's own screenshot; `suffix` tells several apart. */
export interface ShotSpec {
  suffix: string;
  /** What must be visible in it. */
  shows: string;
  /** A screen recording instead of a screenshot (timed rows). */
  video?: boolean;
}

export interface Item {
  id: string;
  section: string;
  title: string;
  /** The standard or criterion it checks (D10 "Check · Standard"). */
  standard?: string;
  pre: string[];
  steps: string[];
  expected: string;
  measures: Measure[];
  shots: ShotSpec[];
  severity: Severity;
}

export interface Checklist {
  /** `p2-1`: used in records. */
  id: string;
  /** `P2-1`: used in file names and titles. */
  label: string;
  title: string;
  /** Where the rows come from (repository paths). */
  source: string;
  /** Newest first on the Checklists screen. */
  order: number;
  items: Item[];
}

export interface Run {
  id: string;
  checklist: string;
  build: string;
  started_at: string;
  deleted?: boolean;
}

export interface ShotState {
  taken: boolean;
  label: string;
}

export interface ItemResult {
  id: string;
  run: string;
  checklist: string;
  item: string;
  result: Result;
  values: Record<string, (number | null)[]>;
  note: string;
  shots: Record<string, ShotState>;
  at: string;
  deleted?: boolean;
}

export const COLLECTIONS = { runs: 'uat_runs', results: 'uat_results' } as const;

export const emptyResult = (run: string, checklist: string, item: string): ItemResult => ({
  id: resultId(run, item),
  run,
  checklist,
  item,
  result: '',
  values: {},
  note: '',
  shots: {},
  at: '',
});

/**
 * One record per run and item: its id is derived from both (15 chars, a-z0-9, like PocketBase ids),
 * so a second tap or a second device updates the same row instead of adding one.
 */
export function resultId(run: string, item: string): string {
  const s = `${run}/${item}`;
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
    b = (b ^ (b >>> 13)) >>> 0;
  }
  return ('u' + a.toString(36).padStart(7, '0') + b.toString(36).padStart(7, '0')).slice(0, 15);
}

export const shotKey = (s: ShotSpec) => s.suffix || 'main';

/** `P2-1_F-2.png`, `P2-1_F-6_dark.png` for one of several, `.mp4` for a screen recording. */
export function shotFile(c: Pick<Checklist, 'label'>, item: Pick<Item, 'id'>, s: ShotSpec): string {
  return `${c.label}_${item.id}${s.suffix ? `_${s.suffix}` : ''}.${s.video ? 'mp4' : 'png'}`;
}

/** Results as entered, keyed by item id (deleted rows ignored). */
export function byItem(results: ItemResult[], run: string | null): Map<string, ItemResult> {
  const m = new Map<string, ItemResult>();
  if (!run) return m;
  for (const r of results) if (r.run === run && !r.deleted) m.set(r.item, r);
  return m;
}

export interface Progress {
  total: number;
  done: number;
  pass: number;
  fail: number;
  blocked: number;
  na: number;
  notDone: number;
  shotsTaken: number;
  shotsRequired: number;
}

export function progress(c: Checklist, results: Map<string, ItemResult>): Progress {
  const p: Progress = { total: c.items.length, done: 0, pass: 0, fail: 0, blocked: 0, na: 0, notDone: 0, shotsTaken: 0, shotsRequired: 0 };
  for (const item of c.items) {
    const r = results.get(item.id);
    const res = r?.result ?? '';
    if (res === '') p.notDone++;
    else {
      p.done++;
      p[res]++;
    }
    p.shotsRequired += item.shots.length;
    for (const s of item.shots) if (r?.shots[shotKey(s)]?.taken) p.shotsTaken++;
  }
  return p;
}

export type Filter = 'all' | 'notdone' | 'problems';
export const FILTER_LABEL: Record<Filter, string> = { all: 'All', notdone: 'Not done', problems: 'Failed or blocked' };

export function filterItems(c: Checklist, results: Map<string, ItemResult>, f: Filter): Item[] {
  return c.items.filter((item) => {
    const res = results.get(item.id)?.result ?? '';
    if (f === 'notdone') return res === '';
    if (f === 'problems') return res === 'fail' || res === 'blocked';
    return true;
  });
}

/** Sections in checklist order. */
export function sections(items: Item[]): { section: string; items: Item[] }[] {
  const out: { section: string; items: Item[] }[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (last && last.section === item.section) last.items.push(item);
    else out.push({ section: item.section, items: [item] });
  }
  return out;
}

/** "412 / 398 / 405 ms (median 405)" for one measurement; '' when nothing entered. */
export function formatMeasure(m: Measure, values: (number | null)[] | undefined): string {
  const nums = (values ?? []).slice(0, m.runs);
  if (!nums.some((v) => typeof v === 'number')) return '';
  const shown = Array.from({ length: m.runs }, (_, i) => (typeof nums[i] === 'number' ? String(nums[i]) : '–'));
  const got = nums.filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
  const median = got.length >= 2 ? ` (median ${got.length % 2 ? got[(got.length - 1) / 2] : round((got[got.length / 2 - 1]! + got[got.length / 2]!) / 2)})` : '';
  return `${m.label}: ${shown.join(' / ')}${m.unit ? ` ${m.unit}` : ''}${median}`;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** A number typed on the phone ("412", "8,3" or "8.3"); null when empty or not a number. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** The newest run of a checklist (by start time), if any. */
export function latestRun(runs: Run[], checklist: string): Run | null {
  return runs.filter((r) => r.checklist === checklist && !r.deleted).sort((a, b) => b.started_at.localeCompare(a.started_at))[0] ?? null;
}
