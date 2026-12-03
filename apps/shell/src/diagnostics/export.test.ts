import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Logger, type LogEntry } from '../core/logger.ts';
import { buildExport, EXPORT_FIELDS, redactEntry, scrub, shareText, type ExportHealth } from './export.ts';

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6InVzZXIwMDAwMDAwMDAwMSJ9.c2lnbmF0dXJlLXNlY3JldA';
const PASSWORD = 'correct-horse-battery';
const URL_FULL = 'https://minipc.tail1234.ts.net:8443/api/collections/users/records?filter=x';
const EMAIL = 'ava.lovelace@example.com';
const PHONE = '+447700900123';
const HEALTH = 81234; // steps

const health: ExportHealth = {
  shellVersion: '0.1.0',
  apiVersion: '1.5',
  platform: 'android',
  webView: 'Chrome/131.0',
  reachability: 'online',
  lastStart: { snapshotMs: 120, readyMs: 640, paintedMs: 180, writeMs: 9 },
  safeMode: false,
  apps: [
    { appId: 'eatwell', name: 'EatWell', state: 'installed', version: '0.7.0', source: 'published', builtinVersion: '0.6.1', rollbackTo: '0.6.2', neverAgain: ['0.6.3'], disabled: false, lastError: `Could not load ${URL_FULL}` },
  ],
};

/** Logs as the shell's ring holds them: already through logger.ts (keys redacted, URL keys cut to the origin). */
function seededLogs(): LogEntry[] {
  const entries: LogEntry[] = [];
  const l = new Logger(() => undefined);
  l.addSink((e) => entries.push(e));
  l.info('auth.ok', { token: TOKEN, serverUrl: URL_FULL, appId: 'shell' });
  l.warn('sync.dead', { appId: 'contacts', collection: 'contacts_people', password: PASSWORD, status: 400 });
  // Free text that logger.ts does not look inside (it matches keys only).
  l.error('bridge.handler_failed', { appId: 'contacts', method: 'data.create', reason: `rejected ${EMAIL} at ${PHONE} via ${URL_FULL} with Bearer ${TOKEN}` });
  l.info('today.health', { steps: HEALTH, activeCalories: 512, appId: 'shell' });
  l.info('bundles.rolled_back', { appId: 'eatwell', from: '0.7.1', to: '0.7.0', reason: 'manual' });
  return entries;
}

function unpack(zip: Uint8Array): Record<string, string> {
  return Object.fromEntries(Object.entries(unzipSync(zip)).map(([k, v]) => [k, strFromU8(v)]));
}

describe('log export redaction (SA-2026-005 M5-29, T-73)', () => {
  it('a bundle built from seeded logs holds no token, password, full URL, email, phone number or health value', () => {
    const b = buildExport({
      logs: seededLogs(),
      rejections: [{ ts: '2026-12-03T10:00:00.000Z', appId: 'contacts', method: 'nav.open', code: 'NOT_FOUND', message: `No app for superapp://contacts/person/abc?name=Ava&email=${encodeURIComponent(EMAIL)}; call ${PHONE}` }],
      inspector: [{ ts: '2026-12-03T10:00:00.000Z', appId: 'contacts', direction: 'in', kind: 'req', method: 'data.list', ok: true, ms: 4 }],
      health,
      now: new Date('2026-12-03T12:00:00.000Z'),
    });
    const files = unpack(b.zip);
    expect(Object.keys(files).sort()).toEqual(['health.json', 'inspector.jsonl', 'logs.jsonl', 'rejections.jsonl']);
    const all = Object.values(files).join('\n') + b.summary + b.lastErrors.join('\n') + shareText('diag00000000001', b);
    for (const secret of [TOKEN, 'eyJ', PASSWORD, URL_FULL, 'minipc', 'https://', 'superapp://', EMAIL, 'example.com', PHONE, '7700900123', String(HEALTH), 'activeCalories', 'steps']) {
      expect(all, secret).not.toContain(secret);
    }
    // What stays is still useful.
    const logs = files['logs.jsonl']!.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(logs.map((l) => l.msg)).toEqual(['auth.ok', 'sync.dead', 'bridge.handler_failed', 'today.health', 'bundles.rolled_back']);
    expect(logs[4]).toEqual({ ts: expect.any(String), level: 'info', msg: 'bundles.rolled_back', appId: 'eatwell', from: '0.7.1', to: '0.7.0', reason: 'manual' });
    expect(logs[2]!.reason).toBe('rejected [email] at [phone] via [url] with [token]');
    expect(JSON.parse(files['health.json']!)).toMatchObject({ shellVersion: '0.1.0', reachability: 'online', apps: [{ appId: 'eatwell', version: '0.7.0', lastError: 'Could not load [url]' }] });
    expect(files['inspector.jsonl']).toContain('"method":"data.list"');
  });

  it('keeps only allow-listed fields and flat values', () => {
    expect(redactEntry({ ts: '2026-12-03T10:00:00.000Z', level: 'info', msg: 'x', collection: 'contacts_people', status: 400, sha256: 'a'.repeat(64), nested: { a: 1 }, count: 3, held: true, list: [1] })).toEqual({
      ts: '2026-12-03T10:00:00.000Z',
      level: 'info',
      msg: 'x',
      count: 3,
      held: true,
    });
    expect(EXPORT_FIELDS).not.toContain('collection');
  });

  it('scrubs common phone formats, addresses and tokens but leaves versions, dates and ids', () => {
    expect(scrub('call (555) 123-4567 or 555-123-4567 or +1 555 123 4567 or 5551234567')).toBe('call [phone] or [phone] or [phone] or [phone]');
    expect(scrub('server 192.168.1.20:8090 and pc.tail1234.ts.net, mail me@x.io, tel:+15551234567')).toBe('server [ip] and [host], mail [email], [url]');
    expect(scrub('password=hunter2 token: abc')).toBe('[token] [token]');
    expect(scrub('hello 1.2.0 on 2026-12-03 10:00, record abcdefghij12345, 120 ms')).toBe('hello 1.2.0 on 2026-12-03 10:00, record abcdefghij12345, 120 ms');
  });

  it('summarises counts and versions with no free text from apps; the share text adds the record id and last redacted errors', () => {
    const b = buildExport({ logs: seededLogs(), rejections: [{ ts: '2026-12-03T10:00:00.000Z', appId: 'hello', method: 'notify.post', code: 'RATE_LIMITED', message: 'One new nudge per app every 3 hours' }], inspector: [], health, now: new Date('2026-12-03T12:00:00.000Z') });
    expect(b.summary).toBe('Supra shell 0.1.0, bridge API 1.5, android\nLogs: 5 (info 3, warn 1, error 1)\nRejected calls: 1\nApps: eatwell 0.7.0 (published)');
    expect(b.counts).toEqual({ logs: 5, byLevel: { info: 3, warn: 1, error: 1 }, rejections: 1, inspector: 0 });
    const text = shareText('diag00000000001', b);
    expect(text).toContain('Supra diagnostics diag00000000001');
    expect(text).toContain('2026-12-03 10:00 hello notify.post RATE_LIMITED: One new nudge per app every 3 hours');
  });
});
