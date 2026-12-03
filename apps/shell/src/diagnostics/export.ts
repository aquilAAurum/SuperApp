/**
 * Log export (SA-2026-005 §5.5, M5-28..M5-30; T-73). Builds the zip uploaded to the owner's
 * `diagnostics` collection and the text summary the share sheet sends (Q-6 (a)).
 *
 * Second redaction pass, on top of logger.ts (which redacts by field name only): every entry keeps
 * only allow-listed fields, and every string value is scanned for URLs, email addresses, phone
 * numbers, IP addresses and token-like runs, which are replaced. Health values are never logged in
 * the first place (ADR-010 #8); were one to appear, its field is not on the allow-list.
 */
import { strToU8, zipSync } from 'fflate';

/** §5.5: every other field is dropped. */
export const EXPORT_FIELDS: readonly string[] = ['ts', 'level', 'msg', 'appId', 'method', 'code', 'ms', 'state', 'version', 'from', 'to', 'previous', 'reason', 'channel', 'held', 'count', 'pattern', 'target', 'caller'];
const ALLOWED = new Set(EXPORT_FIELDS);

const SCRUBS: readonly [RegExp, string][] = [
  // Any scheme://… (server URLs, superapp:// links with parameters, file URLs).
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)\]]*/gi, '[url]'],
  // mailto:, tel:, sms: hand-offs carry an address.
  [/\b(?:mailto|tel|sms):[^\s"'<>)\]]+/gi, '[url]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  // JWTs and other long opaque runs (session tokens, file tokens, hashes).
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?/g, '[token]'],
  [/\b[A-Za-z0-9_-]{32,}\b/g, '[token]'],
  [/\b(?:bearer|token|password|secret)[=:\s]+\S+/gi, '[token]'],
  // E.164 and common national formats: +15551234567, +44 7700 900123, (555) 123-4567, 555-123-4567.
  [/\+[1-9][\d\s().-]{6,18}\d/g, '[phone]'],
  [/\(\d{3}\)\s?\d{3}[\s.-]?\d{4}\b/g, '[phone]'],
  [/\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b/g, '[phone]'],
  [/\b\d{10,15}\b/g, '[phone]'],
  // LAN and tailnet addresses without a scheme.
  [/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, '[ip]'],
  [/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:ts\.net|local|lan|home\.arpa)\b/gi, '[host]'],
];

/** Replaces addresses, numbers and tokens inside one string. */
export function scrub(value: string): string {
  let s = value;
  for (const [re, by] of SCRUBS) s = s.replace(re, by);
  return s.length > 500 ? `${s.slice(0, 500)}…` : s;
}

function cleanValue(v: unknown): unknown {
  if (typeof v === 'string') return scrub(v);
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return v;
  // Objects and arrays could carry anything; the allow-list is flat.
  return undefined;
}

/** One log line, inspector entry or rejected call after the second pass. */
export function redactEntry(entry: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(entry)) {
    if (!ALLOWED.has(k)) continue;
    const c = k === 'ts' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v) ? v : cleanValue(v);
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
  /** For the `diagnostics.summary` field (≤ 5,000): counts and versions, no free text from apps. */
  summary: string;
  counts: { logs: number; byLevel: Record<string, number>; rejections: number; inspector: number };
  /** The last few rejected calls, redacted, for the share text. */
  lastErrors: string[];
}

const jsonl = (rows: readonly Record<string, unknown>[]) => rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');

export function buildExport(input: ExportInput): ExportBundle {
  const logs = input.logs.map(redactEntry);
  const rejections = input.rejections.map((r) => ({ ts: r.ts, appId: scrub(r.appId), method: scrub(r.method), code: scrub(r.code), message: scrub(r.message) }));
  const inspector = input.inspector.map(redactEntry);
  const health: ExportHealth = {
    ...input.health,
    webView: scrub(input.health.webView),
    reachability: ['online', 'offline', 'error'].includes(input.health.reachability) ? input.health.reachability : 'unknown',
    apps: input.health.apps.map((a) => ({ ...a, lastError: a.lastError === null ? null : scrub(a.lastError) })),
  };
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
  const versions = health.apps.map((a) => `${a.appId} ${a.version} (${a.source})`).join(', ');
  const summary = [
    `Supra shell ${health.shellVersion}, bridge API ${health.apiVersion}, ${health.platform}`,
    `Logs: ${logs.length} (${Object.entries(byLevel).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'})`,
    `Rejected calls: ${rejections.length}`,
    `Apps: ${versions || 'none'}`,
  ]
    .join('\n')
    .slice(0, 5000);
  const lastErrors = rejections.slice(-5).map((r) => `${r.ts.slice(0, 16).replace('T', ' ')} ${r.appId} ${r.method} ${r.code}: ${r.message}`.slice(0, 200));
  return { zip, summary, counts, lastErrors };
}

/** The text the share sheet sends after an upload (Q-6 (a)): no zip, no token, no address. */
export function shareText(recordId: string, b: Pick<ExportBundle, 'summary' | 'lastErrors'>): string {
  return [`Supra diagnostics ${recordId} (uploaded to my server)`, b.summary, b.lastErrors.length ? `Last rejected calls:\n${b.lastErrors.join('\n')}` : 'No rejected calls.'].join('\n\n');
}
