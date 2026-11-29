import { describe, expect, it } from 'vitest';
import { notifyHandlers, type NativeNotification, type NotifyPort } from './handlers.ts';
import { DEFAULT_QUIET_HOURS } from './policy.ts';
import { manifest, quietLogger } from '../test-helpers.ts';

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
