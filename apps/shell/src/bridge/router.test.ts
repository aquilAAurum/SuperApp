import { describe, expect, it } from 'vitest';
import { BridgeRouter } from './router.ts';
import { MemoryGrantStore } from './permissions.ts';
import { ShellError } from './types.ts';
import { FakePort, manifest, quietLogger } from '../test-helpers.ts';
import { METHODS } from '@superapp/contracts';
import { coreHandlers } from './handlers.ts';
import { dataHandlers } from '../sync/handlers.ts';
import { SyncEngine } from '../sync/engine.ts';
import { MemoryKv } from '../sync/kv.ts';
import { AppContexts, LinkOpener, linkHandlers } from '../links/open.ts';

function setup(opts: { now?: () => number; requestConsent?: ConstructorParameters<typeof BridgeRouter>[0]['requestConsent'] } = {}) {
  const { logger, lines } = quietLogger();
  const grants = new MemoryGrantStore();
  const router = new BridgeRouter({
    logger,
    grants,
    now: opts.now,
    requestConsent: opts.requestConsent,
    handlers: {
      'app.getContext': ({ appId }) => ({ appId, route: '/', hosted: true }),
      'app.setTitle': () => {
        throw new ShellError('CONFLICT', 'nope');
      },
      'sys.capabilities': () => {
        throw new Error('boom');
      },
      'data.list': () => ({ items: [], pending: false }),
      'device.contacts.list': () => ({ contacts: [] }),
    },
  });
  const port = new FakePort();
  const session = { appId: 'hello', token: 'secret-token', manifest: manifest(), port, startedAt: 0 };
  router.attach(session);
  const req = (method: string, params: Record<string, unknown> = {}, token = 'secret-token') => ({ v: 1, id: `id-${method.replace(/\./g, "-")}-0001`, kind: 'req', method, params, token });
  const last = () => port.sent.at(-1) as { ok: boolean; result?: unknown; error?: { code: string } };
  return { router, port, req, last, lines, grants, session };
}

describe('BridgeRouter', () => {
  it('answers a valid call', async () => {
    const { port, req, last } = setup();
    await port.deliver(req('app.getContext'));
    expect(last()).toMatchObject({ ok: true, result: { appId: 'hello' } });
  });

  it.each([
    ['BAD_TOKEN', (r: ReturnType<typeof setup>) => r.req('app.getContext', {}, 'forged')],
    ['UNKNOWN_METHOD', (r: ReturnType<typeof setup>) => r.req('app.selfDestruct')],
    ['INVALID_PARAMS', (r: ReturnType<typeof setup>) => r.req('app.getContext', { extra: 1 })],
    ['SCOPE_DENIED', (r: ReturnType<typeof setup>) => r.req('data.list', { collection: 'budget_expenses' })],
    ['SCOPE_DENIED', (r: ReturnType<typeof setup>) => r.req('data.list', { collection: 'hello_secret' })],
    ['SCOPE_DENIED', (r: ReturnType<typeof setup>) => r.req('data.list', { collection: 'core_people' })],
    ['SCOPE_DENIED', (r: ReturnType<typeof setup>) => r.req('device.contacts.list', {})],
    ['NOT_IMPLEMENTED', (r: ReturnType<typeof setup>) => r.req('data.get', { collection: 'hello_notes', id: 'abcdefghij12345' })],
    ['CONFLICT', (r: ReturnType<typeof setup>) => r.req('app.setTitle', { title: 'x' })],
    ['INTERNAL', (r: ReturnType<typeof setup>) => r.req('sys.capabilities')],
  ])('rejects with %s and logs it', async (code, make) => {
    const r = setup();
    await r.port.deliver(make(r));
    expect(r.last()).toMatchObject({ ok: false, error: { code } });
    const rej = r.router.rejections.all().at(-1)!;
    expect(rej).toMatchObject({ appId: 'hello', code });
    expect(rej.ts).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(r.lines.some((l) => l.msg === 'bridge.rejected' && l.code === code)).toBe(true);
  });

  it('never logs the session token', async () => {
    const r = setup();
    await r.port.deliver(r.req('app.getContext', {}, 'forged'));
    expect(JSON.stringify(r.lines)).not.toContain('secret-token');
  });

  it('allows own declared collections and consented scopes', async () => {
    const r = setup();
    await r.port.deliver(r.req('data.list', { collection: 'hello_notes' }));
    expect(r.last()).toMatchObject({ ok: true });
    r.grants.set('hello', 'device.contacts.read', 'allow');
    await r.port.deliver(r.req('device.contacts.list', {}));
    expect(r.last()).toMatchObject({ ok: true });
  });

  it('asks for consent once per undecided scope and honours the decision', async () => {
    const asked: string[] = [];
    const box: { grants?: MemoryGrantStore } = {};
    let answer: 'allow' | 'deny' = 'deny';
    const r = setup({
      requestConsent: async (appId, _m, scope) => {
        asked.push(`${appId}:${scope}`);
        box.grants!.set(appId, scope, answer);
      },
    });
    box.grants = r.grants;
    await r.port.deliver(r.req('device.contacts.list', {}));
    expect(r.last()).toMatchObject({ ok: false, error: { code: 'SCOPE_DENIED' } });
    await r.port.deliver(r.req('device.contacts.list', {}));
    expect(asked).toEqual(['hello:device.contacts.read']); // a remembered deny is not asked again
    r.grants.delete('hello', 'device.contacts.read');
    answer = 'allow';
    await r.port.deliver(r.req('device.contacts.list', {}));
    expect(r.last()).toMatchObject({ ok: true });
    expect(asked).toHaveLength(2);
  });

  it('never asks for consent for undeclared scopes or unimplemented methods', async () => {
    const asked: string[] = [];
    const r = setup({ requestConsent: async (_a, _m, scope) => void asked.push(scope) });
    await r.port.deliver(r.req('device.location', {}));
    expect(r.last()).toMatchObject({ ok: false, error: { code: 'SCOPE_DENIED' } });
    expect(asked).toEqual([]);
  });

  it('rejects malformed envelopes without crashing', async () => {
    const r = setup();
    await r.port.deliver('garbage');
    await r.port.deliver({ v: 1, id: 'abcdefgh', kind: 'req' });
    expect(r.router.rejections.all().map((x) => x.code)).toEqual(['BAD_ENVELOPE', 'BAD_ENVELOPE']);
    expect(r.last()).toMatchObject({ ok: false, error: { code: 'BAD_ENVELOPE' } });
  });

  it('rate limits per app (50/s default)', async () => {
    const t = 1_000_000;
    const r = setup({ now: () => t });
    for (let i = 0; i < 50; i++) await r.port.deliver({ ...r.req('app.getContext'), id: `burst-${i}-xxxx` });
    expect(r.last()).toMatchObject({ ok: true });
    await r.port.deliver(r.req('app.getContext'));
    expect(r.last()).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED', retryable: true } });
  });

  it('detach closes the port and stops answering (revocation)', async () => {
    const r = setup();
    expect(r.router.detach('hello', 'scope_revoked')).toBe(true);
    expect(r.port.closed).toBe(true);
    expect(r.port.onmessage).toBeNull();
    const before = r.port.sent.length;
    await r.router.handle(r.session, r.req('app.getContext'));
    expect(r.port.sent.length).toBe(before);
    expect(r.router.hasSession('hello')).toBe(false);
  });

  it('records inspector entries with timings', async () => {
    const r = setup();
    await r.port.deliver(r.req('app.getContext'));
    const kinds = r.router.inspector.all().map((e) => `${e.direction}:${e.kind}`);
    expect(kinds).toEqual(['in:req', 'out:res']);
  });
});

// SA-2026-005 S1: nav.open through the real router, core handlers and link opener (M5-03, M5-04, T-68).
describe('nav.open (API 1.6)', () => {
  function world(opts: { unavailable?: (id: string) => string | null; scopes?: string[]; now?: () => number } = {}) {
    const { logger, lines } = quietLogger();
    const grants = new MemoryGrantStore();
    const installed: Record<string, string[]> = { hello: [], contacts: ['/person/:id', '/new?name&email'], eatwell: ['/add?name&kcal&meal'] };
    const launched: string[] = [];
    // eslint-disable-next-line prefer-const
    let router: BridgeRouter;
    const contexts = new AppContexts({ hasSession: (id) => router.hasSession(id), emit: (id, t, p) => router.emit(id, t, p) });
    const links = new LinkOpener({
      logger,
      now: opts.now,
      deepLinksOf: (id) => installed[id] ?? null,
      unavailable: opts.unavailable ?? (() => null),
      // As App.svelte's open(): point the app at the route (telling it if it runs), then launch it.
      openApp: (appId, route, openedBy) => {
        contexts.routeTo(appId, route, openedBy);
        launched.push(appId);
      },
      openShell: () => undefined,
    });
    router = new BridgeRouter({
      logger,
      grants,
      handlers: {
        ...coreHandlers({ logger, capabilities: () => ({}) as never, setTitle: () => undefined, close: () => undefined, markReady: () => undefined, context: (id) => contexts.get(id), setHandlesBack: () => undefined }),
        ...linkHandlers(links),
      },
    });
    const attach = (appId: string, scopes: string[]) => {
      const port = new FakePort();
      const session = { appId, token: `tok-${appId}`, manifest: manifest({ id: appId, collections: [], events: { emits: [], listens: [] }, scopes: { required: scopes, optional: [] }, deepLinks: installed[appId] ?? [] }), port, startedAt: 0 };
      router.attach(session);
      let n = 0;
      const call = async (method: string, params: Record<string, unknown> = {}) => {
        await port.deliver({ v: 1, id: `id-${appId}-${++n}-xxxx`, kind: 'req', method, params, token: `tok-${appId}` });
        return port.sent.filter((m) => (m as { kind: string }).kind === 'res').at(-1) as { ok: boolean; result?: unknown; error?: { code: string; message: string } };
      };
      return { port, call };
    };
    const hello = attach('hello', opts.scopes ?? ['nav.open']);
    return { router, lines, launched, contexts, hello, attach };
  }

  it('opens the target cold on the declared route; its getContext has openedBy', async () => {
    const w = world();
    expect(await w.hello.call('nav.open', { link: 'superapp://contacts/person/abc123' })).toMatchObject({ ok: true, result: {} });
    expect(w.launched).toEqual(['contacts']);
    const contacts = w.attach('contacts', []);
    expect(await contacts.call('app.getContext')).toMatchObject({ ok: true, result: { appId: 'contacts', route: '/person/abc123', hosted: true, openedBy: 'hello' } });
  });

  it('a running target receives app.navigate { route, openedBy } instead of restarting', async () => {
    const w = world();
    const eatwell = w.attach('eatwell', []);
    expect(await w.hello.call('nav.open', { link: 'superapp://eatwell/add?kcal=550&name=Toast' })).toMatchObject({ ok: true });
    const evt = eatwell.port.sent.find((m) => (m as { kind: string }).kind === 'evt') as { topic: string; payload: unknown };
    expect(evt).toMatchObject({ topic: 'app.navigate', payload: { route: '/add?name=Toast&kcal=550', openedBy: 'hello' } });
    expect(w.router.hasSession('eatwell')).toBe(true);
  });

  it('a plain launch has no openedBy', async () => {
    const w = world();
    w.contexts.routeTo('contacts', '/person/x', 'hello');
    w.contexts.routeTo('contacts');
    const contacts = w.attach('contacts', []);
    const res = await contacts.call('app.getContext');
    expect(res.result).toEqual({ appId: 'contacts', route: '/', hosted: true });
  });

  it.each([
    ['SCOPE_DENIED', 'superapp://contacts/person/abc', { scopes: [] }],
    ['NOT_FOUND', 'superapp://budget/x', {}],
    ['NOT_FOUND', 'superapp://contacts/secret/abc', {}],
    ['INVALID_PARAMS', 'superapp://eatwell/add?admin=1', {}],
    ['INVALID_PARAMS', 'superapp://eatwell/add?name=%00', {}],
    ['INVALID_PARAMS', 'https://example.com/', {}],
    ['UNAVAILABLE', 'superapp://contacts/person/abc', { unavailable: () => 'safe mode' }],
  ])('refuses with %s, logged with caller and code and no value (M5-04)', async (code, link, opts) => {
    const w = world(opts as never);
    const res = await w.hello.call('nav.open', { link });
    expect(res).toMatchObject({ ok: false, error: { code } });
    expect(w.launched).toEqual([]);
    expect(w.router.rejections.all().at(-1)).toMatchObject({ appId: 'hello', method: 'nav.open', code });
    const logged = JSON.stringify(w.lines);
    expect(logged).not.toMatch(/abc|admin|secret|%00/);
  });

  it('loop guard (M5-06, T-70): 1.9 s refused, 2.1 s allowed, another target allowed', async () => {
    let t = 1_000_000;
    const w = world({ now: () => t });
    expect(await w.hello.call('nav.open', { link: 'superapp://contacts/person/abc' })).toMatchObject({ ok: true });
    t += 1900;
    expect(await w.hello.call('nav.open', { link: 'superapp://contacts/person/def' })).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(await w.hello.call('nav.open', { link: 'superapp://eatwell/add' })).toMatchObject({ ok: true });
    t += 200;
    expect(await w.hello.call('nav.open', { link: 'superapp://contacts/person/def' })).toMatchObject({ ok: true });
    expect(w.launched).toEqual(['contacts', 'eatwell', 'contacts']);
  });

  it('delivers openedBy for each caller kind (T-68)', async () => {
    const w = world();
    const contacts = w.attach('contacts', []);
    for (const [caller, link] of [['hello', 'superapp://contacts/person/a'], ['shell', 'superapp://contacts/person/b'], ['android', 'superapp://contacts/person/c']] as const) {
      if (caller === 'hello') await w.hello.call('nav.open', { link });
      else w.contexts.routeTo('contacts', link.slice('superapp://contacts'.length), caller);
      expect(await contacts.call('app.getContext')).toMatchObject({ result: { openedBy: caller } });
    }
  });
});

// T-75 (SA-2026-005 M5-11): agenda items and glance cards may only deep-link to their own app.
describe('agenda/glance deep-link ownership', () => {
  async function setupData() {
    const { logger } = quietLogger();
    const engine = new SyncEngine({
      kv: new MemoryKv(),
      logger,
      deviceId: () => null,
      emit: () => undefined,
      server: { sendOp: async () => ({ kind: 'offline' }), listSince: async () => [], getRecord: async () => null },
    });
    const grants = new MemoryGrantStore();
    const router = new BridgeRouter({ logger, grants, handlers: dataHandlers(engine) });
    const port = new FakePort();
    router.attach({ appId: 'eatwell', token: 't', port, startedAt: 0, manifest: manifest({ id: 'eatwell', collections: [], events: { emits: [], listens: [] }, scopes: { required: ['core.agenda.write', 'core.glances.write'], optional: [] } }) });
    let n = 0;
    const call = async (method: string, params: Record<string, unknown>) => {
      await port.deliver({ v: 1, id: `id-data-${++n}-xxxx`, kind: 'req', method, params, token: 't' });
      return port.sent.at(-1) as { ok: boolean; result?: { record: { id: string } }; error?: { code: string } };
    };
    return { call, router };
  }
  const agenda = (deep_link?: unknown) => ({ kind: 'task', title: 'Log lunch', start: '2026-12-03', source_app: 'eatwell', ...(deep_link !== undefined ? { deep_link } : {}) });
  const glance = (deep_link?: unknown) => ({ app_id: 'eatwell', key: 'kcal', title: 'Calories', ...(deep_link !== undefined ? { deep_link } : {}) });

  it.each([
    ['core_agenda', agenda],
    ['core_glances', glance],
  ])('%s: own links and empty links are accepted', async (collection, make) => {
    const { call } = await setupData();
    for (const link of [undefined, null, '', 'superapp://eatwell', 'superapp://eatwell/', 'superapp://eatwell/add?kcal=1']) {
      expect(await call('data.create', { collection, data: make(link) })).toMatchObject({ ok: true });
    }
  });

  it.each([
    ['core_agenda', agenda],
    ['core_glances', glance],
  ])('%s: a link to another app is INVALID_PARAMS, on create and update', async (collection, make) => {
    const { call, router } = await setupData();
    for (const link of ['superapp://contacts/person/abc', 'superapp://eatwellx/', 'superapp://eatwell?x=1', 'superapp://shell/person/abc', 'https://example.com/', 42]) {
      expect(await call('data.create', { collection, data: make(link) })).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMS' } });
    }
    const created = await call('data.create', { collection, data: make() });
    expect(await call('data.update', { collection, id: created.result!.record.id, data: { deep_link: 'superapp://contacts/' } })).toMatchObject({ ok: false, error: { code: 'INVALID_PARAMS' } });
    expect(router.rejections.all().at(-1)).toMatchObject({ appId: 'eatwell', method: 'data.update', code: 'INVALID_PARAMS' });
  });
});

// M5-40 / ADR-024: bus.emit/on/off/poll/ack are served by BusService (bus.test.ts) since API 1.8; a router
// without that service still answers NOT_IMPLEMENTED. bus.request and nav.back stay off (Q-1 (a)).
describe('methods with no handler answer NOT_IMPLEMENTED (M5-40)', () => {
  it.each([
    ['bus.emit', { topic: 'hello.note.created', payload: {}, transferId: 'tx-1' }],
    ['bus.on', { topic: 'core.person.updated' }],
    ['bus.off', { topic: 'core.person.updated' }],
    ['bus.poll', {}],
    ['nav.back', {}],
  ])('%s', async (method, params) => {
    const { logger } = quietLogger();
    const links = new LinkOpener({ logger, deepLinksOf: () => null, unavailable: () => null, openApp: () => undefined, openShell: () => undefined });
    const router = new BridgeRouter({
      logger,
      grants: new MemoryGrantStore(),
      handlers: { ...coreHandlers({ logger, capabilities: () => ({}) as never, setTitle: () => undefined, close: () => undefined, markReady: () => undefined, context: () => ({ route: '/' }), setHandlesBack: () => undefined }), ...linkHandlers(links) },
    });
    const port = new FakePort();
    router.attach({ appId: 'hello', token: 't', port, startedAt: 0, manifest: manifest({ events: { emits: ['hello.note.created'], listens: ['core.person.updated'] } }) });
    await port.deliver({ v: 1, id: 'id-bus-0001-xxxx', kind: 'req', method, params, token: 't' });
    expect(port.sent.at(-1)).toMatchObject({ ok: false, error: { code: 'NOT_IMPLEMENTED' } });
    expect(METHODS[method as keyof typeof METHODS].since).toBe('M5');
  });

  it('bus.request is still declared for M5 and has no handler in the shell', () => {
    expect(METHODS['bus.request'].since).toBe('M5');
    expect(Object.keys(linkHandlers({} as LinkOpener))).toEqual(['nav.open']);
  });
});
