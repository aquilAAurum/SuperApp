/**
 * Log export (SA-2026-005 §5.5, M5-28..M5-30; THREAT_MODEL T-73 as amended 2026-12-03). Builds the
 * zip uploaded to the owner's `diagnostics` collection, its `summary` field, and the text the share
 * sheet sends (Q-6 (a); D03 §C.5).
 *
 * Second redaction pass, on top of logger.ts (which redacts by field name only):
 *  1. every log and inspector entry keeps only allow-listed fields (§5.5); rejected calls keep time,
 *     app id, method, code and message;
 *  2. every remaining string, in all four zip entries, the summary and the share text (`msg`,
 *     `reason` and rejection messages included), is scanned: URLs of any scheme (the server origin
 *     and `superapp://` links included) → [url]; email addresses → [email]; server addresses
 *     without a scheme (IPv4, tailnet IPv6, tailnet and private host names, host:port) → [host];
 *     phone numbers in E.164 and national formats → [phone]; bearer and Basic credentials, JWTs and
 *     secret-named key=value pairs → [token].
 * The logger-set `ts` and numeric fields are exempt; timestamps, versions, durations and 15-character
 * record ids inside strings survive. Health values are never logged in the first place (ADR-010 #8).
 */
import { strToU8, zipSync } from 'fflate';

/** §5.5: every other field is dropped. */
export const EXPORT_FIELDS: readonly string[] = ['ts', 'level', 'msg', 'appId', 'method', 'code', 'ms', 'state', 'version', 'from', 'to', 'previous', 'reason', 'channel', 'held', 'count', 'pattern', 'target', 'caller'];
const ALLOWED = new Set(EXPORT_FIELDS);
const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

// Separators between digit groups: space, dot, brackets, hyphen and the Unicode dashes (U+2010..U+2015).
const SCRUBS: readonly [RegExp, string | ((m: string, ...g: string[]) => string)][] = [
  // JWT-shaped strings and bearer tokens first, so their dots are not read as anything else.
  [/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]+)?/g, '[token]'],
  [/\bbearer\s+[A-Za-z0-9._~+/=-]+/gi, '[token]'],
  // Other Authorization schemes (Basic carries a password in base64).
  [/\b(authorization["']?\s*[=:]\s*["']?)(?:basic|digest)\s+[A-Za-z0-9+/=._~-]+/gi, '$1[token]'],
  // key=value and JSON "key":"value" for secret-named keys, prefixed names included
  // (access_token, refresh_token, sessionToken, client_secret, x-api-key).
  [/(?<![A-Za-z0-9])[\w-]*(?:token|password|passwd|secret|api[_-]?key)["']?\s*[=:]\s*["']?[^\s,;&"'}]+["']?/gi, '[token]'],
  // URLs of any scheme (https://host…, superapp://app/path?query, file://…).
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]*/gi, (m) => `[url]${/[.,;:)\]]+$/.exec(m)?.[0] ?? ''}`],
  // Scheme-only links that carry an address: mailto:, tel:, sms:.
  [/\b(?:mailto|tel|sms|smsto):[^\s"'<>]+/gi, '[url]'],
  [/[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '[email]'],
  // Server addresses without a scheme (T-73: the tailnet host name identifies the owner), as
  // Android's network errors print them ('Unable to resolve host "pc.tail1234.ts.net"'): IPv4,
  // Tailscale IPv6, tailnet and private-suffix host names, any host name with a port, and the
  // word after "host".
  [/(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?::\d{1,5})?(?![\w.])/g, '[host]'],
  [/\[[0-9a-f:]*::[0-9a-f:]*\](?::\d{1,5})?|\bfd7a:115c:a1e0(?::[0-9a-f]{0,4}){1,5}/gi, '[host]'],
  [/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:ts\.net|local|lan|internal|home\.arpa|localdomain)\b(?::\d{1,5})?/gi, '[host]'],
  [/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}:\d{2,5}\b/gi, '[host]'],
  [/\b(host(?:name)?\s*[:=]?\s*["']?)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/gi, '$1[host]'],
  // Long opaque runs (tokens, hashes); record ids are 15 characters and survive.
  [/\b[A-Za-z0-9_-]{32,}\b/g, '[token]'],
  // E.164: + and 7-15 digits, up to three separators between digits ("+1 (555) 123-4567").
  [/(?<![\w+])\+[1-9](?:[\s().\-\u2010-\u2015]{0,3}\d){6,14}(?![\w])/g, '[phone]'],
  // National formats: 7 or more digits with spaces, dots, dashes or brackets, not inside a longer
  // word; dates, times and versions are left alone (see nationalPhone).
  [/(?<![\w.:+\-\u2010-\u2015])\(?\d[\d\s().\-\u2010-\u2015]{5,}\d(?![\w:]|\.\d)/g, (m) => (nationalPhone(m) ? '[phone]' : m)],
];

/** A digit run with separators that reads as a phone number rather than a date, time or version. */
function nationalPhone(m: string): boolean {
  const s = m.trim();
  const digits = s.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  if (!/[\s().\-\u2010-\u2015]/.test(s)) return false; // plain runs (epoch ms, counts) are numbers, not phones
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return false; // ISO date (and a following time)
  // Digits and dots only: a version (131.0.6778.81) or dotted date, unless it is the 3.3.4 phone form.
  if (/^[\d.]+$/.test(s) && !/^\d{3}\.\d{3}\.\d{4}$/.test(s)) return false;
  if (/^\d+(?:\s+\d+){0,}$/.test(s) && s.split(/\s+/).some((p) => p.length < 2)) return false; // "3 1 2026" style counts
  return true;
}

/** Replaces addresses, numbers and tokens inside one string (no truncation). */
export function scrub(value: string): string {
  let s = value;
  for (const [re, by] of SCRUBS) s = typeof by === 'string' ? s.replace(re, by) : s.replace(re, by as (m: string) => string);
  return s;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Scans every string in a JSON-like value; numbers, booleans and null pass. */
export function scrubDeep<T>(v: T): T {
  if (typeof v === 'string') return scrub(v) as T;
  if (Array.isArray(v)) return v.map(scrubDeep) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubDeep(x)])) as T;
  return v;
}

function cleanValue(v: unknown): unknown {
  if (typeof v === 'string') return clip(scrub(v), 500);
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return v;
  // Objects and arrays could carry anything; the allow-list is flat.
  return undefined;
}

/** One log line or inspector entry after the second pass. */
export function redactEntry(entry: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(entry)) {
    if (!ALLOWED.has(k)) continue;
    const c = k === 'ts' && typeof v === 'string' && ISO_TS.test(v) ? v : cleanValue(v);
    if (c !== undefined) out[k] = c;
  }
  return out;
}

export interface ExportApp {
  appId: string;
  name: string;
  state: string;
  version: string;
  source: string;
  builtinVersion: string | null;
  rollbackTo: string | null;
  neverAgain: string[];
  disabled: boolean;
  lastError: string | null;
}

export interface ExportHealth {
  shellVersion: string;
  apiVersion: string;
  platform: string;
  /** e.g. "16" on Android; empty in the browser. */
  osVersion: string;
  webView: string;
  /** `online`, `offline` or `error`: never the server address. */
  reachability: string;
  lastStart: { snapshotMs: number | null; readyMs: number | null; paintedMs: number | null; writeMs: number | null };
  safeMode: boolean;
  apps: ExportApp[];
}

export interface ExportInput {
  logs: readonly Record<string, unknown>[];
  rejections: readonly { ts: string; appId: string; method: string; code: string; message: string }[];
  inspector: readonly Record<string, unknown>[];
  health: ExportHealth;
  now: Date;
}

export interface ExportBundle {
  zip: Uint8Array;
  /** For the `diagnostics.summary` field (≤ 5,000): versions and counts, no free text from apps. */
  summary: string;
  counts: { logs: number; byLevel: Record<string, number>; rejections: number; inspector: number };
  /** Up to five recent errors (error log lines and rejected calls), one redacted line each, ≤ 160 chars. */
  lastErrors: string[];
  /** Local time of the export, `YYYY-MM-DD HH:MM`. */
  at: string;
}

const jsonl = (rows: readonly Record<string, unknown>[]) => rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
const pad = (n: number) => String(n).padStart(2, '0');
const localStamp = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const hhmm = (iso: unknown) => {
  const d = typeof iso === 'string' ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '--:--';
};

export function buildExport(input: ExportInput): ExportBundle {
  const logs = input.logs.map(redactEntry);
  const rejections = input.rejections.map((r) => ({ ts: ISO_TS.test(r.ts) ? r.ts : scrub(r.ts), appId: scrub(r.appId), method: scrub(r.method), code: scrub(r.code), message: clip(scrub(r.message), 500) }));
  const inspector = input.inspector.map(redactEntry);
  const health: ExportHealth = scrubDeep({
    ...input.health,
    reachability: ['online', 'offline', 'error'].includes(input.health.reachability) ? input.health.reachability : 'unknown',
  });
  const byLevel: Record<string, number> = {};
  for (const l of logs) byLevel[String(l.level ?? 'unknown')] = (byLevel[String(l.level ?? 'unknown')] ?? 0) + 1;
  const files = {
    'logs.jsonl': strToU8(jsonl(logs)),
    'rejections.jsonl': strToU8(jsonl(rejections)),
    'inspector.jsonl': strToU8(jsonl(inspector)),
    'health.json': strToU8(JSON.stringify({ exportedAt: input.now.toISOString(), ...health }, null, 2)),
  };
  const zip = zipSync(files, { level: 6, mtime: input.now });
  const counts = { logs: logs.length, byLevel, rejections: rejections.length, inspector: inspector.length };
  const appLine = health.apps.map((a) => `${a.appId} ${a.version}${a.lastError ? ' (error)' : ''}${a.disabled ? ' off' : ''}`).join(', ');
  const os = health.platform === 'android' ? `Android${health.osVersion ? ` ${health.osVersion}` : ''}` : health.platform;
  const summary = scrub(
    [
      `Supra ${health.shellVersion} · bridge ${health.apiVersion} · ${os}`,
      `Apps: ${appLine || 'none'}`,
      `Log lines: ${['info', 'warn', 'error'].map((l) => `${byLevel[l] ?? 0} ${l}`).join(' · ')} · rejected calls ${rejections.length}`,
    ].join('\n'),
  ).slice(0, 5000);
  const errorLines = [
    ...logs.filter((l) => l.level === 'error').map((l) => ({ ts: String(l.ts ?? ''), text: `${l.appId ?? 'shell'} ${l.msg}${l.reason ? `: ${l.reason}` : ''}` })),
    ...rejections.map((r) => ({ ts: r.ts, text: `${r.appId} ${r.method} ${r.code}: ${r.message}` })),
  ]
    .sort((a, b) => a.ts.localeCompare(b.ts))
    .slice(-5);
  const lastErrors = errorLines.map((e) => clip(scrub(`${hhmm(e.ts)} ${e.text}`), 160));
  return { zip, summary, counts, lastErrors, at: localStamp(input.now) };
}

/**
 * The text the share sheet sends after an upload (D03 §C.5): plain text, passed as `text` with a
 * `title`, never as `url`. Scanned once more as a whole.
 */
export function shareText(recordId: string, b: Pick<ExportBundle, 'summary' | 'lastErrors' | 'at'>): string {
  const [first = '', ...rest] = b.summary.split('\n');
  return scrub(
    [`Supra logs · ${b.at}`, `Record: ${recordId} (on my server)`, first, ...rest, b.lastErrors.length ? `Last errors:\n${b.lastErrors.map((l) => ` ${l}`).join('\n')}` : 'Last errors: none'].join('\n'),
  );
}

/** What the share sheet receives: title and text only (T-73: no `url` field). */
export function sharePayload(recordId: string, b: Pick<ExportBundle, 'summary' | 'lastErrors' | 'at'>): { title: string; text: string } {
  return { title: 'Supra logs', text: shareText(recordId, b) };
}
