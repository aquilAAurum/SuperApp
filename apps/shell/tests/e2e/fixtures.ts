import { test as base, expect, type Page } from '@playwright/test';
import { FakeOpsServer } from '../support/fake-ops-server.ts';

export const SERVER = 'http://127.0.0.1:8090';

export interface MockServer {
  devicesCreated: Record<string, unknown>[];
  requests: string[];
  /** Real server write-path logic (server/pb_hooks/lib/ops.js) over memory. */
  ops: FakeOpsServer;
  /** Airplane mode: every request to the server fails at the network layer. */
  offline: boolean;
  /** Delay before answering ops (the op is applied first, as a slow server would). */
  opsDelayMs: number;
  /** Files served at /api/files/<collection>/<id>/<name> (subapp bundles), only with a file token. */
  files: Map<string, Buffer>;
}

/** Mocks the PocketBase routes the shell uses in M2. Nothing leaves the machine. */
export async function mockPocketBase(page: Page): Promise<MockServer> {
  const state: MockServer = { devicesCreated: [], requests: [], ops: new FakeOpsServer(), offline: false, opsDelayMs: 0, files: new Map() };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route(`${SERVER}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    state.requests.push(`${req.method()} ${url.pathname}`);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (state.offline) return route.abort('internetdisconnected');
    const json = (status: number, body: unknown) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined);
    if (url.pathname === '/api/sa/ops' && req.method() === 'POST') {
      const res = state.ops.apply(req.postDataJSON());
      if (state.opsDelayMs) await new Promise((r) => setTimeout(r, state.opsDelayMs));
      return json(res.status, res.body);
    }
    if (url.pathname === '/api/realtime') {
      if (req.method() === 'POST') return route.fulfill({ status: 204, headers: cors }).catch(() => undefined);
      return route
        .fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: 'id:c1\nevent:PB_CONNECT\ndata:{"clientId":"c1"}\n\n' })
        .catch(() => undefined);
    }
    if (url.pathname === '/api/collections/schema_info/records') return json(200, { page: 1, perPage: 1, totalItems: 1, totalPages: 1, items: [{ id: 'schema000000001', version: 1 }] });
    const list = /^\/api\/collections\/([a-z_]+)\/records$/.exec(url.pathname);
    if (list && req.method() === 'GET' && list[1] !== 'core_devices') {
      const since = /updated >= "([^"]*)"/.exec(url.searchParams.get('filter') ?? '')?.[1] ?? '';
      const items = state.ops.since(list[1]!, since);
      return json(200, { page: 1, perPage: 1000, totalItems: items.length, totalPages: 1, items });
    }
    if (url.pathname === '/api/files/token' && req.method() === 'POST') return json(200, { token: 'file-token' });
    const file = /^\/api\/files\/([a-z_]+)\/([a-z0-9]{15})\/(.+)$/.exec(url.pathname);
    if (file && req.method() === 'GET') {
      const body = url.searchParams.get('token') === 'file-token' ? state.files.get(`${file[1]}/${file[2]}/${file[3]}`) : undefined;
      if (!body) return json(404, { status: 404, message: 'Not found (mock)', data: {} });
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/zip' }, body }).catch(() => undefined);
    }
    if (url.pathname === '/api/health') return json(200, { code: 200, message: 'API is healthy.' });
    if (url.pathname === '/api/collections/users/auth-with-password') {
      const body = req.postDataJSON() as { identity: string; password: string };
      if (body.password !== 'correct-horse') return json(400, { status: 400, message: 'Failed to authenticate.', data: {} });
      // Far-future expiry: tests may pin the page clock (page.clock.setFixedTime) past "now + 1 h".
      const exp = Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 3600;
      const token = `x.${Buffer.from(JSON.stringify({ exp, type: 'auth', collectionId: '_pb_users_auth_' })).toString('base64url')}.y`;
      return json(200, { token, record: { id: 'user00000000001', email: body.identity, name: 'Nick', collectionName: 'users', collectionId: '_pb_users_auth_' } });
    }
    if (url.pathname === '/api/collections/core_devices/records' && req.method() === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      state.devicesCreated.push(body);
      return json(200, { id: 'device000000001', ...body });
    }
    if (url.pathname.startsWith('/api/collections/core_devices/records/')) return json(200, { id: url.pathname.split('/').pop() });
    // ADR-015 server push routes (notify.pb.js).
    if (url.pathname === '/api/sa/notify/subscription') return json(200, { topic: 'supra-e2etopic0000000000000000'.slice(0, 30), url: 'https://pc.tailnet.ts.net:8443/supra-e2etopic00000000000000', configured: true });
    if (url.pathname === '/api/sa/notify/test' && req.method() === 'POST') return json(200, { devices: 1, sent: 1 });
    return json(404, { status: 404, message: 'Not found (mock)', data: {} });
  });
  return state;
}

export async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Server URL').fill(SERVER);
  await page.getByLabel('Email').fill('nick@example.test');
  await page.getByLabel('Password').fill('correct-horse');
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page.getByTestId('tile-contacts')).toBeVisible();
}

/** Hello is deprecated (ADR-012 #6): it is opened from Settings → Diagnostics → Bridge test apps. */
export async function launchHello(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Diagnostics' }).click();
  await page.getByTestId('tile-hello').click();
}

export const test = base.extend<{ server: MockServer }>({
  server: async ({ page }, use) => {
    await use(await mockPocketBase(page));
  },
});

export { expect };
