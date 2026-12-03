import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const lib = require('../../pb_hooks/lib/owner-core.js') as {
  purgeOwnerData(app: unknown, nowMs: number): Record<string, number>;
  pbDate(ms: number): string;
  RETENTION_DAYS: number;
};

type Row = { id: string; created: string; at?: string };
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-31T12:00:00.000Z');

/** A PocketBase stand-in that evaluates the two retention filters over in-memory rows. */
function fakeApp(rows: Record<string, Row[]>) {
  const deleted: string[] = [];
  return {
    deleted,
    findRecordsByFilter(collection: string, filter: string, _sort: string, limit: number, _offset: number, params: { cutoff: string }) {
      const c = params.cutoff;
      const live = (rows[collection] ?? []).filter((r) => !deleted.includes(`${collection}/${r.id}`));
      const hit = collection === 'core_notifications' ? live.filter((r) => (r.at ? r.at < c : r.created < c)) : live.filter((r) => r.created < c);
      expect(filter).toContain('{:cutoff}');
      return hit.slice(0, limit).map((r) => ({ collection, id: r.id }));
    },
    delete(r: { collection: string; id: string }) {
      deleted.push(`${r.collection}/${r.id}`);
    },
  };
}

describe('owner view retention (SA-2026-005 M5-26, M5-31)', () => {
  it('M5-26 removes inbox rows 30 days after posting, read or not; 29 d 23 h is kept', () => {
    const app = fakeApp({
      core_notifications: [
        { id: 'old', created: lib.pbDate(NOW - 40 * DAY), at: lib.pbDate(NOW - 30 * DAY - 1000) },
        { id: 'edge', created: lib.pbDate(NOW - 40 * DAY), at: lib.pbDate(NOW - 30 * DAY + 60 * 60 * 1000) }, // reposted later: counts from `at`
        { id: 'noat', created: lib.pbDate(NOW - 31 * DAY) },
        { id: 'new', created: lib.pbDate(NOW - DAY), at: lib.pbDate(NOW - DAY) },
      ],
    });
    expect(lib.purgeOwnerData(app, NOW)).toEqual({ core_notifications: 2, diagnostics: 0 });
    expect(app.deleted.sort()).toEqual(['core_notifications/noat', 'core_notifications/old']);
  });

  it('M5-31 removes diagnostics records 30 days after creation', () => {
    const app = fakeApp({ diagnostics: [{ id: 'd1', created: lib.pbDate(NOW - 30 * DAY - 1) }, { id: 'd2', created: lib.pbDate(NOW - 29 * DAY) }] });
    expect(lib.purgeOwnerData(app, NOW)).toEqual({ core_notifications: 0, diagnostics: 1 });
    expect(app.deleted).toEqual(['diagnostics/d1']);
  });

  it('pages through large batches', () => {
    const many = Array.from({ length: 450 }, (_, i) => ({ id: `n${i}`, created: lib.pbDate(NOW - 60 * DAY) }));
    const app = fakeApp({ core_notifications: many });
    expect(lib.purgeOwnerData(app, NOW).core_notifications).toBe(450);
    expect(lib.RETENTION_DAYS).toBe(30);
  });
});
