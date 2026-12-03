import { describe, expect, it } from 'vitest';
import { notifyHandlers, type NativeNotification, type NotifyPort } from './handlers.ts';
import { DEFAULT_QUIET_HOURS } from './policy.ts';
import { INBOX_COLLECTION, NotificationInbox, inboxRecordId } from './inbox.ts';
import { manifest, quietLogger } from '../test-helpers.ts';
import { MemoryKv } from '../sync/kv.ts';
import { SyncEngine } from '../sync/engine.ts';
import { visible } from '../sync/data.ts';
import { FakeOpsServer } from '../../tests/support/fake-ops-server.ts';

function setup(clock = new Date(2026, 10, 29, 12, 0), permission = true) {
  const shown: NativeNotification[] = [];
  const cancelled: number[] = [];
  const port: NotifyPort = {
    ensurePermission: async () => permission,
    schedule: async (n) => void shown.push(n),
    cancel: async (nid) => void cancelled.push(nid),
  };
  const { logger, lines } = quietLogger();
  const h = notifyHandlers({ port, appName: (a) => (a === 'eatwell' ? 'EatWell' : a), quietHours: () => DEFAULT_QUIET_HOURS, now: () => clock, logger });
  const ctx = { appId: 'eatwell', manifest: manifest({ id: 'eatwell', scopes: { required: ['notify.post'], optional: [] } }) };
  return { h, ctx, shown, cancelled, lines };
}

describe('notify.post (ADR-015)', () => {
  it('prefixes the app name, defaults to nudges, and never logs the text', async () => {
    const { h, ctx, shown, lines } = setup();
    const r = await h['notify.post']!(ctx, { title: 'Log lunch', body: 'Chicken salad again?', id: 'lunch', deepLink: 'superapp://eatwell/log' });
    expect(r).toEqual({ id: 'lunch', at: '2026-11-29T12:00', held: false });
    expect(shown[0]).toMatchObject({ title: 'EatWell: Log lunch', body: 'Chicken salad again?', channel: 'nudges', deepLink: 'superapp://eatwell/log' });
    expect(JSON.stringify(lines)).not.toMatch(/lunch|Chicken/i);
  });

  it('holds a nudge posted in quiet hours until they end', async () => {
    const { h, ctx } = setup(new Date(2026, 10, 29, 23, 15));
    expect(await h['notify.post']!(ctx, { title: 'Water', id: 'w' })).toEqual({ id: 'w', at: '2026-11-30T07:00', held: true });
  });

  it('refuses a second new nudge within 3 hours but lets the same id update', async () => {
    const { h, ctx } = setup();
    await h['notify.post']!(ctx, { title: 'One', id: 'a' });
    await expect(h['notify.post']!(ctx, { title: 'Two', id: 'b' })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(h['notify.post']!(ctx, { title: 'One, updated', id: 'a' })).resolves.toMatchObject({ id: 'a' });
  });

  it('refuses deep links into other apps, past times, and posts when Android notifications are off', async () => {
    const { h, ctx } = setup();
    await expect(h['notify.post']!(ctx, { title: 'x', deepLink: 'superapp://contacts/person/1' })).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    await expect(h['notify.post']!(ctx, { title: 'x', at: '2026-11-28T09:00' })).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    const off = setup(undefined, false);
    await expect(off.h['notify.post']!(off.ctx, { title: 'x', channel: 'briefs' })).rejects.toMatchObject({ code: 'UNAVAILABLE', message: expect.stringContaining('Android Settings') });
  });

  it('cancels by the same stable id it posted with', async () => {
    const { h, ctx, shown, cancelled } = setup();
    await h['notify.post']!(ctx, { title: 'x', id: 'brief', channel: 'briefs', at: '2026-11-29T19:00' });
    await h['notify.cancel']!(ctx, { id: 'brief' });
    expect(cancelled).toEqual([shown[0]!.nid]);
  });
});

describe('notify.post writes the inbox (SA-2026-005 M5-24)', () => {
  function withInbox(clock = new Date(2026, 10, 29, 12, 0), permission = true) {
    const fake = new FakeOpsServer();
    const { logger, lines } = quietLogger();
    const engine = new SyncEngine({
      kv: new MemoryKv(),
      logger,
      deviceId: () => 'device000000001',
      emit: () => undefined,
      server: { sendOp: (row) => fake.send(row), listSince: async (c, since) => fake.since(c, since ?? ''), getRecord: async (c, id) => fake.records.get(`${c}/${id}`) ?? null },
      debounceMs: 0,
      now: () => clock.getTime(),
    });
    const inbox = new NotificationInbox({
      data: {
        create: (a, c, d, id) => engine.data.create(a, c, d, id),
        update: (a, c, id, d) => engine.data.update(a, c, id, d),
        delete: (a, c, id) => engine.data.delete(a, c, id),
        restore: (a, c, id, d) => engine.data.restore(a, c, id, d),
        entry: (c, id) => engine.store.getEntry(c, id),
        list: async (c) => (await engine.store.listEntries(c)).map(visible),
      },
      owner: () => 'user00000000001',
      deviceId: () => 'device000000001',
      logger,
      now: () => clock.getTime(),
    });
    const port: NotifyPort = { ensurePermission: async () => permission, schedule: async () => undefined, cancel: async () => undefined };
    const h = notifyHandlers({ port, inbox, appName: (a) => (a === 'eatwell' ? 'EatWell' : a), quietHours: () => DEFAULT_QUIET_HOURS, now: () => clock, logger });
    const ctx = { appId: 'eatwell', manifest: manifest({ id: 'eatwell', scopes: { required: ['notify.post'], optional: [] } }) };
    const rows = () => [...fake.records.entries()].filter(([k]) => k.startsWith(`${INBOX_COLLECTION}/`)).map(([, r]) => r);
    return { h, ctx, engine, fake, inbox, rows, lines };
  }

  it('an accepted post writes one row through the ops route with what Android showed', async () => {
    const { h, ctx, engine, rows, lines } = withInbox();
    await h['notify.post']!(ctx, { title: 'Log lunch', body: 'Chicken salad again?', id: 'lunch', deepLink: 'superapp://eatwell/log', channel: 'nudges' });
    await engine.sync();
    const id = await inboxRecordId('user00000000001', 'eatwell', 'lunch');
    expect(rows()).toEqual([
      expect.objectContaining({ id, appId: 'eatwell', title: 'EatWell: Log lunch', body: 'Chicken salad again?', deepLink: 'superapp://eatwell/log', channel: 'nudges', at: new Date(2026, 10, 29, 12, 0).toISOString(), readAt: '', targetDevice: 'device000000001', version: 1, deleted: false }),
    ]);
    expect(JSON.stringify(lines)).not.toMatch(/lunch|Chicken/i);
  });

  it('a repost with the same id updates that row and marks it unread', async () => {
    const { h, ctx, engine, inbox, rows } = withInbox();
    await h['notify.post']!(ctx, { title: 'Log lunch', id: 'lunch' });
    await engine.sync();
    const [item] = await inbox.items();
    expect(await inbox.markRead(item!.id)).toBe(true);
    await engine.sync();
    expect(rows()[0]!.readAt).not.toBe('');
    await h['notify.post']!(ctx, { title: 'Still no lunch', id: 'lunch' });
    await engine.sync();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ title: 'EatWell: Still no lunch', readAt: '', version: 3 });
  });

  it('a refused post writes nothing (RATE_LIMITED, INVALID_PARAMS, UNAVAILABLE)', async () => {
    const { h, ctx, engine, rows } = withInbox();
    await h['notify.post']!(ctx, { title: 'One', id: 'a' });
    await expect(h['notify.post']!(ctx, { title: 'Two', id: 'b' })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(h['notify.post']!(ctx, { title: 'x', id: 'c', channel: 'briefs', deepLink: 'superapp://contacts/person/1' })).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    const off = withInbox(undefined, false);
    await expect(off.h['notify.post']!(off.ctx, { title: 'x', channel: 'briefs' })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await engine.sync();
    await off.engine.sync();
    expect(rows().map((r) => r.title)).toEqual(['EatWell: One']);
    expect(off.rows()).toEqual([]);
  });

  it('notify.cancel removes the row; posting the same id again brings it back unread', async () => {
    const { h, ctx, engine, inbox, rows } = withInbox();
    await h['notify.post']!(ctx, { title: 'Brief', id: 'brief', channel: 'briefs' });
    await engine.sync();
    await h['notify.cancel']!(ctx, { id: 'brief' });
    await engine.sync();
    expect(rows()[0]).toMatchObject({ deleted: true });
    expect(await inbox.items()).toEqual([]);
    await h['notify.post']!(ctx, { title: 'Brief again', id: 'brief', channel: 'briefs' });
    await engine.sync();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ deleted: false, title: 'EatWell: Brief again', readAt: '' });
    expect((await inbox.items()).map((i) => i.title)).toEqual(['EatWell: Brief again']);
  });

  it('nothing is written while signed out', async () => {
    const { ctx, engine, rows } = withInbox();
    const signedOut = notifyHandlers({
      port: { ensurePermission: async () => true, schedule: async () => undefined, cancel: async () => undefined },
      inbox: new NotificationInbox({ data: {} as never, owner: () => null, deviceId: () => null, logger: quietLogger().logger }),
      appName: (a) => a,
      quietHours: () => DEFAULT_QUIET_HOURS,
      logger: quietLogger().logger,
    });
    await signedOut['notify.post']!(ctx, { title: 'x', id: 'x', channel: 'briefs' });
    await engine.sync();
    expect(rows()).toEqual([]);
  });
});
