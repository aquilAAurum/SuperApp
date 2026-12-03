import { describe, expect, it } from 'vitest';
import { INBOX_RETENTION_MS, inboxRecordId, parseServerDate, visibleItems } from './inbox.ts';

const NOW = Date.parse('2026-12-03T12:00:00.000Z');
const row = (id: string, at: string, extra: Record<string, unknown> = {}) => ({ id, appId: 'eatwell', title: `t${id}`, body: '', deepLink: '', at, channel: 'nudges', readAt: '', ...extra });

describe('inbox (SA-2026-005 M5-25, M5-26)', () => {
  it('derives a stable PocketBase id per owner, app and notification id', async () => {
    const a = await inboxRecordId('user00000000001', 'eatwell', 'lunch');
    expect(a).toMatch(/^[a-z0-9]{15}$/);
    expect(await inboxRecordId('user00000000001', 'eatwell', 'lunch')).toBe(a);
    expect(await inboxRecordId('user00000000001', 'weather', 'lunch')).not.toBe(a);
    expect(await inboxRecordId('user00000000002', 'eatwell', 'lunch')).not.toBe(a);
  });

  it('lists delivered rows newest first with read state, hiding held, deleted and expired rows', () => {
    const items = visibleItems(
      [
        row('a', '2026-12-03 07:02:00.000Z'),
        row('b', '2026-12-03T11:31:00.000Z', { readAt: '2026-12-03 11:40:00.000Z', deepLink: 'superapp://eatwell/log' }),
        row('c', '2026-12-03T19:00:00.000Z'), // held for quiet hours: not yet
        row('d', '2026-12-02T09:00:00.000Z', { deleted: true }),
        row('e', new Date(NOW - INBOX_RETENTION_MS - 1000).toISOString()), // 30 days after posting, read or not (Q-5 (a))
        row('f', new Date(NOW - INBOX_RETENTION_MS + 60_000).toISOString(), { readAt: '2026-11-04 00:00:00.000Z' }),
      ],
      NOW,
    );
    expect(items.map((i) => [i.id, i.read])).toEqual([
      ['b', true],
      ['a', false],
      ['f', true],
    ]);
    expect(items[0]).toMatchObject({ deepLink: 'superapp://eatwell/log', channel: 'nudges', appId: 'eatwell' });
    expect(items[1]!.deepLink).toBeNull();
  });

  it('parses PocketBase and ISO dates; empty is null', () => {
    expect(parseServerDate('2026-12-03 07:02:00.000Z')?.toISOString()).toBe('2026-12-03T07:02:00.000Z');
    expect(parseServerDate('2026-12-03T07:02:00.000Z')?.toISOString()).toBe('2026-12-03T07:02:00.000Z');
    expect(parseServerDate('')).toBeNull();
    expect(parseServerDate(undefined)).toBeNull();
    expect(parseServerDate('soon')).toBeNull();
  });
});
