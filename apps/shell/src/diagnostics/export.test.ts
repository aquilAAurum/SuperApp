import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Logger, type LogEntry } from '../core/logger.ts';
import { buildExport, EXPORT_FIELDS, redactEntry, scrub, sharePayload, shareText, type ExportHealth } from './export.ts';

// Seeds named by THREAT_MODEL T-73 (amended 2026-12-03) and D09 M5-29.
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6InVzZXIwMDAwMDAwMDAwMSJ9.c2lnbmF0dXJlLXNlY3JldA';
const SESSION = 'f3a9c1d2e4b5a6978877665544332211aabbccdd';
const PASSWORD = 'correct-horse-battery';
const URL_FULL = 'https://minipc.tail1234.ts.net:8443/api/collections/users/records?filter=x';
const LINK = 'superapp://contacts/person/abcdefghij12345?name=Ava%20Lovelace';
const EMAIL = 'ava.lovelace@example.com';
const E164 = '+447700900123';
const NATIONAL = '(508) 555-0142';
const NATIONAL_UK = '07700 900 123';
const HEALTH = 81234; // steps
const RECORD_ID = 'abcdefghij12345';

const health: ExportHealth = {
  shellVersion: '0.1.0',
  apiVersion: '1.5',
  platform: 'android',
  osVersion: '16',
  webView: 'Chrome/131.0.6778.81',
  reachability: 'online',
  lastStart: { snapshotMs: 120, readyMs: 640, paintedMs: 180, writeMs: 9 },
  safeMode: false,
  apps: [
    { appId: 'eatwell', name: 'EatWell', state: 'installed', version: '0.7.0', source: 'published', builtinVersion: '0.6.1', rollbackTo: '0.6.2', neverAgain: ['0.6.3'], disabled: false, lastError: `Could not load ${URL_FULL}` },
    { appId: 'weather', name: 'Weather', state: 'disabled', version: '0.1.0', source: 'built-in', builtinVersion: '0.1.0', rollbackTo: null, neverAgain: [], disabled: true, lastError: null },
  ],
};

/** Logs as the shell's ring holds them: already through logger.ts (keys redacted, URL keys cut to the origin). */
function seededLogs(): LogEntry[] {
  const entries: LogEntry[] = [];
  const l = new Logger(() => undefined);
  l.addSink((e) => entries.push(e));
  l.info('auth.ok', { token: SESSION, serverUrl: URL_FULL, appId: 'shell' });
  l.warn('sync.dead', { appId: 'contacts', collection: 'contacts_people', password: PASSWORD, status: 400 });
  // Free text that logger.ts does not look inside (it matches keys only).
  l.error('bridge.handler_failed', { appId: 'contacts', method: 'data.create', reason: `rejected ${EMAIL} at ${E164} or ${NATIONAL} via ${URL_FULL} with Bearer ${SESSION}` });
  l.error(`nav.refused ${LINK}`, { appId: 'contacts', reason: `JWT ${TOKEN}; call ${NATIONAL_UK}` });
  l.info('today.health', { steps: HEALTH, activeCalories: 512, appId: 'shell' });
  l.info('bundles.rolled_back', { appId: 'eatwell', from: '0.7.1', to: '0.7.0', reason: `manual at 2026-12-03 10:42, record ${RECORD_ID}, took 120 ms` });
  return entries;
}

function unpack(zip: Uint8Array): Record<string, string> {
  return Object.fromEntries(Object.entries(unzipSync(zip)).map(([k, v]) => [k, strFromU8(v)]));
}

const NOW = new Date(2026, 11, 3, 10, 44);

describe('M5-29 export redaction (T-73 amended)', () => {
  it('a bundle built from seeded logs holds no token, password, URL, superapp link, email, phone (E.164 or national), JWT or health value', () => {
    const b = buildExport({
      logs: seededLogs(),
      rejections: [{ ts: '2026-12-03T10:00:00.000Z', appId: 'contacts', method: 'nav.open', code: 'NOT_FOUND', message: `No route for ${LINK}&email=${encodeURIComponent(EMAIL)}; call ${E164}` }],
      inspector: [{ ts: '2026-12-03T10:00:00.000Z', appId: 'contacts', direction: 'in', kind: 'req', method: 'data.list', ok: true, ms: 4 }],
      health,
      now: NOW,
    });
    const files = unpack(b.zip);
    expect(Object.keys(files).sort()).toEqual(['health.json', 'inspector.jsonl', 'logs.jsonl', 'rejections.jsonl']);
    const everything = [...Object.values(files), b.summary, ...b.lastErrors, shareText(RECORD_ID, b)].join('\n');
    for (const secret of [TOKEN, 'eyJ', SESSION, PASSWORD, URL_FULL, 'minipc', 'tail1234', 'https://', 'superapp://', 'Lovelace', EMAIL, 'example.com', E164, '7700900123', NATIONAL, '555-0142', NATIONAL_UK, '900 123', String(HEALTH), 'activeCalories', 'steps']) {
      expect(everything, secret).not.toContain(secret);
    }
    const logs = files['logs.jsonl']!.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(logs.map((l) => l.msg)).toEqual(['auth.ok', 'sync.dead', 'bridge.handler_failed', 'nav.refused [url]', 'today.health', 'bundles.rolled_back']);
    expect(logs[2]!.reason).toBe('rejected [email] at [phone] or [phone] via [url] with [token]');
    expect(logs[3]!.reason).toBe('JWT [token]; call [phone]');
    expect(JSON.parse(files['rejections.jsonl']!)).toEqual({ ts: '2026-12-03T10:00:00.000Z', appId: 'contacts', method: 'nav.open', code: 'NOT_FOUND', message: 'No route for [url]; call [phone]' });
    expect(JSON.parse(files['health.json']!)).toMatchObject({ shellVersion: '0.1.0', reachability: 'online', webView: 'Chrome/131.0.6778.81', apps: [{ appId: 'eatwell', version: '0.7.0', neverAgain: ['0.6.3'], lastError: 'Could not load [url]' }, { appId: 'weather' }] });
    expect(files['inspector.jsonl']).toContain('"method":"data.list"');
  });

  it('does not over-redact: ISO timestamps, versions, durations and 15-character record ids survive', () => {
    const entry = redactEntry(seededLogs().at(-1)!);
    expect(entry).toEqual({ ts: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/), level: 'info', msg: 'bundles.rolled_back', appId: 'eatwell', from: '0.7.1', to: '0.7.0', reason: `manual at 2026-12-03 10:42, record ${RECORD_ID}, took 120 ms` });
    expect(scrub('at 2026-12-03T10:42:00.000Z hello 1.2.10 took 1764374400123 ms, id abcdefghij12345, 3 of 12')).toBe('at 2026-12-03T10:42:00.000Z hello 1.2.10 took 1764374400123 ms, id abcdefghij12345, 3 of 12');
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

  it('scrubs phone numbers in E.164 and national formats, addresses, bearer tokens and JWTs', () => {
    expect(scrub('call (555) 123-4567 or 555-123-4567 or 555.123.4567 or +1 555 123 4567 or +15551234567 or 07700 900123')).toBe('call [phone] or [phone] or [phone] or [phone] or [phone] or [phone]');
    expect(scrub('server https://192.168.1.20:8090/api and http://pc.tail1234.ts.net, mail me@x.io, tel:+15551234567')).toBe('server [url] and [url], mail [email], [url]');
    expect(scrub('Authorization: Bearer abc.def-ghi password=hunter2 token: abc')).toBe('Authorization: [token] [token] [token]');
  });
});

// P2-2 independent threat review (T-73): adversarial strings that the first scanner let through.
describe('T-73 redaction, adversarial cases (P2-2 threat review)', () => {
  it.each([
    ['secret-named keys with a prefix (TR-2)', 'refresh failed: access_token=abcdEFGH1234 refresh_token=zzz9 sessionToken=q1w2 client_secret=s3cr3t x-api-key=k3y', ['abcdEFGH1234', 'zzz9', 'q1w2', 's3cr3t', 'k3y']],
    ['secret-named keys in JSON and quoted (TR-2)', 'body {"token":"abcdefgh","password":"hunter2"} and token="quoted1" or token=\'quoted2\'', ['abcdefgh', 'hunter2', 'quoted1', 'quoted2']],
    ['Authorization: Basic credentials (TR-2)', 'sent Authorization: Basic dXNlcjpwYXNzd29yZA== and authorization=Digest abc123def', ['dXNlcjpwYXNzd29yZA', 'abc123def']],
    ['Android "Unable to resolve host" with a tailnet name (TR-3)', 'java.net.UnknownHostException: Unable to resolve host "minipc.tail1234.ts.net": No address associated with hostname', ['minipc', 'tail1234']],
    ['a public host name after "host" (TR-3)', 'Unable to resolve host "supra.example.org"', ['supra.example.org', 'example']],
    ['IPv4 with and without a port (TR-3)', 'connect to 100.101.102.103:8090 failed; LAN 192.168.1.20 refused', ['100.101.102.103', '192.168.1.20']],
    ['Tailscale IPv6 and a bracketed IPv6 (TR-3)', 'via fd7a:115c:a1e0::1234 or [fd7a:115c:a1e0::1]:8090 or [::1]', ['fd7a', '1234', '::1']],
    ['host:port without a scheme (TR-3)', 'POST pb.example.com:8090/api/sa/ops timed out', ['pb.example.com', 'example.com']],
    ['a private-suffix host name (TR-3)', 'mdns minipc.local and nas.lan and pc.home.arpa', ['minipc', 'nas.lan', 'pc.home']],
    ['E.164 with a bracketed area code (TR-4)', 'call +1 (555) 123-4567 or +49 (0)30 1234567', ['+1', '555', '+49', '1234567']],
    ['Unicode dashes between digit groups (TR-4)', 'call 555\u2011123\u20114567 or 555\u2013123\u20134567', ['4567']],
    ['a percent-encoded email address (TR-4)', 'from ava%40example.com', ['ava', 'example.com']],
  ])('%s', (_name, input, leaks) => {
    const out = scrub(input);
    for (const leak of leaks) expect(out, `${leak} in ${out}`).not.toContain(leak);
  });

  it('the new patterns do not over-redact log names, versions, times, durations, ids or exception class names', () => {
    const keep = 'nav.opened bundles.rolled_back sync.integrity_checked Chrome/131.0.6778.81 Supra 0.1.0 bridge 1.6 at 2026-12-03T10:42:00.000Z 10:44:12 took 412 ms id abcdefghij12345 java.net.SocketTimeoutException v1.2.3.4.5 index.html token expired';
    expect(scrub(keep)).toBe(keep);
  });

  it('a bundle built from an Android network error carries no host, address or credential', () => {
    const l = new Logger(() => undefined);
    const entries: LogEntry[] = [];
    l.addSink((e) => entries.push(e));
    l.error('sync.refresh_failed', { appId: 'shell', reason: 'Unable to resolve host "minipc.tail1234.ts.net": No address associated with hostname' });
    l.warn('device.heartbeat_failed', { appId: 'shell', reason: 'failed to connect to /100.101.102.103 (port 8090) after 4000ms' });
    l.error('auth.sign_in_failed', { appId: 'shell', reason: '{"token":"abcdefgh","record":{"email":"x"}} Authorization: Basic dXNlcjpwYXNz' });
    const b = buildExport({ logs: entries, rejections: [], inspector: [], health, now: NOW });
    const everything = [...Object.values(unpack(b.zip)), b.summary, shareText('abcdefghij12345', b)].join('\n');
    for (const leak of ['tail1234', 'minipc', '100.101.102.103', 'abcdefgh"', 'dXNlcjpwYXNz']) expect(everything, leak).not.toContain(leak);
  });
});

describe('M5-30 share summary (Q-6 (a), D03 §C.5)', () => {
  it('builds the text summary with record id, versions, counts and the last redacted errors; title and text only, no url', () => {
    const b = buildExport({ logs: seededLogs(), rejections: [{ ts: '2026-12-03T10:30:00.000Z', appId: 'hello', method: 'notify.post', code: 'RATE_LIMITED', message: 'One new nudge per app every 3 hours' }], inspector: [], health, now: NOW });
    expect(b.summary).toBe('Supra 0.1.0 · bridge 1.5 · Android 16\nApps: eatwell 0.7.0 (error), weather 0.1.0 off\nLog lines: 3 info · 1 warn · 2 error · rejected calls 1');
    expect(b.counts).toEqual({ logs: 6, byLevel: { info: 3, warn: 1, error: 2 }, rejections: 1, inspector: 0 });
    const p = sharePayload(RECORD_ID, b);
    expect(Object.keys(p).sort()).toEqual(['text', 'title']);
    const lines = p.text.split('\n');
    expect(lines.slice(0, 5)).toEqual(['Supra logs · 2026-12-03 10:44', `Record: ${RECORD_ID} (on my server)`, 'Supra 0.1.0 · bridge 1.5 · Android 16', 'Apps: eatwell 0.7.0 (error), weather 0.1.0 off', 'Log lines: 3 info · 1 warn · 2 error · rejected calls 1']);
    expect(lines[5]).toBe('Last errors:');
    expect(lines.slice(6).length).toBeLessThanOrEqual(5);
    expect(lines.slice(6).every((l) => l.length <= 161 && /^ \d{2}:\d{2} /.test(l))).toBe(true);
    expect(p.text).toContain('hello notify.post RATE_LIMITED: One new nudge per app every 3 hours');
    expect(p.text).not.toMatch(/https?:|superapp:|@example|\+44|eyJ/);
  });
});
