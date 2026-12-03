// The UAT report (SA-2026-013 U-6, U-7): one concise Markdown document Nick attaches to the chat.
// Pure: the UI passes the app context in, the unit tests pin the output.
import {
  formatMeasure,
  progress,
  RESULT_LABEL,
  shotFile,
  shotKey,
  type Checklist,
  type Item,
  type ItemResult,
  type Result,
  type Run,
} from './model.ts';

/** `nav.share` takes at most 4,000 characters of text (packages/contracts methods.ts). */
export const SHARE_TEXT_MAX = 4000;

export interface ReportEnv {
  appVersion: string;
  shellVersion: string | null;
  apiVersion: string | null;
  platform: string | null;
  model: string | null;
  osVersion: string | null;
  webView: string | null;
  formFactor: string | null;
  timeZone: string;
  now: Date;
}

export interface Report {
  title: string;
  fileName: string;
  markdown: string;
  /** What `nav.share` sends: the whole report when it fits, else a compact version that still lists every result. */
  shareText: string;
}

/** `2026-12-03 14:05` in the given time zone. */
export function stamp(d: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

/**
 * Markdown escaping for text from the checklist, the run and Nick's notes (CodeQL js/incomplete-sanitization).
 * One pass over one character class, so a backslash in the input is escaped together with everything else:
 * an input `\|` becomes `\\\|` (a literal backslash, then a literal pipe) and cannot turn the escape we add
 * into an escaped backslash followed by a bare pipe that ends the table cell. Covers the table delimiter `|`,
 * code spans, emphasis, links and raw HTML.
 */
export const mdEscape = (s: string) => s.replace(/[\\`*_[\]<>|]/g, '\\$&');
const LINE_BREAKS = /\s*[\r\n\u2028\u2029]+\s*/g;
/** Plain text on one line (raw: names and labels before they are escaped). */
const oneLine = (s: string) => s.replace(LINE_BREAKS, ' / ').trim();
/** Text inside a Markdown line (list items, headings): one line, escaped. */
export const inline = (s: string) => mdEscape(oneLine(s));
/** Table cells: one line, escaped, so nothing in the input can end the cell or the row. */
export const cell = (s: string) => mdEscape(s.replace(LINE_BREAKS, ' ').trim());

function valueText(item: Item, r: ItemResult | undefined): string {
  return item.measures
    .map((m) => formatMeasure(m, r?.values[m.key]))
    .filter(Boolean)
    .join('; ');
}

function shotsText(c: Checklist, item: Item, r: ItemResult | undefined): string {
  const out: string[] = [];
  for (const s of item.shots) {
    const st = r?.shots[shotKey(s)];
    if (st?.taken) out.push(`${shotFile(c, item, s)}${st.label.trim() ? ` (${oneLine(st.label)})` : ''}`);
  }
  if (!out.length && r?.result && r.result !== 'na') return 'none taken';
  return out.join(', ');
}

const resultWord = (r: Result) => RESULT_LABEL[r];

export function buildReport(c: Checklist, run: Run | null, results: Map<string, ItemResult>, env: ReportEnv): Report {
  const date = stamp(env.now, env.timeZone);
  const fileName = `UAT_${c.label}_${date.slice(0, 10)}.md`;
  const title = `UAT report: ${c.title}`;
  const p = progress(c, results);
  const unknown = 'unknown';
  const device = [env.model ?? unknown, env.osVersion ? `Android ${env.osVersion}` : null, env.webView ? `WebView ${env.webView}` : null, env.formFactor].filter(Boolean).join(' · ');

  const head = [
    `# ${inline(title)}`,
    '',
    '| Field | Value |',
    '| :-- | :-- |',
    `| Build under test | ${cell(run?.build.trim() || 'not entered')} |`,
    `| Shell (APK) | ${cell(env.shellVersion ?? unknown)} |`,
    `| Bridge API | ${cell(env.apiVersion ?? unknown)} |`,
    `| Test checklist | ${cell(`${env.appVersion}; run started ${run?.started_at ? stamp(new Date(run.started_at), env.timeZone) : 'not started'}`)} |`,
    `| Device | ${cell(`${device}${env.platform && env.platform !== 'android' ? ` (${env.platform})` : ''}`)} |`,
    `| Date | ${cell(`${date} (${env.timeZone})`)} |`,
    `| Checklist source | ${cell(c.source)} |`,
    '',
    '## Summary',
    '',
    `**${p.done} of ${p.total} done** · PASS ${p.pass} · FAIL ${p.fail} · BLOCKED ${p.blocked} · N/A ${p.na} · not done ${p.notDone} · screenshots ticked ${p.shotsTaken} of ${p.shotsRequired}`,
    '',
  ];

  const problems = c.items.filter((i) => {
    const res = results.get(i.id)?.result;
    return res === 'fail' || res === 'blocked';
  });
  const problemLines = (compact: boolean): string[] => {
    const out = [`## Failures and blocked (${problems.length})`, ''];
    if (!problems.length) out.push('None.', '');
    for (const i of problems) {
      const r = results.get(i.id)!;
      out.push(`- **${inline(i.id)} · ${inline(i.title)}** · ${i.severity} · **${resultWord(r.result)}**`);
      const v = valueText(i, r);
      if (v) out.push(`  - Value: ${inline(v)}`);
      out.push(`  - Note: ${r.note.trim() ? inline(r.note) : 'none'}`);
      if (!compact) out.push(`  - Expected: ${inline(i.expected)}`);
      const s = shotsText(c, i, r);
      if (s) out.push(`  - Screenshots: ${inline(s)}`);
    }
    out.push('');
    return out;
  };

  const table = ['## All items', '', '| ID | Check | Sev | Result | Value | Screenshots |', '| :-- | :-- | :-- | :-- | :-- | :-- |'];
  for (const i of c.items) {
    const r = results.get(i.id);
    table.push(`| ${cell(i.id)} | ${cell(i.title)} | ${i.severity} | ${resultWord(r?.result ?? '')} | ${cell(valueText(i, r))} | ${cell(shotsText(c, i, r))} |`);
  }
  table.push('');

  const noted = c.items.filter((i) => {
    const r = results.get(i.id);
    return r && r.note.trim() && r.result !== 'fail' && r.result !== 'blocked';
  });
  const notes = noted.length ? ['## Notes on other items', '', ...noted.map((i) => `- **${inline(i.id)}** (${resultWord(results.get(i.id)!.result)}): ${inline(results.get(i.id)!.note)}`), ''] : [];

  const files: string[] = [];
  for (const i of c.items) {
    const r = results.get(i.id);
    for (const s of i.shots) {
      const st = r?.shots[shotKey(s)];
      if (st?.taken) files.push(`- ${inline(shotFile(c, i, s))}${st.label.trim() ? `: ${inline(st.label)}` : ''}`);
    }
  }
  const attach = [`## Screenshots to attach (${files.length})`, '', ...(files.length ? files : ['None ticked yet.']), ''];

  const markdown = [...head, ...problemLines(false), ...table, ...notes, ...attach].join('\n');

  let shareText = markdown;
  if (markdown.length > SHARE_TEXT_MAX) {
    const ids = (res: Result) => c.items.filter((i) => (results.get(i.id)?.result ?? '') === res).map((i) => i.id);
    const byResult = (['pass', 'na', ''] as Result[]).map((res) => `- ${resultWord(res)} (${ids(res).length}): ${inline(ids(res).join(', ')) || 'none'}`);
    const tail = `Full report with values and screenshot names: ${inline(fileName)} (Save .md to my server).`;
    const compact = [...head, ...problemLines(true), '## Other results', '', ...byResult, '', tail].join('\n');
    shareText = compact.length <= SHARE_TEXT_MAX ? compact : `${compact.slice(0, SHARE_TEXT_MAX - tail.length - 6)}\n…\n\n${tail}`;
  }
  return { title, fileName, markdown, shareText };
}

/** UTF-8 text as base64, for `files.upload`. */
export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
