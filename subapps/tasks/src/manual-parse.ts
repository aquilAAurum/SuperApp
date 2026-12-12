// Heuristic manual sections (Home Director 0.3.0, HD-14). Pure: takes the page text from pdf-text.ts and finds
// the parts an owner looks for: table of contents, routine maintenance (with cadences that can become repeating
// checklist items), spare parts with part numbers, warranty and service details, and troubleshooting / FAQ.
// Headings are guessed from short title-like lines and sorted by keywords; anything not recognised stays in the
// full text, which is always kept (by page) so nothing is lost to a wrong guess.
import { sanitizeText } from './model.ts';
import type { PdfText } from './pdf-text.ts';

export type SectionKind = 'maintenance' | 'parts' | 'warranty' | 'troubleshooting';

export interface ManualSection {
  kind: SectionKind;
  title: string;
  /** 1-based page the heading is on. */
  page: number;
  lines: string[];
}

export interface Routine {
  /** A short, checklist-ready title. */
  title: string;
  /** The sentence it came from. */
  text: string;
  /** Interval in days (recur.ts encoding: 30 = monthly, 91 = quarterly, 182 = 6 months, 365 = yearly), or null. */
  interval_days: number | null;
  page: number;
}

export interface SparePart {
  name: string;
  number: string;
  page: number;
}

export interface ParsedManual {
  v: 1;
  pages: string[][];
  toc: Array<{ title: string; page: number | null }>;
  sections: ManualSection[];
  maintenance: Routine[];
  parts: SparePart[];
  /** Warranty and service highlights (lengths, phone numbers, websites, how to get service). */
  warranty: string[];
  /** Why there is no text, when there is none. */
  problem?: 'scanned' | 'protected' | 'unreadable';
}

const LIMITS = { sectionLines: 400, sectionsPerKind: 12, routines: 30, parts: 300, warranty: 30, toc: 300 };

const KIND_RE: Array<[SectionKind, RegExp]> = [
  ['troubleshooting', /\b(troubleshoot\w*|trouble ?shooting|faq|frequently asked|problems? and solutions?|before (you )?call(ing)? for service|error codes?|diagnos\w*|solving common|common problems)\b/i],
  ['warranty', /\b(warrant\w*|guarantee|customer (care|service|support)|service (and|&) support|consumer (support|services?)|for service|getting service|service information|limited warranty)\b/i],
  ['parts', /\b(parts? (list|catalog(ue)?|diagram|breakdown)|replacement parts|spare parts|accessor(y|ies)|parts and accessories|ordering parts|exploded view)\b/i],
  ['maintenance', /\b(maintenance|care and cleaning|cleaning( and care)?|caring for|routine (care|maintenance)|upkeep|periodic|servicing|filter replacement|replacing the filter|seasonal (care|maintenance)|winteriz\w*|descal\w*)\b/i],
];

const TOC_LINE = /^(.{3,90}?)\s*(?:\.{2,}|…+|·{2,}|\s{2,}|\s-\s|\.\s)\s*(\d{1,4})$/;
const TOC_TAIL = /^(.{3,90}?[A-Za-z)])\s+(\d{1,4})$/;

/** Is this line a heading? Short, no sentence punctuation at the end, mostly letters, title or upper case. */
export function looksLikeHeading(line: string): boolean {
  const t = line.trim();
  if (t.length < 3 || t.length > 60) return false;
  if (/[.,;:!?]$/.test(t) && !/^\d+(\.\d+)*\.?\s/.test(t)) return false;
  if (TOC_LINE.test(t)) return false;
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length < 3 || letters.length < t.replace(/\s/g, '').length * 0.6) return false;
  const words = t.replace(/^\d+(\.\d+)*\.?\s+/, '').split(/\s+/);
  if (words.length > 8) return false;
  if (letters === letters.toUpperCase()) return true;
  const small = /^(a|an|and|or|the|of|for|to|in|on|with|your|by|&)$/i;
  return words.every((w) => small.test(w) || /^[A-Z0-9(]/.test(w));
}

export function classifyHeading(line: string): SectionKind | null {
  for (const [kind, re] of KIND_RE) if (re.test(line)) return kind;
  return null;
}

// ---- cadences in sentences -------------------------------------------------------------------------------

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, eighteen: 18, twenty: 20, thirty: 30 };
const toN = (w: string): number => (/^\d+$/.test(w) ? Number(w) : NUM[w.toLowerCase()] ?? 0);

/** The interval a sentence names, in recur.ts days, or null. "every 3 months" → 91, "monthly" → 30, "annually" → 365. */
export function cadenceIn(text: string): number | null {
  const t = text.toLowerCase();
  const every = /\b(?:every|each|once every)\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen|twenty|thirty)\s*(?:to\s+\S+\s+)?(day|week|month|year)s?\b/.exec(t);
  if (every) {
    const n = toN(every[1]!);
    const unit = every[2]!;
    if (n > 0) {
      if (unit === 'day') return Math.min(3650, n);
      if (unit === 'week') return Math.min(3650, n * 7);
      if (unit === 'month') return n === 3 ? 91 : n === 6 ? 182 : n === 12 ? 365 : Math.min(3630, n * 30);
      return n === 1 ? 365 : Math.min(3650, n * 365);
    }
  }
  if (/\b(daily|every day|each day|once a day|after each use|after every use)\b/.test(t)) return 1;
  if (/\b(weekly|every week|each week|once a week)\b/.test(t)) return 7;
  if (/\b(monthly|every month|each month|once a month)\b/.test(t)) return 30;
  if (/\b(quarterly|every season|each season|seasonally|four times a year)\b/.test(t)) return 91;
  if (/\b(twice a year|semi-?annually|two times a year|every spring and fall|spring and fall)\b/.test(t)) return 182;
  if (/\b(annually|yearly|every year|each year|once a year)\b/.test(t)) return 365;
  return null;
}

const ACTION = /\b(clean|replac|chang|check|inspect|test|lubricat|oil|drain|flush|descal|de-?lim|wip|vacuum|empt|remov|rins|tighten|servic|sanitiz|defrost|reset|run)\w*/i;

function shortTitle(sentence: string): string {
  let s = sentence.replace(/\s+/g, ' ').trim().replace(/[.;:]+$/, '');
  // Prefer the imperative clause that holds the action ("Clean the filter every month").
  const at = s.search(ACTION);
  if (at > 0 && at < 60) s = s.slice(at);
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (s.length <= 90) return s;
  const cut = s.slice(0, 90);
  return `${cut.slice(0, Math.max(40, cut.lastIndexOf(' ')))}…`;
}

/** Sentences, never running across a heading or a bullet: headings and list items start a new paragraph. */
function sentences(lines: readonly string[]): string[] {
  const paras: string[] = [];
  let cur = '';
  for (const l of lines) {
    if (looksLikeHeading(l) || /^[•▪●■\-–]\s/.test(l) || /^\d{1,2}[.)]\s/.test(l)) {
      if (cur) paras.push(cur);
      cur = looksLikeHeading(l) ? '' : l.replace(/^[•▪●■\-–]\s+/, '');
    } else cur = cur ? `${cur} ${l}` : l;
  }
  if (cur) paras.push(cur);
  return paras
    .flatMap((p) => p.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z0-9])|\s+[•▪●■]\s+/))
    .map((x) => x.trim())
    .filter((x) => x.length >= 8 && x.length <= 400);
}

// ---- parts -----------------------------------------------------------------------------------------------

const PART_NO = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9][A-Z0-9-]{4,19}\b|\b\d{6,12}\b/g;
const NOT_PART = /^(ISO\d+|UL\d+|CSA|ANSI|NSF\d*|\d{4}-\d{2}-\d{2}|\d{3}-\d{3}-\d{4}|1-?800.*)$/i;

function partsFrom(lines: readonly string[], page: number, out: SparePart[], seen: Set<string>): void {
  for (const line of lines) {
    if (out.length >= LIMITS.parts) return;
    if (/\b(\d{3}[-. )]\s?\d{3}[-. ]\d{4})\b/.test(line)) continue; // phone numbers
    const nums = [...line.matchAll(PART_NO)].map((m) => m[0]).filter((n) => !NOT_PART.test(n) && !/^\d{1,4}$/.test(n));
    if (nums.length === 0) continue;
    const number = nums[nums.length - 1]!;
    const name = line
      .replace(number, '')
      .replace(/\.{2,}|…+/g, ' ')
      .replace(/^\s*\d{1,3}[.)]?\s+/, '')
      .replace(/\b(part|item|no\.?|#|qty\.?\s*\d*)\s*:?\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!/[A-Za-z]{3}/.test(name) || seen.has(number)) continue;
    seen.add(number);
    out.push({ name: sanitizeText(name, { max: 100 }), number, page });
  }
}

// ---- main ------------------------------------------------------------------------------------------------

const WARRANTY_HIGHLIGHT = /\b(\d{1,2}|one|two|three|five|ten)[- ](year|month)s?\b.{0,60}\bwarrant|\bwarrant\w*.{0,60}\b(\d{1,2}|one|two|three|five|ten)[- ](year|month)s?\b|\b(1[-. ]?)?\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b|\bwww\.[a-z0-9.-]+\.[a-z]{2,}\b|\bproof of purchase\b|\bregister (your|the) (product|appliance)\b/i;

export function parseManual(pdf: PdfText): ParsedManual {
  const pages = pdf.pages.map((p) => p.map((l) => sanitizeText(l, { max: 400 })).filter(Boolean));
  const out: ParsedManual = { v: 1, pages, toc: [], sections: [], maintenance: [], parts: [], warranty: [] };
  if (pdf.encrypted) return { ...out, problem: 'protected' };
  const totalChars = pages.reduce((n, p) => n + p.reduce((m, l) => m + l.length, 0), 0);
  if (totalChars < 40) return { ...out, problem: pdf.pageCount > 0 ? 'scanned' : 'unreadable' };

  // Table of contents: the bookmarks when there are enough, else dotted-leader lines in the first pages.
  if (pdf.outline.length >= 3) out.toc = pdf.outline.slice(0, LIMITS.toc).map((o) => ({ title: sanitizeText(`${'  '.repeat(Math.min(o.level, 3))}${o.title}`, { max: 160 }), page: o.page }));
  else {
    for (let p = 0; p < Math.min(pages.length, 8) && out.toc.length < LIMITS.toc; p++) {
      const hits = pages[p]!.map((l) => TOC_LINE.exec(l) ?? (/\b(contents|index)\b/i.test(pages[p]!.join(' ')) ? TOC_TAIL.exec(l) : null)).filter((m): m is RegExpExecArray => m !== null);
      if (hits.length >= 3) for (const m of hits) out.toc.push({ title: sanitizeText(m[1]!.replace(/[.\s·…]+$/, ''), { max: 160 }), page: Number(m[2]) });
    }
  }
  const tocPages = new Set<number>();
  pages.forEach((p, i) => {
    if (p.filter((l) => TOC_LINE.test(l)).length >= 5) tocPages.add(i);
  });

  // Sections: a classified heading opens one; the next strong heading closes it.
  const tocTitles = new Set(out.toc.map((t) => t.title.trim().toLowerCase()));
  const isStrong = (l: string): boolean => /^\d+(\.\d+)*\.?\s+[A-Za-z]/.test(l) || l.replace(/[^A-Za-z]/g, '') === l.replace(/[^A-Za-z]/g, '').toUpperCase();
  let cur: ManualSection | null = null;
  const perKind: Record<SectionKind, number> = { maintenance: 0, parts: 0, warranty: 0, troubleshooting: 0 };
  pages.forEach((lines, i) => {
    if (tocPages.has(i)) return;
    for (const line of lines) {
      if (looksLikeHeading(line)) {
        const kind = classifyHeading(line);
        if (kind && perKind[kind] < LIMITS.sectionsPerKind) {
          perKind[kind]++;
          cur = { kind, title: line, page: i + 1, lines: [] };
          out.sections.push(cur);
          continue;
        }
        // A strong unrelated heading (ALL CAPS, numbered, or a contents entry) ends the section; a weak one is content.
        if (!kind && (isStrong(line) || tocTitles.has(line.toLowerCase()))) {
          cur = null;
          continue;
        }
      }
      if (cur && cur.lines.length < LIMITS.sectionLines) cur.lines.push(line);
    }
  });

  // Routine maintenance: sentences that name an action and (ideally) a cadence; maintenance sections first.
  const seenR = new Set<string>();
  const addRoutines = (lines: readonly string[], page: number, needCadence: boolean): void => {
    for (const s of sentences(lines)) {
      if (out.maintenance.length >= LIMITS.routines) return;
      if (!ACTION.test(s)) continue;
      const interval = cadenceIn(s);
      if (needCadence && interval === null) continue;
      if (/\b(do not|never|warning|caution|danger)\b/i.test(s) && interval === null) continue;
      const title = shortTitle(s);
      const key = title.toLowerCase();
      if (seenR.has(key)) continue;
      seenR.add(key);
      out.maintenance.push({ title: sanitizeText(title, { max: 100 }), text: sanitizeText(s, { max: 400 }), interval_days: interval, page });
    }
  };
  for (const s of out.sections) if (s.kind === 'maintenance') addRoutines(s.lines, s.page, false);
  pages.forEach((lines, i) => {
    if (!tocPages.has(i)) addRoutines(lines, i + 1, true);
  });
  // Cadence-bearing routines first: those are the ones that can repeat on the checklist.
  out.maintenance.sort((a, b) => Number(b.interval_days !== null) - Number(a.interval_days !== null));

  // Spare parts: part numbers in parts sections; anywhere else only on "Part No." style lines.
  const seenP = new Set<string>();
  for (const s of out.sections) if (s.kind === 'parts') partsFrom(s.lines, s.page, out.parts, seenP);
  pages.forEach((lines, i) => partsFrom(lines.filter((l) => /\b(part|model)\s*(no\.?|number|#)/i.test(l) && /filter|part|kit|cartridge|bulb|belt|gasket|hose|valve|seal/i.test(l)), i + 1, out.parts, seenP));

  // Warranty and service highlights.
  const seenW = new Set<string>();
  const addW = (line: string): void => {
    if (out.warranty.length >= LIMITS.warranty || !WARRANTY_HIGHLIGHT.test(line)) return;
    const k = line.toLowerCase();
    if (seenW.has(k)) return;
    seenW.add(k);
    out.warranty.push(sanitizeText(line, { max: 300 }));
  };
  for (const s of out.sections) if (s.kind === 'warranty') for (const l of s.lines) addW(l);
  pages.forEach((lines, i) => {
    if (!tocPages.has(i)) for (const l of lines) if (/warrant/i.test(l)) addW(l);
  });
  return out;
}

/** Counts kept on the appliance row (store.ts ManualSummary). */
export function summarize(m: ParsedManual): { pages: number; maintenance: number; parts: number; warranty: number; troubleshooting: number; toc: number; problem?: ParsedManual['problem'] } {
  const out = {
    pages: m.pages.length,
    maintenance: m.maintenance.length,
    parts: m.parts.length,
    warranty: m.warranty.length + m.sections.filter((s) => s.kind === 'warranty').length,
    troubleshooting: m.sections.filter((s) => s.kind === 'troubleshooting').reduce((n, s) => n + s.lines.length, 0),
    toc: m.toc.length,
  };
  return m.problem ? { ...out, problem: m.problem } : out;
}

/** Validates a parsed manual read back from a file (it is data from storage: never trusted blindly). */
export function readParsed(raw: unknown): ParsedManual | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || !Array.isArray(r.pages)) return null;
  const str = (v: unknown, max: number): string => sanitizeText(v, { max });
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
  const pageNo = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 100_000 ? v : 1);
  const kinds = new Set(['maintenance', 'parts', 'warranty', 'troubleshooting']);
  const out: ParsedManual = {
    v: 1,
    pages: arr(r.pages).slice(0, 3000).map((p) => arr(p).slice(0, 2000).map((l) => str(l, 400)).filter(Boolean)),
    toc: arr(r.toc).slice(0, LIMITS.toc).map(obj).map((t) => ({ title: str(t.title, 160), page: typeof t.page === 'number' ? pageNo(t.page) : null })).filter((t) => t.title),
    sections: arr(r.sections).map(obj).filter((s) => kinds.has(String(s.kind))).slice(0, 60).map((s) => ({ kind: s.kind as SectionKind, title: str(s.title, 120), page: pageNo(s.page), lines: arr(s.lines).slice(0, LIMITS.sectionLines).map((l) => str(l, 400)).filter(Boolean) })),
    maintenance: arr(r.maintenance).slice(0, LIMITS.routines).map(obj).map((m) => ({ title: str(m.title, 100), text: str(m.text, 400), interval_days: typeof m.interval_days === 'number' && m.interval_days >= 1 && m.interval_days <= 3650 ? Math.floor(m.interval_days) : null, page: pageNo(m.page) })).filter((m) => m.title),
    parts: arr(r.parts).slice(0, LIMITS.parts).map(obj).map((p) => ({ name: str(p.name, 100), number: str(p.number, 20).replace(/[^A-Za-z0-9-]/g, ''), page: pageNo(p.page) })).filter((p) => p.number),
    warranty: arr(r.warranty).slice(0, LIMITS.warranty).map((w) => str(w, 300)).filter(Boolean),
  };
  if (r.problem === 'scanned' || r.problem === 'protected' || r.problem === 'unreadable') out.problem = r.problem;
  return out;
}
