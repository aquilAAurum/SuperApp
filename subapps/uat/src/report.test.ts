import { describe, expect, it } from 'vitest';
import { P2_1 } from './checklists/p2-1.ts';
import { byItem, emptyResult, type ItemResult } from './model.ts';
import { buildReport, SHARE_TEXT_MAX, stamp, toBase64, type ReportEnv } from './report.ts';

const RUN = { id: 'run000000000001', checklist: 'p2-1', build: 'P2-1 S1 debug APK, run 47012345678, 58f849b', started_at: '2026-12-03T14:02:00.000Z' };
const ENV: ReportEnv = {
  appVersion: '0.1.0',
  shellVersion: '0.1.0',
  apiVersion: '1.5',
  platform: 'android',
  model: 'Pixel 10 Pro XL',
  osVersion: '16',
  webView: '142.0.7444.60',
  formFactor: 'phone',
  timeZone: 'America/New_York',
  now: new Date('2026-12-03T20:40:00.000Z'),
};
const r = (item: string, x: Partial<ItemResult>): ItemResult => ({ ...emptyResult(RUN.id, 'p2-1', item), at: '2026-12-03T15:00:00.000Z', ...x });

/** A partly done P2-1 run, as in the SA-2026-013 sample. */
export const PARTIAL: ItemResult[] = [
  r('0.1', { result: 'pass', shots: { main: { taken: true, label: 'Diagnostics 0.1.0 / 1.5' } } }),
  r('0.2', { result: 'pass', shots: { main: { taken: true, label: '' } } }),
  r('0.7', { result: 'pass', note: 'Quiet hours 22:00–07:00, theme System, location While using, contacts Allowed', shots: { main: { taken: true, label: 'quiet hours' } } }),
  r('N-1', { result: 'pass', values: { ready: [412, 398, 405], total: [] }, shots: { main: { taken: true, label: 'run 3' } } }),
  r('N-3', { result: 'pass', values: { write: [7.9, 8.1, 12.4] }, note: 'Third tap missed the checkbox once | retried', shots: { main: { taken: true, label: '' } } }),
  r('F-2', { result: 'fail', note: 'No toast.\nHello said "File: none picked".', shots: { main: { taken: true, label: 'no toast' } } }),
  r('F-4', { result: 'blocked', note: 'Mini PC console not reachable today', shots: {} }),
  r('S3-5', { result: 'na', note: 'not observed' }),
];

describe('UAT report', () => {
  const rep = buildReport(P2_1, RUN, byItem(PARTIAL, RUN.id), ENV);
  const lines = rep.markdown.split('\n');

  it('starts with the header: build, shell and API versions, app version, device, date', () => {
    expect(rep.title).toBe('UAT report: P2-1 Pixel checks');
    expect(rep.fileName).toBe('UAT_P2-1_2026-12-03.md');
    expect(lines[0]).toBe('# UAT report: P2-1 Pixel checks');
    expect(rep.markdown).toContain('| Build under test | P2-1 S1 debug APK, run 47012345678, 58f849b |');
    expect(rep.markdown).toContain('| Shell (APK) | 0.1.0 |');
    expect(rep.markdown).toContain('| Bridge API | 1.5 |');
    expect(rep.markdown).toContain('| Test checklist | 0.1.0; run started 2026-12-03 09:02 |');
    expect(rep.markdown).toContain('| Device | Pixel 10 Pro XL · Android 16 · WebView 142.0.7444.60 · phone |');
    expect(rep.markdown).toContain('| Date | 2026-12-03 15:40 (America/New_York) |');
  });

  it('summarises the counts', () => {
    expect(rep.markdown).toContain(`**8 of ${P2_1.items.length} done** · PASS 5 · FAIL 1 · BLOCKED 1 · N/A 1 · not done ${P2_1.items.length - 8} · screenshots ticked 6 of`);
  });

  it('puts failures and blocked items, with notes, before the table', () => {
    const fails = lines.indexOf('## Failures and blocked (2)');
    const table = lines.indexOf('## All items');
    expect(fails).toBeGreaterThan(0);
    expect(fails).toBeLessThan(table);
    const block = lines.slice(fails, table).join('\n');
    expect(block).toContain('- **F-2 · 26 MiB refused with a clear error** · High · **FAIL**');
    expect(block).toContain('  - Note: No toast. / Hello said "File: none picked".');
    expect(block).toContain('  - Screenshots: P2-1_F-2.png (no toast)');
    expect(block).toContain('- **F-4 · Offline in < 1 s, VPN up, mini PC unreachable** · High · **BLOCKED**');
    expect(block.indexOf('F-2')).toBeLessThan(block.indexOf('F-4')); // checklist order
  });

  it('has one table row per item with result, value and screenshot labels; pipes escaped', () => {
    const rows = lines.filter((l) => /^\| [^ ]+ \| /.test(l) && !l.startsWith('| ID ') && !l.startsWith('| Field ') && !l.startsWith('| :--'));
    const tableRows = rows.slice(rows.findIndex((l) => l.startsWith('| 0.1 | Install')));
    expect(tableRows).toHaveLength(P2_1.items.length);
    expect(rep.markdown).toContain('| N-1 | Cold start | Medium | PASS | Ready at (Y): 412 / 398 / 405 ms (median 405) | P2-1_N-1.png (run 3) |');
    expect(rep.markdown).toContain('| F-4 | Offline in < 1 s, VPN up, mini PC unreachable | High | BLOCKED |  | none taken |');
    expect(rep.markdown).toContain('| S3-5 | ntfy push with Supra closed | Medium | N/A |  |  |');
    expect(rep.markdown).toContain('| Z-1 | Put back quiet hours, theme and permissions | Medium | Not done |  |  |');
    expect(rep.markdown).toContain('- **N-3** (PASS): Third tap missed the checkbox once | retried');
  });

  it('ends with the screenshot files to attach', () => {
    const at = lines.indexOf('## Screenshots to attach (6)');
    expect(at).toBeGreaterThan(lines.indexOf('## All items'));
    expect(lines.slice(at + 2, at + 8)).toEqual(['- P2-1_0.1.png: Diagnostics 0.1.0 / 1.5', '- P2-1_0.2.png', '- P2-1_0.7.png: quiet hours', '- P2-1_N-1.png: run 3', '- P2-1_N-3.png', '- P2-1_F-2.png: no toast']);
  });

  it('share text fits nav.share (4,000 chars) and still lists every result', () => {
    expect(rep.markdown.length).toBeGreaterThan(SHARE_TEXT_MAX); // the full table is longer
    expect(rep.shareText.length).toBeLessThanOrEqual(SHARE_TEXT_MAX);
    expect(rep.shareText).toContain('## Failures and blocked (2)');
    expect(rep.shareText).toContain('- PASS (5): 0.1, 0.2, 0.7, N-1, N-3');
    expect(rep.shareText).toContain('- N/A (1): S3-5');
    expect(rep.shareText).toContain('Full report with values and screenshot names: UAT_P2-1_2026-12-03.md');
  });

  it('a fresh run with no context says so instead of failing', () => {
    const empty = buildReport(P2_1, null, new Map(), { ...ENV, shellVersion: null, apiVersion: null, model: null, osVersion: null, webView: null, formFactor: null });
    expect(empty.markdown).toContain('| Build under test | not entered |');
    expect(empty.markdown).toContain('| Shell (APK) | unknown |');
    expect(empty.markdown).toContain('| Device | unknown |');
    expect(empty.markdown).toContain(`**0 of ${P2_1.items.length} done**`);
    expect(empty.markdown).toContain('None ticked yet.');
    expect(empty.shareText.length).toBeLessThanOrEqual(SHARE_TEXT_MAX);
  });

  it('encodes UTF-8 for files.upload', () => {
    expect(toBase64('Grüße · 15 s')).toBe(Buffer.from('Grüße · 15 s', 'utf8').toString('base64'));
    expect(atob(toBase64(rep.markdown)).length).toBe(new TextEncoder().encode(rep.markdown).length);
    expect(stamp(new Date('2026-12-03T05:07:00Z'), 'UTC')).toBe('2026-12-03 05:07');
  });
});
