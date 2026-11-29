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
  /** core_files records created by /api/sa/files. */
  fileRecords: Map<string, Record<string, unknown>>;
  /** Bodies received by POST /api/sa/contacts/touch (ADR-012 #3). */
  touches: Record<string, unknown>[];
}

/** Just enough multipart/form-data parsing for the upload route. */
function parseMultipart(body: Buffer, contentType: string): { name: string; filename?: string; data: Buffer }[] {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType);
  if (!boundary) return [];
  const sep = Buffer.from(`--${boundary[1] ?? boundary[2]}`);
  const out: { name: string; filename?: string; data: Buffer }[] = [];
  let start = body.indexOf(sep);
  while (start !== -1) {
    const next = body.indexOf(sep, start + sep.length);
    if (next === -1) break;
    const part = body.subarray(start + sep.length + 2, next - 2);
    const headEnd = part.indexOf('\r\n\r\n');
    if (headEnd !== -1) {
      const head = part.subarray(0, headEnd).toString('utf8');
      const name = /name="([^"]*)"/.exec(head)?.[1] ?? '';
      const filename = /filename="([^"]*)"/.exec(head)?.[1];
      out.push({ name, ...(filename !== undefined ? { filename } : {}), data: part.subarray(headEnd + 4) });
    }
    start = next;
  }
  return out;
}

/** Mocks the PocketBase routes the shell uses in M2. Nothing leaves the machine. */
export async function mockPocketBase(page: Page): Promise<MockServer> {
  const state: MockServer = { devicesCreated: [], requests: [], ops: new FakeOpsServer(), offline: false, opsDelayMs: 0, files: new Map(), fileRecords: new Map(), touches: [] };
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
    // files.upload (files.pb.js): multipart file + app/name/mime/tags; stored for the file route above.
    if (url.pathname === '/api/sa/files' && req.method() === 'POST') {
      const parts = parseMultipart(req.postDataBuffer() ?? Buffer.alloc(0), req.headers()['content-type'] ?? '');
      const id = `file${String(state.files.size + 1).padStart(11, '0')}`;
      const file = parts.find((x) => x.filename);
      if (!file) return json(400, { message: 'Send exactly one file.' });
      const field = (n: string) => parts.find((x) => x.name === n)?.data.toString('utf8') ?? '';
      state.files.set(`core_files/${id}/${file.filename}`, file.data);
      state.fileRecords.set(id, { id, name: field('name'), mime: field('mime'), size: file.data.length, sourceApp: field('app'), file: file.filename, deleted: false, collectionId: 'core_files', collectionName: 'core_files' });
      return json(200, { id, name: field('name'), mime: field('mime'), size: file.data.length });
    }
    const fileRec = /^\/api\/collections\/core_files\/records\/([a-z0-9]{15})$/.exec(url.pathname);
    if (fileRec && req.method() === 'GET') {
      const r = state.fileRecords.get(fileRec[1]!);
      return r ? json(200, r) : json(404, { status: 404, message: 'Not found (mock)', data: {} });
    }
    // Today's contact sheet (ADR-012 #3, #4): the core_people twin, and the log-touch route. Like
    // touch.pb.js, a repeated opId is a duplicate; the projection hook clears the person's reach-out.
    const corePerson = /^\/api\/collections\/core_people\/records\/([a-z0-9]{15})$/.exec(url.pathname);
    if (corePerson && req.method() === 'GET') {
      const r = state.ops.records.get(`core_people/${corePerson[1]}`);
      return r ? json(200, r) : json(404, { status: 404, message: 'Not found (mock)', data: {} });
    }
    if (url.pathname === '/api/sa/contacts/touch' && req.method() === 'POST') {
      const body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
      const dup = state.touches.some((t) => t.opId === body.opId);
      if (!dup) {
        state.touches.push(body);
        for (const r of state.ops.liveRecords('core_agenda')) if (r.person === body.person && r.source_app === 'contacts' && String(r.title).startsWith('Reach out')) state.ops.editOnServer('core_agenda', r.id, { deleted: true });
      }
      return json(200, { id: `touch${String(state.touches.length).padStart(10, '0')}`, duplicate: dup });
    }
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
