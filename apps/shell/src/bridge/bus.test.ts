import { describe, expect, it } from 'vitest';
import { MAX_BUS_PAYLOAD_BYTES, type BusEvent, type Manifest } from '@superapp/contracts';
import { BusService, type BusData } from './bus.ts';
import { BridgeRouter } from './router.ts';
import { MemoryGrantStore } from './permissions.ts';
import { ShellError, type Handler } from './types.ts';
import { matches, parseFilter, sortRecords } from '../sync/filter.ts';
import type { SyncRecord } from '../sync/store.ts';
import { FakePort, manifest, quietLogger } from '../test-helpers.ts';

const SENDER = manifest({ id: 'recipes', name: 'Recipes', events: { emits: ['recipes.groceries.send', 'recipes.menu.send'], listens: [] } });
const RECEIVER = manifest({ id: 'eatwell', name: 'EatWell', events: { emits: [], listens: ['recipes.groceries.send', 'recipes.menu.send'] } });
const groceries = (n = 2) => ({ sourceLabel: 'Pasta night', items: Array.from({ length: n }, (_, i) => ({ name: `item ${i}`, qty: 1 })) });

/** In-memory stand-in for the sync engine's data service (same filter and sort rules as the mirror). */
function memoryData(): BusData & { rows: SyncRecord[] } {
  const rows: SyncRecord[] = [];
  let n = 0;
  return {
    rows,
    create: async (_app, _c, data) => {
      const record: SyncRecord = { ...data, id: `evt${String(++n).padStart(12, '0')}`, deleted: false };
      rows.push(record);
      return { record };
    },
    update: async (_app, _c, id, data) => {
      Object.assign(rows.find((r) => r.id === id)!, data);
    },
    get: async (_c, id) => rows.find((r) => r.id === id) ?? null,
    list: async (_c, q = {}) => {
      const clauses = parseFilter(q.filter) ?? [];
      const items = sortRecords(rows.filter((r) => matches(r, clauses)), q.sort).slice(0, q.perPage ?? 500);
      return { items };
    },
  };
}

function setup(opts: { emitsPerMinute?: number; maxBytes?: number } = {}) {
  const data = memoryData();
  const live: { appId: string; topic: string; ev: BusEvent }[] = [];
  const sessions = new Set(['eatwell']);
  let clock = 1_000_000;
  const svc = new BusService({
    data,
    logger: quietLogger().logger,
    deliver: (appId, topic, ev) => {
      if (!sessions.has(appId)) return false;
      live.push({ appId, topic, ev });
      return true;
    },
    now: () => clock,
    ...opts,
  });
  const h = svc.handlers() as Record<string, Handler>;
  const call = (m: Manifest, method: string, params: Record<string, unknown>) => Promise.resolve().then(() => h[method]!({ appId: m.id, manifest: m }, params));
  const emit = (params: Record<string, unknown> = {}, m = SENDER) => call(m, 'bus.emit', { topic: 'recipes.groceries.send', payload: groceries(), transferId: 'tx-1', ...params });
  return { svc, data, live, call, emit, sessions, tick: (ms: number) => (clock += ms) };
}

const code = async (p: Promise<unknown>) => ((await p.catch((e: unknown) => e)) as ShellError).code;

describe('bus.emit (T-101)', () => {
  it('writes one owner-only core_events row and stamps source_app itself', async () => {
    const { emit, data } = setup();
    const r = (await emit({ payload: { ...groceries(), source_app: 'eatwell' } as never }).catch((e: ShellError) => e)) as ShellError;
    expect(r.code).toBe('INVALID_PARAMS'); // unknown payload property: the payload cannot carry a spoofed source
    const ok = (await emit()) as { id: string; duplicate: boolean };
    expect(ok.duplicate).toBe(false);
    expect(data.rows).toHaveLength(1);
    expect(data.rows[0]).toMatchObject({ topic: 'recipes.groceries.send', source_app: 'recipes', transfer_id: 'tx-1', target_app: '' });
  });

  it('refuses another app’s topic, even one the caller declared', async () => {
    const { emit, data } = setup();
    // Declared in the manifest but under another app's prefix: spoofing.
    const sneaky = manifest({ id: 'hello', events: { emits: ['recipes.groceries.send'], listens: [] } });
    expect(await code(emit({}, sneaky))).toBe('SCOPE_DENIED');
    // Own prefix but not declared.
    expect(await code(emit({ topic: 'recipes.other.thing' }))).toBe('SCOPE_DENIED');
    // A core topic.
    expect(await code(emit({ topic: 'core.person.updated' }))).toBe('SCOPE_DENIED');
    expect(data.rows).toHaveLength(0);
  });

  it('refuses an oversized payload and over-cap item lists', async () => {
    const { emit, data, call } = setup();
    expect(await code(emit({ payload: groceries(201) }))).toBe('INVALID_PARAMS');
    expect(await code(emit({ topic: 'recipes.menu.send', payload: { targetDate: '2026-12-09', meal: 'dinner', items: Array.from({ length: 51 }, (_, i) => ({ recipeId: `r${i}`, name: 'x', servings: 2 })) } }))).toBe('INVALID_PARAMS');
    const big = manifest({ id: 'recipes', events: { emits: ['recipes.blob.send'], listens: [] } });
    expect(await code(call(big, 'bus.emit', { topic: 'recipes.blob.send', payload: { blob: 'x'.repeat(MAX_BUS_PAYLOAD_BYTES) }, transferId: 'tx-big' }))).toBe('INVALID_PARAMS');
    expect(data.rows).toHaveLength(0);
  });

  it('rate-limits each app, then recovers', async () => {
    const { emit, tick, data } = setup({ emitsPerMinute: 3 });
    for (let i = 0; i < 3; i++) await emit({ transferId: `tx-${i}` });
    expect(await code(emit({ transferId: 'tx-over' }))).toBe('RATE_LIMITED');
    expect(data.rows).toHaveLength(3);
    tick(61_000);
    await expect(emit({ transferId: 'tx-after' })).resolves.toMatchObject({ duplicate: false });
  });

  it('is idempotent by transferId, also when sent twice at once, and a replay costs no rate budget', async () => {
    const { emit, data } = setup({ emitsPerMinute: 2 });
    const [a, b] = (await Promise.all([emit(), emit()])) as { id: string; duplicate: boolean }[];
    expect(data.rows).toHaveLength(1);
    if (!a || !b) throw new Error('expected two emit results');
    expect(b.id).toBe(a.id);
    expect([a.duplicate, b.duplicate].sort()).toEqual([false, true]);
    await emit(); // replay
    await emit({ transferId: 'tx-2' }); // second distinct send still fits in the budget of 2
    expect(data.rows).toHaveLength(2);
    // The same transferId on another topic is a different event.
    await emit({ topic: 'recipes.menu.send', payload: { targetDate: '2026-12-09', meal: 'dinner', items: [] }, transferId: 'tx-1' }).catch(() => undefined);
  });
});

describe('bus.poll and bus.ack: offline catch-up (T-101)', () => {
  it('returns un-acked events to a receiver that was closed at emit time, oldest first, until acked', async () => {
    const { emit, call, live } = setup();
    await emit({ transferId: 'tx-1' });
    await emit({ transferId: 'tx-2', payload: groceries(1) });
    expect(live).toHaveLength(0); // nobody subscribed: no live delivery, but the rows are durable
    const { events } = (await call(RECEIVER, 'bus.poll', {})) as { events: BusEvent[] };
    expect(events.map((e) => e.transferId)).toEqual(['tx-1', 'tx-2']);
    expect(events[0]).toMatchObject({ topic: 'recipes.groceries.send', sourceApp: 'recipes' });
    await call(RECEIVER, 'bus.ack', { id: events[0]!.id });
    await call(RECEIVER, 'bus.ack', { id: events[0]!.id }); // idempotent
    const again = (await call(RECEIVER, 'bus.poll', { topic: 'recipes.groceries.send' })) as { events: BusEvent[] };
    expect(again.events.map((e) => e.transferId)).toEqual(['tx-2']);
  });

  it('only a declared listener may poll or ack, and only for events addressed to it', async () => {
    const { emit, call } = setup();
    const { id } = (await emit()) as { id: string };
    expect(await code(call(RECEIVER, 'bus.poll', { topic: 'recipes.other.thing' }))).toBe('SCOPE_DENIED');
    const other = manifest({ id: 'budget', events: { emits: [], listens: [] } });
    expect(((await call(other, 'bus.poll', {})) as { events: unknown[] }).events).toEqual([]);
    expect(await code(call(other, 'bus.ack', { id }))).toBe('SCOPE_DENIED');
    await emit({ transferId: 'tx-t', targetApp: 'someone' });
    const mine = (await call(RECEIVER, 'bus.poll', {})) as { events: BusEvent[] };
    expect(mine.events.map((e) => e.transferId)).toEqual(['tx-1']); // the targeted one is not for eatwell
    expect(await code(call(RECEIVER, 'bus.ack', { id: 'nope00000000000' }))).toBe('NOT_FOUND');
  });

  it('never shows a forged row: wrong topic prefix, oversized or malformed payload', async () => {
    const { call, data } = setup();
    const row = { deleted: false, target_app: '', transfer_id: 'f', created_at: '' };
    data.rows.push(
      { ...row, id: 'forged0000000001', topic: 'recipes.groceries.send', source_app: 'budget', payload_json: groceries() },
      { ...row, id: 'forged0000000002', topic: 'recipes.groceries.send', source_app: 'recipes', payload_json: groceries(500) },
      { ...row, id: 'forged0000000003', topic: 'recipes.groceries.send', source_app: 'recipes', payload_json: 'not an object' },
      { ...row, id: 'forged0000000004', topic: 'recipes.groceries.send', source_app: 'recipes', payload_json: groceries(1) },
    );
    const { events } = (await call(RECEIVER, 'bus.poll', {})) as { events: BusEvent[] };
    expect(events.map((e) => e.id)).toEqual(['forged0000000004']);
  });
});

describe('live delivery', () => {
  it('sends a subscribed, mounted receiver the event, once, and catches up on subscribe', async () => {
    const { emit, call, svc, live } = setup();
    await emit({ transferId: 'tx-early' });
    await call(RECEIVER, 'bus.on', { topic: 'recipes.groceries.send' });
    await svc.pump();
    expect(live.map((l) => l.ev.transferId)).toEqual(['tx-early']);
    await emit({ transferId: 'tx-live' });
    await svc.pump();
    expect(live.map((l) => l.ev.transferId)).toEqual(['tx-early', 'tx-live']);
    expect(live.every((l) => l.appId === 'eatwell' && l.topic === 'recipes.groceries.send')).toBe(true);
  });

  it('refuses bus.on for an undeclared topic, stops after bus.off or dropApp, and skips acked events', async () => {
    const { emit, call, svc, live, data } = setup();
    expect(await code(call(RECEIVER, 'bus.on', { topic: 'recipes.other.thing' }))).toBe('SCOPE_DENIED');
    await call(RECEIVER, 'bus.on', { topic: 'recipes.groceries.send' });
    await call(RECEIVER, 'bus.off', { topic: 'recipes.groceries.send' });
    await emit();
    await svc.pump();
    expect(live).toHaveLength(0);
    // Ack the row before subscribing: bus.on starts its own catch-up pump, which would race a later edit.
    data.rows[0]!.acked_at = '2026-12-08T00:00:00.000Z';
    await call(RECEIVER, 'bus.on', { topic: 'recipes.groceries.send' });
    await svc.pump();
    expect(live).toHaveLength(0);
    svc.dropApp('eatwell');
    await emit({ transferId: 'tx-9' });
    await svc.pump();
    expect(live).toHaveLength(0);
  });
});

describe('through the router', () => {
  it('SCOPE_DENIED for an undeclared or spoofed topic; the shell answers an allowed emit', async () => {
    const { svc, data } = setup();
    const router = new BridgeRouter({ logger: quietLogger().logger, grants: new MemoryGrantStore(), handlers: svc.handlers() });
    const port = new FakePort();
    router.attach({ appId: 'recipes', token: 't', port, startedAt: 0, manifest: SENDER });
    const send = async (id: string, params: Record<string, unknown>) => {
      await port.deliver({ v: 1, id, kind: 'req', method: 'bus.emit', params, token: 't' });
      return port.sent.at(-1) as { ok: boolean; result?: { id: string }; error?: { code: string } };
    };
    const base = { payload: groceries(), transferId: 'tx-r' };
    expect(await send('id-bus-spoof-01', { ...base, topic: 'eatwell.groceries.send' })).toMatchObject({ ok: false, error: { code: 'SCOPE_DENIED' } });
    expect(await send('id-bus-undecl-01', { ...base, topic: 'recipes.other.thing' })).toMatchObject({ ok: false, error: { code: 'SCOPE_DENIED' } });
    expect(await send('id-bus-badid-001', { ...base, topic: 'recipes.groceries.send', transferId: '' })).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMS' } });
    expect(await send('id-bus-ok-000001', { ...base, topic: 'recipes.groceries.send' })).toMatchObject({ ok: true });
    expect(data.rows).toHaveLength(1);
  });
});
