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
  /** Mini PC off behind a working network (P2-1): requests get no answer until releaseHeld(). */
  unreachable: boolean;
  /** Fails every request held while `unreachable`. */
  releaseHeld(): void;
  /** Delay before answering ops (the op is applied first, as a slow server would). */
  opsDelayMs: number;
  /** Files served at /api/files/<collection>/<id>/<name> (subapp bundles), only with a file token. */
  files: Map<string, Buffer>;
  /** core_files records created by /api/sa/files. */
  fileRecords: Map<string, Record<string, unknown>>;
  /** Bodies received by POST /api/sa/contacts/touch (ADR-012 #3). */
  touches: Record<string, unknown>[];
  /** digest_sources (ADR-014), server-side state edited through the API. */
  digest: Record<string, unknown>[];
  /** Log exports created through POST /api/collections/diagnostics/records (SA-2026-005 M5-28). */
  diagnostics: { owner: string; device: string; summary: string; filename: string; zip: Buffer }[];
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
export const DEMO_FOOD = {
  barcode: '0818290011565',
  name: 'Greek Yogurt, Strawberry',
  brand: 'Demo Dairy',
  per100: { kcal: 80, protein_g: 7.3, carbs_g: 10, fat_g: 1.3, sugar_g: 8.7, sodium_mg: 30 },
  serving: { label: '1 container (150 g)', grams: 150 },
  ingredients: ['Cultured nonfat milk', 'Cane sugar', 'Strawberries'],
};

export async function mockPocketBase(page: Page): Promise<MockServer> {
  const held: (() => void)[] = [];
  const state: MockServer = {
    devicesCreated: [],
    requests: [],
    ops: new FakeOpsServer(),
    offline: false,
    unreachable: false,
    releaseHeld: () => held.splice(0).forEach((release) => release()),
    opsDelayMs: 0,
    files: new Map(),
    fileRecords: new Map(),
    touches: [],
    digest: [],
    diagnostics: [],
  };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await page.route(`${SERVER}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    state.requests.push(`${req.method()} ${url.pathname}`);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (state.offline) return route.abort('internetdisconnected');
    if (state.unreachable) {
      await new Promise<void>((release) => held.push(release));
      return route.abort('timedout').catch(() => undefined);
    }
    const json = (status: number, body: unknown) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined);
    if (url.pathname === '/api/sa/ops' && req.method() === 'POST') {
      const res = state.ops.applyClient(req.postDataJSON());
      if (state.opsDelayMs) await new Promise((r) => setTimeout(r, state.opsDelayMs));
      return json(res.status, res.body);
    }
    if (url.pathname === '/api/realtime') {
      if (req.method() === 'POST') return route.fulfill({ status: 204, headers: cors }).catch(() => undefined);
      return route
        .fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: 'id:c1\nevent:PB_CONNECT\ndata:{"clientId":"c1"}\n\n' })
        .catch(() => undefined);
    }
    // News digest (ADR-014): sources are plain owner records; refresh marks them and publishes two
    // headline glances, as digest.pb.js would after fetching the feeds.
    if (url.pathname === '/api/collections/digest_sources/records') {
      if (req.method() === 'GET') return json(200, { page: 1, perPage: 500, totalItems: state.digest.length, totalPages: 1, items: state.digest });
      const body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
      const rec = { id: `digest${String(state.digest.length + 1).padStart(9, '0')}`, ...body, status: 'pending', items: 0, last_error: '' };
      state.digest.push(rec);
      return json(200, rec);
    }
    const digestRec = /^\/api\/collections\/digest_sources\/records\/([a-z0-9]{15})$/.exec(url.pathname);
    if (digestRec && req.method() === 'DELETE') {
      state.digest = state.digest.filter((d) => d.id !== digestRec[1]);
      return route.fulfill({ status: 204, headers: cors });
    }
    if (url.pathname === '/api/sa/digest/starters' && req.method() === 'POST') {
      for (const [name, kind, input] of [['Milford Daily News', 'feed', 'https://news.google.com/rss/search?q=site:milforddailynews.com&hl=en-US&gl=US&ceid=US:en'], ['Milford Free Press', 'feed', 'https://news.google.com/rss/search?q=site:milfordfreepress.com&hl=en-US&gl=US&ceid=US:en'], ['Milford TV', 'youtube', 'https://www.youtube.com/channel/UCDLGK0i4xf5qqHxdohy8Mng'], ['Local Raydio', 'youtube', 'https://www.youtube.com/channel/UCTdvqBrWgImytR7wLZY8NtA'], ['Town of Milford News', 'feed', 'https://www.milfordma.gov/RSSFeed.aspx?ModID=1&CID=All-newsflash.xml']])
        state.digest.push({ id: `digest${String(state.digest.length + 1).padStart(9, '0')}`, name, kind, input, status: 'pending', items: 0, last_error: '' });
      return json(200, { added: 5 });
    }
    if (url.pathname === '/api/sa/digest/refresh' && req.method() === 'POST') {
      state.digest.forEach((d, i) => Object.assign(d, i === 0 ? { status: 'failing', last_error: 'HTTP 403', items: 0 } : { status: 'working', items: 10 }));
      const local = new Date();
      const date = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
      state.ops.apply({ opId: `digest-op-1-${Date.now()}`, collection: 'core_glances', recordId: 'newsheadline001', op: 'create', payload: { app_id: 'news', key: 'headline_1', date, title: 'Milford TV', detail: 'School Committee meeting, Nov 30', link: 'https://www.youtube.com/watch?v=abc123' } });
      state.ops.apply({ opId: `digest-op-2-${Date.now()}`, collection: 'core_glances', recordId: 'newsheadline002', op: 'create', payload: { app_id: 'news', key: 'headline_2', date, title: 'Milford Free Press', detail: 'Select Board approves the FY27 budget', link: 'https://www.milfordfreepress.com/articles/select-board/' } });
      return json(200, { sources: state.digest.length, working: Math.max(0, state.digest.length - 1) });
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
    // Packaged-food lookup (ADR-017): a fixed demo product stands in for Open Food Facts.
    const barcode = /^\/api\/sa\/food\/barcode\/(\d+)$/.exec(url.pathname);
    if (barcode && req.method() === 'GET') return barcode[1] === DEMO_FOOD.barcode ? json(200, { product: DEMO_FOOD, cached: false }) : json(404, { code: 'NOT_FOUND', message: "Open Food Facts doesn't know this barcode yet." });
    if (url.pathname === '/api/sa/food/search' && req.method() === 'GET') return json(200, { products: (url.searchParams.get('q') ?? '').toLowerCase().includes('yogurt') ? [DEMO_FOOD] : [], cached: false });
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
    // Log export (SA-2026-005 M5-28): one diagnostics record per upload, owner and device as sent.
    if (url.pathname === '/api/collections/diagnostics/records' && req.method() === 'POST') {
      const parts = parseMultipart(req.postDataBuffer() ?? Buffer.alloc(0), req.headers()['content-type'] ?? '');
      const field = (n: string) => parts.find((x) => x.name === n && x.filename === undefined)?.data.toString('utf8') ?? '';
      const file = parts.find((x) => x.name === 'file' && x.filename);
      if (!file) return json(400, { status: 400, message: 'Failed to create record.', data: { file: { code: 'validation_required' } } });
      const id = `diag${String(state.diagnostics.length + 1).padStart(11, '0')}`;
      state.diagnostics.push({ owner: field('owner'), device: field('device'), summary: field('summary'), filename: file.filename!, zip: file.data });
      return json(200, { id, owner: field('owner'), device: field('device'), summary: field('summary'), file: file.filename, collectionName: 'diagnostics' });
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
