import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PB = process.env.PB_URL ?? 'http://127.0.0.1:8090';
const SU_EMAIL = process.env.PB_SUPERUSER_EMAIL ?? 'ci-admin@example.test';
const SU_PASSWORD = process.env.PB_SUPERUSER_PASSWORD ?? 'ci-admin-password-123';

async function api(path: string, init: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await fetch(`${PB}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(init.token ? { authorization: init.token } : {}), ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const rid = () => Array.from({ length: 15 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
const opId = () => crypto.randomUUID();

let su = '';
let user = '';
let userId = '';
let deviceId = '';

beforeAll(async () => {
  const s = await api('/api/collections/_superusers/auth-with-password', { body: { identity: SU_EMAIL, password: SU_PASSWORD } });
  expect(s.status).toBe(200);
  su = s.body.token;
  const email = `owner-${Date.now()}@example.test`;
  const created = await api('/api/collections/users/records', { token: su, body: { email, password: 'owner-password-123', passwordConfirm: 'owner-password-123', name: 'Owner' } });
  expect(created.status).toBe(200);
  const u = await api('/api/collections/users/auth-with-password', { body: { identity: email, password: 'owner-password-123' } });
  user = u.body.token;
  userId = u.body.record.id;
});

describe('migrations', () => {
  it('apply on a clean data dir and record schema version 1', async () => {
    const r = await api('/api/collections/schema_info/records', { token: user });
    expect(r.status).toBe(200);
    expect(r.body.items[0].version).toBe(1);
  });
});

describe('device registration (core_devices)', () => {
  it('lets the owner register a device and refuses foreign owners', async () => {
    const ok = await api('/api/collections/core_devices/records', { token: user, body: { name: 'Pixel', kind: 'phone', formFactor: 'phone', shellVersion: '0.1.0', capabilities: {}, owner: userId } });
    expect(ok.status).toBe(200);
    deviceId = ok.body.id;
    const bad = await api('/api/collections/core_devices/records', { token: user, body: { name: 'X', kind: 'phone', formFactor: 'phone', owner: 'aaaaaaaaaaaaaaa' } });
    expect(bad.status).toBeGreaterThanOrEqual(400);
  });
});

describe('app collections (hello_notes)', () => {
  it('are synced: written through ops, versioned, unreachable directly', async () => {
    const id = rid();
    const r = await api('/api/sa/ops', { token: user, body: { opId: opId(), collection: 'hello_notes', recordId: id, op: 'create', payload: { text: 'hi', n: 1 } } });
    expect(r.status).toBe(200);
    expect(r.body.record).toMatchObject({ id, version: 1, deleted: false });
    const direct = await api('/api/collections/hello_notes/records', { token: user, body: { text: 'x', owner: userId, version: 1 } });
    expect(direct.status).toBe(403);
  });
});

describe('POST /api/sa/ops (version + idempotency hooks)', () => {
  it('same opId twice → one record (M1 acceptance)', async () => {
    const id = rid();
    const op = { opId: opId(), collection: 'core_people', recordId: id, op: 'create', payload: { displayName: 'Ada' } };
    const headers = { 'x-superapp-device': deviceId };
    const a = await api('/api/sa/ops', { token: user, body: op, headers });
    const b = await api('/api/sa/ops', { token: user, body: op, headers });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body.replayed).toBe(true);
    const list = await api(`/api/collections/core_people/records?filter=${encodeURIComponent(`id="${id}"`)}`, { token: user });
    expect(list.body.totalItems).toBe(1);
    expect(list.body.items[0]).toMatchObject({ version: 1, owner: userId, origin_device: deviceId, deleted: false });
  });

  it('bumps version on update and returns 409 on a stale baseVersion', async () => {
    const id = rid();
    await api('/api/sa/ops', { token: user, body: { opId: opId(), collection: 'core_people', recordId: id, op: 'create', payload: { displayName: 'A' } } });
    const up = await api('/api/sa/ops', { token: user, body: { opId: opId(), collection: 'core_people', recordId: id, op: 'update', payload: { displayName: 'B' }, baseVersion: 1 } });
    expect(up.status).toBe(200);
    expect(up.body.record.version).toBe(2);
    const stale = await api('/api/sa/ops', { token: user, body: { opId: opId(), collection: 'core_people', recordId: id, op: 'update', payload: { displayName: 'C' }, baseVersion: 1 } });
    expect(stale.status).toBe(409);
    expect(stale.body.server.displayName).toBe('B');
  });

  it('restore brings back a soft-deleted record (ADR-005)', async () => {
    const id = rid();
    await api('/api/sa/ops', { token: user, body: { opId: opId(), collection: 'core_people', recordId: id, op: 'create', payload: { displayName: 'A' } } });
    const del = await api('/api/sa/ops', { token: user, body: { opId: opId(), collection: 'core_people', recordId: id, op: 'delete', baseVersion: 1 } });
    expect(del.body.record).toMatchObject({ deleted: true, version: 2 });
    const res = await api('/api/sa/ops', { token: user, body: { opId: opId(), collection: 'core_people', recordId: id, op: 'restore', payload: { displayName: 'A2' }, baseVersion: 2 } });
    expect(res.status).toBe(200);
    expect(res.body.record).toMatchObject({ deleted: false, version: 3, displayName: 'A2' });
  });

  it('rejects invalid records with 400 and writes nothing', async () => {
    const id = rid();
    const r = await api('/api/sa/ops', { token: user, body: { opId: opId(), collection: 'core_people', recordId: id, op: 'create', payload: { displayName: '' } } });
    expect(r.status).toBe(400);
    const list = await api(`/api/collections/core_people/records?filter=${encodeURIComponent(`id="${id}"`)}`, { token: user });
    expect(list.body.totalItems).toBe(0);
  });

  it('requires auth', async () => {
    const r = await api('/api/sa/ops', { body: { opId: opId(), collection: 'core_people', recordId: rid(), op: 'create', payload: { displayName: 'x' } } });
    expect(r.status).toBe(401);
  });
});

describe('contacts subapp collections (SA-2026-007)', () => {
  const op = (collection: string, recordId: string, o: string, payload?: Record<string, unknown>, baseVersion?: number) =>
    api('/api/sa/ops', { token: user, body: { opId: opId(), collection, recordId, op: o, ...(payload ? { payload } : {}), ...(baseVersion ? { baseVersion } : {}) } });
  const core = async (id: string) => (await api(`/api/collections/core_people/records/${id}`, { token: user })).body;

  it('mirror each contact into core_people (same id), with phones and emails, through delete and restore', async () => {
    const id = rid();
    expect((await op('contacts_entities', id, 'create', { kind: 'person', title: 'Ava Torres', title_key: 'ava torres' })).status).toBe(200);
    expect((await op('contacts_people', id, 'create', { entity: id, display_name: 'Ava Torres' })).status).toBe(200);
    expect((await op('contacts_contact_points', rid(), 'create', { entity: id, channel: 'phone', value: '(555) 010-2030', value_norm: '+15550102030', is_primary: true, is_valid: true, source: 'vault:phone' })).status).toBe(200);
    expect((await op('contacts_contact_points', rid(), 'create', { entity: id, channel: 'email', value: 'ava@example.com', value_norm: 'ava@example.com', is_primary: true, is_valid: true, source: 'vault:email' })).status).toBe(200);

    let c = await core(id);
    expect(c).toMatchObject({ id, displayName: 'Ava Torres', owner: userId, deleted: false, sourceIds: { contacts: id } });
    expect(c.phones).toEqual([{ e164: '+15550102030', type: 'phone', label: null, primary: true }]);
    expect(c.emails).toEqual([{ address: 'ava@example.com', label: null, primary: true }]);
    const person = (await api(`/api/collections/contacts_people/records/${id}`, { token: user })).body;
    expect(person.core_person).toBe(id);

    const del = await op('contacts_people', id, 'delete', undefined, person.version);
    expect(del.status).toBe(200);
    expect((await core(id)).deleted).toBe(true);
    expect((await op('contacts_people', id, 'restore', undefined, del.body.record.version)).status).toBe(200);
    c = await core(id);
    expect(c.deleted).toBe(false);
    expect(c.phones).toHaveLength(1);
  });

  it('serve the reach-out and backlinks SQL views to the owner only', async () => {
    const id = rid();
    await op('contacts_entities', id, 'create', { kind: 'person', title: 'Ben Okafor', title_key: 'ben okafor' });
    await op('contacts_people', id, 'create', { entity: id, display_name: 'Ben Okafor', cadence_days: 30, last_touch: '2026-10-01' });
    const view = await api(`/api/collections/contacts_reach_out/records?filter=${encodeURIComponent(`entity="${id}"`)}`, { token: user });
    expect(view.body.items[0]).toMatchObject({ display_name: 'Ben Okafor', due_on: '2026-10-31' });
    const anon = await api('/api/collections/contacts_reach_out/records');
    expect(anon.body.totalItems ?? 0).toBe(0);
    const direct = await api('/api/collections/contacts_people/records', { token: user, body: { entity: id, display_name: 'x', owner: userId, version: 1 } });
    expect(direct.status).toBe(403);
  });
});

describe('contacts sending accounts (contacts_identities, ADR-007)', () => {
  it('sync through the ops route, owner-only, no direct writes; people remember a preferred account', async () => {
    const op = (collection: string, recordId: string, o: string, payload?: Record<string, unknown>) =>
      api('/api/sa/ops', { token: user, body: { opId: opId(), collection, recordId, op: o, ...(payload ? { payload } : {}) } });
    const acct = rid();
    expect((await op('contacts_identities', acct, 'create', { label: 'Baypath', kind: 'email', address: 'nick@baypath.example', opener: 'gmail_web' })).status).toBe(200);
    expect((await op('contacts_identities', rid(), 'create', { label: 'Bad', kind: 'email', address: 'x@y.example', opener: 'intent' })).status).toBe(400);
    // 0.4.1 opens the apps (D10 2026-11-29); the 0.4.0 web values stay valid.
    for (const o of ['gmail_app', 'outlook_app']) expect((await op('contacts_identities', rid(), 'create', { label: o, kind: 'email', address: `${o}@example.test`, opener: o })).status).toBe(200);
    const mine = await api(`/api/collections/contacts_identities/records/${acct}`, { token: user });
    expect(mine.body).toMatchObject({ label: 'Baypath', opener: 'gmail_web', version: 1 });
    expect((await api(`/api/collections/contacts_identities/records/${acct}`)).status).toBeGreaterThanOrEqual(400);
    expect((await api('/api/collections/contacts_identities/records', { token: user, body: { label: 'X', kind: 'email', address: 'a@b.c', opener: 'mailto' } })).status).toBeGreaterThanOrEqual(400);
    const pid = rid();
    await op('contacts_entities', pid, 'create', { kind: 'person', title: 'Pref Person', title_key: 'pref person' });
    expect((await op('contacts_people', pid, 'create', { entity: pid, display_name: 'Pref Person', preferred_identity: acct })).status).toBe(200);
  });
});

describe('contacts contexts and memberships (PRD SA-2026-007 §2.2)', () => {
  it('sync through ops, owner-only, network allow-list, memberships point at real contexts and people', async () => {
    const op = (collection: string, recordId: string, o: string, payload?: Record<string, unknown>) =>
      api('/api/sa/ops', { token: user, body: { opId: opId(), collection, recordId, op: o, ...(payload ? { payload } : {}) } });
    const ctx = rid();
    expect((await op('contacts_contexts', ctx, 'create', { name: 'USCD', network: 'work', guidance: 'Email from USCD', orgs: [] })).status).toBe(200);
    expect((await op('contacts_contexts', rid(), 'create', { name: 'Bad', network: 'friends' })).status).toBe(400);
    const pid = rid();
    await op('contacts_entities', pid, 'create', { kind: 'person', title: 'Mem Ber', title_key: 'mem ber' });
    expect((await op('contacts_memberships', rid(), 'create', { person: pid, context: ctx, primary: true })).status).toBe(200);
    expect((await op('contacts_memberships', rid(), 'create', { person: pid, context: 'aaaaaaaaaaaaaaa', primary: false })).status).toBe(400);
    expect((await api(`/api/collections/contacts_contexts/records/${ctx}`)).status).toBeGreaterThanOrEqual(400);
    expect((await api('/api/collections/contacts_memberships/records', { token: user, body: { person: pid, context: ctx } })).status).toBeGreaterThanOrEqual(400);
  });
});

describe('eatwell subapp collections (SA-2026-008)', () => {
  const op = (collection: string, recordId: string, o: string, payload?: Record<string, unknown>, baseVersion?: number) =>
    api('/api/sa/ops', { token: user, body: { opId: opId(), collection, recordId, op: o, ...(payload ? { payload } : {}), ...(baseVersion ? { baseVersion } : {}) } });

  it('take diary entries, weights, water and settings through ops, versioned and owner-only', async () => {
    const e = rid();
    const created = await op('eatwell_entries', e, 'create', { date: '2026-11-28', meal: 'breakfast', name: 'Banana', servings: 2, serving_label: '1 medium (118 g)', food_ref: 'b:banana', kcal: 210, protein_g: 2.6, carbs_g: 54 });
    expect(created.status).toBe(200);
    expect(created.body.record).toMatchObject({ id: e, version: 1, kcal: 210, meal: 'breakfast' });
    const updated = await op('eatwell_entries', e, 'update', { servings: 1, kcal: 105 }, 1);
    expect(updated.body.record).toMatchObject({ version: 2, kcal: 105 });
    expect((await op('eatwell_weights', rid(), 'create', { date: '2026-11-28', kg: 85.2 })).status).toBe(200);
    expect((await op('eatwell_water', rid(), 'create', { date: '2026-11-28', ml: 250 })).status).toBe(200);
    expect((await op('eatwell_settings', rid(), 'create', { units: 'imperial', rate_kg_week: -0.5, protein_pct: 30, carbs_pct: 40, fat_pct: 30, exercise_adds: true })).status).toBe(200);
    const direct = await api('/api/collections/eatwell_entries/records', { token: user, body: { date: '2026-11-28', meal: 'lunch', name: 'x', owner: userId, version: 1 } });
    expect(direct.status).toBe(403);
    const anon = await api('/api/collections/eatwell_entries/records');
    expect(anon.body.totalItems ?? 0).toBe(0);
  });

  it('take recipes, plan items and groceries (R3) through ops', async () => {
    const r = rid();
    const recipe = await op('eatwell_recipes', r, 'create', { name: 'Stir-fry', yield_servings: 4, ingredients: [{ qty: 2, unit: 'cup', name: 'rice' }], kcal: 520 });
    expect(recipe.status).toBe(200);
    expect(recipe.body.record.ingredients).toEqual([{ qty: 2, unit: 'cup', name: 'rice' }]);
    expect((await op('eatwell_plan', rid(), 'create', { date: '2026-11-30', meal: 'dinner', name: 'Stir-fry', recipe_id: r, servings: 2, kcal: 520 })).status).toBe(200);
    const g = rid();
    expect((await op('eatwell_groceries', g, 'create', { name: 'rice', qty: 1, unit: 'cup', aisle: 'Pantry', checked: false, source: 'plan:2026-11-30' })).status).toBe(200);
    expect((await op('eatwell_groceries', g, 'update', { checked: true }, 1)).body.record).toMatchObject({ checked: true, version: 2 });
    expect((await op('eatwell_groceries', rid(), 'create', { name: 'x', aisle: 'Garden' })).status).toBe(400);
    expect((await op('eatwell_plan', rid(), 'create', { date: '2026-11-30', meal: 'second breakfast', name: 'x' })).status).toBe(400);
  });

  it('settings take meal reminder times (R2) and reject bad ones', async () => {
    const id = rid();
    const ok = await op('eatwell_settings', id, 'create', { remind_meals: true, remind_breakfast: '07:30', remind_lunch: '', remind_dinner: '19:00' });
    expect(ok.status).toBe(200);
    expect(ok.body.record).toMatchObject({ remind_meals: true, remind_breakfast: '07:30', remind_lunch: '' });
    expect((await op('eatwell_settings', rid(), 'create', { remind_dinner: '7pm' })).status).toBe(400);
  });

  it('take gut check-ins (R2 slice 3), including a 0 score, and the avoid list', async () => {
    const id = rid();
    const ok = await op('eatwell_symptoms', id, 'create', { date: '2026-12-01', at: '2026-12-01T09:00:00.000Z', overall: 0, scores: { bloating: 7 }, bristol: 4, notes: 'fine' });
    expect(ok.status).toBe(200);
    expect(ok.body.record).toMatchObject({ overall: 0, scores: { bloating: 7 }, bristol: 4 });
    expect((await op('eatwell_symptoms', id, 'update', { bristol: null }, 1)).body.record).toMatchObject({ bristol: 0, version: 2 });
    expect((await op('eatwell_symptoms', rid(), 'create', { date: '2026-12-01', at: 'x', overall: 11 })).status).toBe(400);
    expect((await op('eatwell_symptoms', rid(), 'create', { date: '2026-12-01', at: 'x', overall: 2, bristol: 9 })).status).toBe(400);
    const s = await op('eatwell_settings', rid(), 'create', { avoid: ['dairy', 'onion'] });
    expect(s.body.record.avoid).toEqual(['dairy', 'onion']);
  });

  it('reject malformed diary records', async () => {
    expect((await op('eatwell_entries', rid(), 'create', { date: '28/11/2026', meal: 'breakfast', name: 'Bad date' })).status).toBe(400);
    expect((await op('eatwell_entries', rid(), 'create', { date: '2026-11-28', meal: 'brunch', name: 'Bad meal' })).status).toBe(400);
    expect((await op('eatwell_weights', rid(), 'create', { date: '2026-11-28', kg: 5000 })).status).toBe(400);
  });
});

describe('packaged-food lookup (ADR-017)', () => {
  const product = { barcode: '0818290011565', name: 'Greek Yogurt, Strawberry', brand: 'Chobani', per100: { kcal: 80, protein_g: 7.3, carbs_g: 10, fat_g: 1.3 }, serving: { label: '1 container (150 g)', grams: 150 }, ingredients: ['Cultured Nonfat Milk'] };
  const seed = async (key: string, data: unknown) => {
    const r = await api('/api/collections/food_cache/records', { token: su, body: { key, data: JSON.stringify(data), fetched: new Date().toISOString().replace('T', ' ') } });
    expect(r.status).toBe(200);
  };

  it('needs a signed-in owner and validates input before any outbound call', async () => {
    expect((await api('/api/sa/food/barcode/0818290011565')).status).toBe(401);
    expect((await api('/api/sa/food/barcode/12ab', { token: user })).status).toBe(400);
    expect((await api(`/api/sa/food/search?q=${encodeURIComponent('a')}`, { token: user })).status).toBe(400);
  });

  it('answers from the cache (hits, misses and searches)', async () => {
    await seed('b:0818290011565', product);
    await seed('b:00000000', null);
    await seed('q:chobani greek', [product]);
    const hit = await api('/api/sa/food/barcode/0818290011565', { token: user });
    expect(hit.status).toBe(200);
    expect(hit.body).toMatchObject({ cached: true, product: { name: 'Greek Yogurt, Strawberry', per100: { kcal: 80 } } });
    expect((await api('/api/sa/food/barcode/00000000', { token: user })).status).toBe(404);
    const s = await api(`/api/sa/food/search?q=${encodeURIComponent('  Chobani  GREEK ')}`, { token: user });
    expect(s.body).toMatchObject({ cached: true, products: [{ barcode: '0818290011565' }] });
  });

  it('keeps the cache server-only', async () => {
    expect((await api('/api/collections/food_cache/records', { token: user })).status).toBeGreaterThanOrEqual(400);
  });
});

describe('access rules', () => {
  it('synced collections cannot be written directly by clients', async () => {
    const r = await api('/api/collections/core_people/records', { token: user, body: { displayName: 'Direct', owner: userId, version: 1 } });
    expect(r.status).toBe(403);
  });

  it('integration secrets are never readable by clients', async () => {
    const c = await api('/api/collections/core_integrations/records', { token: su, body: { kind: 'anthropic', baseUrl: 'https://api.example.test', secret: 'sk-test-secret' } });
    expect(c.status).toBe(200);
    // Superusers (admin UI on the mini PC) may see hidden fields; the phone only ever holds the owner's token.
    const list = await api('/api/collections/core_integrations/records', { token: user });
    expect(list.status).toBe(403);
    const view = await api(`/api/collections/core_integrations/records/${c.body.id}`, { token: user });
    expect(view.status).toBeGreaterThanOrEqual(403);
    expect(JSON.stringify([list.body, view.body])).not.toContain('sk-test-secret');
  });
});

describe('published subapps (ADR-009)', () => {
  // Must be the inbox of the server under test: <hooksDir>/../subapps_inbox (server/subapps_inbox in the
  // Linux job; the Windows job sets SUPRA_SUBAPPS_INBOX to the installed copy's inbox).
  const inbox = `${process.env.SUPRA_SUBAPPS_INBOX ?? fileURLToPath(new URL('../../subapps_inbox', import.meta.url))}/`;
  const id = `itest${Date.now().toString(36)}`.slice(0, 20);
  const m = (version: string) => ({ id, name: 'Itest', version, sdk: '>=1.0 <2.0', entry: 'index.html', formFactors: ['phone'], scopes: { required: [], optional: [] }, collections: [], events: { emits: [], listens: [] }, deepLinks: [], intents: [], car: null, background: { tasks: [] } });
  const put = (version: string, opts: { sha?: string; manifestId?: string } = {}) => {
    const zip = zipSync({ 'app.json': new TextEncoder().encode(JSON.stringify(m(version))), 'index.html': new TextEncoder().encode(`<p>${version}</p>`) });
    const sha = createHash('sha256').update(zip).digest('hex');
    const dir = `${inbox}${id}`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/${id}-${version}.zip`, zip);
    writeFileSync(`${dir}/${id}-${version}.zip.sha256`, `${opts.sha ?? sha}  ${id}-${version}.zip\n`);
    writeFileSync(`${dir}/${id}-${version}.json`, JSON.stringify({ ...m(version), id: opts.manifestId ?? id }));
    return { zip, sha };
  };

  it('imports new bundles from the inbox once, refuses bad ones, and serves zips only with a file token', async () => {
    const good = put('1.0.0');
    put('1.0.1', { manifestId: 'someoneelse' });
    put('not-a-version');
    try {
      const denied = await api('/api/sa/subapps/import', { method: 'POST', token: user });
      expect(denied.status).toBeGreaterThanOrEqual(401); // owner token is not a superuser
      const r = await api('/api/sa/subapps/import', { method: 'POST', token: su });
      expect(r.status).toBe(200);
      // Other bundles may share the inbox (the Windows job syncs published/ first); check only ours.
      expect(r.body.imported.filter((x: string) => x.startsWith(`${id}@`))).toEqual([`${id}@1.0.0`]);
      expect(r.body.errors.filter((e: { path: string }) => e.path.startsWith(`${id}/`)).map((e: { reason: string }) => e.reason).sort()).toEqual(['manifest id/version/entry do not match the file name', 'version not-a-version is not semantic (1.2.3)']);
      const again = await api('/api/sa/subapps/import', { method: 'POST', token: su });
      expect(again.body.imported.filter((x: string) => x.startsWith(`${id}@`))).toEqual([]);

      const list = await api(`/api/collections/subapps/records?filter=${encodeURIComponent(`appId = "${id}"`)}`, { token: user });
      expect(list.status).toBe(200);
      expect(list.body.items).toHaveLength(1);
      const rec = list.body.items[0];
      expect(rec).toMatchObject({ appId: id, version: '1.0.0', sha256: good.sha, channel: 'stable' });
      const anon = await api(`/api/collections/subapps/records?filter=${encodeURIComponent(`appId = "${id}"`)}`);
      expect(anon.body.items ?? []).toHaveLength(0);

      const fileUrl = `${PB}/api/files/subapps/${rec.id}/${rec.bundle}`;
      expect((await fetch(fileUrl)).status).toBe(404); // protected field: no token, no file
      const tok = await api('/api/files/token', { method: 'POST', token: user });
      const dl = await fetch(`${fileUrl}?token=${tok.body.token}`);
      expect(dl.status).toBe(200);
      expect(createHash('sha256').update(new Uint8Array(await dl.arrayBuffer())).digest('hex')).toBe(good.sha);

      const write = await api('/api/collections/subapps/records', { token: user, body: { appId: id, version: '9.9.9' } });
      expect(write.status).toBeGreaterThanOrEqual(400); // clients cannot publish
    } finally {
      rmSync(`${inbox}${id}`, { recursive: true, force: true });
    }
  });
});

describe('files.upload route (SA-2026-004 S4, D4)', () => {
  const upload = (form: FormData, token?: string) => fetch(`${PB}/api/sa/files`, { method: 'POST', headers: token ? { authorization: token } : {}, body: form }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
  const form = (fields: Record<string, string>, file?: { name: string; data: string; type: string }) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.append(k, v);
    if (file) f.append('file', new Blob([file.data], { type: file.type }), file.name);
    return f;
  };

  it('stores an owner file with the app id stamped by the shell, readable with a file token', async () => {
    const r = await upload(form({ app: 'eatwell', name: 'plate.txt', mime: 'text/plain', tags: '["meal"]' }, { name: 'plate.txt', data: 'chicken and rice', type: 'text/plain' }), user);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: 'plate.txt', mime: 'text/plain', size: 16 });
    const rec = await api(`/api/collections/core_files/records/${r.body.id}`, { token: user });
    expect(rec.body).toMatchObject({ name: 'plate.txt', sourceApp: 'eatwell', owner: userId, version: 1, deleted: false, tags: ['meal'] });
    const tok = await api('/api/files/token', { method: 'POST', token: user });
    const file = await fetch(`${PB}/api/files/core_files/${r.body.id}/${rec.body.file}?token=${tok.body.token}`);
    expect(await file.text()).toBe('chicken and rice');
    // Protected: no token, no file.
    expect((await fetch(`${PB}/api/files/core_files/${r.body.id}/${rec.body.file}`)).status).toBeGreaterThanOrEqual(400);
  });

  it('refuses anonymous callers, bad app ids, bad tags and missing files', async () => {
    const f = { name: 'x.txt', data: 'x', type: 'text/plain' };
    expect((await upload(form({ app: 'eatwell' }, f))).status).toBeGreaterThanOrEqual(401);
    expect((await upload(form({ app: 'Bad App' }, f), user)).status).toBe(400);
    expect((await upload(form({ app: 'eatwell', tags: 'not json' }, f), user)).status).toBe(400);
    expect((await upload(form({ app: 'eatwell' }), user)).status).toBe(400);
  });
});

describe('log touch route (ADR-012 #3, T-50)', () => {
  const op = (collection: string, recordId: string, o: string, payload?: Record<string, unknown>) =>
    api('/api/sa/ops', { token: user, body: { opId: opId(), collection, recordId, op: o, ...(payload ? { payload } : {}) } });
  const touch = (body: Record<string, unknown>, token: string | undefined = user) => api('/api/sa/contacts/touch', { method: 'POST', token, body });

  it('logs an interaction, moves last_touch, clears the reach-out, and is idempotent per opId', async () => {
    const id = rid();
    await op('contacts_entities', id, 'create', { kind: 'person', title: 'Mia Lund', title_key: 'mia lund' });
    await op('contacts_people', id, 'create', { entity: id, display_name: 'Mia Lund', preferred_channel: 'WhatsApp', cadence_days: 30 });
    const key = `contacts:reach_out:${id}`;
    const before = await api(`/api/collections/core_agenda/records?filter=${encodeURIComponent(`source_key="${key}"`)}`, { token: user });
    expect(before.body.items[0]).toMatchObject({ deleted: false, notes: 'No touch logged yet' });
    const core = await api(`/api/collections/core_people/records/${id}`, { token: user });
    expect(core.body).toMatchObject({ displayName: 'Mia Lund', preferredChannel: 'WhatsApp' });

    const o = `op_${rid()}`;
    const r = await touch({ opId: o, person: id, kind: 'Call', note: 'Caught up' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ duplicate: false });
    const again = await touch({ opId: o, person: id, kind: 'Call' });
    expect(again.body).toEqual({ id: r.body.id, duplicate: true });

    const ints = await api(`/api/collections/contacts_interactions/records?filter=${encodeURIComponent(`entity="${id}"`)}`, { token: user });
    expect(ints.body.items).toHaveLength(1);
    expect(ints.body.items[0]).toMatchObject({ kind: 'Call', summary: 'Caught up', source: 'supra-today', owner: userId, version: 1 });
    const person = await api(`/api/collections/contacts_people/records/${id}`, { token: user });
    expect(person.body.last_touch).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const after = await api(`/api/collections/core_agenda/records?filter=${encodeURIComponent(`source_key="${key}"`)}`, { token: user });
    // Touched today with a 30-day cadence: due in a month, so no longer overdue.
    expect(after.body.items[0].notes).toBe('');
    expect(after.body.items[0].start > person.body.last_touch).toBe(true);
  });

  it("refuses anonymous callers, bad input and other owners' contacts", async () => {
    expect((await touch({ opId: 'op_12345678', person: 'aaaaaaaaaaaaaaa', kind: 'Call' }, undefined)).status).toBeGreaterThanOrEqual(401);
    expect((await touch({ opId: 'op_12345678', person: 'aaaaaaaaaaaaaaa', kind: 'Hug' })).status).toBe(400);
    expect((await touch({ opId: 'op_12345678', person: 'aaaaaaaaaaaaaaa', kind: 'Call' })).status).toBe(404);
  });
});

describe('news digest (ADR-014, Refresh R2 S3)', () => {
  it('keeps sources owner-only and adds the starter list once', async () => {
    const r = await api('/api/sa/digest/starters', { method: 'POST', token: user });
    expect(r.status).toBe(200);
    try {
      expect(r.body).toEqual({ added: 5 });
      expect((await api('/api/sa/digest/starters', { method: 'POST', token: user })).status).toBe(409);
      const list = await api('/api/collections/digest_sources/records?sort=sort', { token: user });
      expect(list.body.items.map((x: { name: string; status: string }) => [x.name, x.status])).toEqual([
        ['Milford Daily News', 'pending'],
        ['Milford Free Press', 'pending'],
        ['Milford TV', 'pending'],
        ['Local Raydio', 'pending'],
        ['Town of Milford News', 'pending'],
      ]);
      // Someone else's owner id is refused; anonymous callers see nothing.
      expect((await api('/api/collections/digest_sources/records', { token: user, body: { owner: 'aaaaaaaaaaaaaaa', name: 'x', kind: 'feed', input: 'https://x.example/' } })).status).toBeGreaterThanOrEqual(400);
      expect((await api('/api/collections/digest_sources/records')).body?.items ?? []).toHaveLength(0);
      expect((await api('/api/sa/digest/refresh', { method: 'POST' })).status).toBeGreaterThanOrEqual(401);
    } finally {
      // Always remove the starters so later tests never reach the real sites from CI, even if an assertion failed.
      const left = await api('/api/collections/digest_sources/records', { token: user });
      for (const x of (left.body?.items ?? []) as { id: string }[]) expect((await api(`/api/collections/digest_sources/records/${x.id}`, { method: 'DELETE', token: user })).status).toBe(204);
    }
  });

  it('a refresh records a failing source and publishes "No new local news"; a second refresh within a minute is refused', async () => {
    const src = await api('/api/collections/digest_sources/records', { token: user, body: { owner: userId, name: 'Nowhere', kind: 'feed', input: 'https://feeds.invalid/rss', status: 'pending' } });
    expect(src.status).toBe(200);
    // Q-8 / T-55 (2026-12-06): addresses that point at the mini PC, the LAN or the tailnet are refused
    // by the real hooks before any request, whether typed as the input or stored as the feed address.
    const hostileInputs = ['https://2130706433/rss', 'https://127.0.0.1.nip.io/rss', 'https://minipc.tail1234.ts.net/rss'];
    const hostile: string[] = [];
    for (const input of hostileInputs) {
      const h = await api('/api/collections/digest_sources/records', { token: user, body: { owner: userId, name: 'Hostile', kind: 'feed', input, status: 'pending' } });
      expect(h.status).toBe(200);
      hostile.push(h.body.id);
    }
    const stored = await api('/api/collections/digest_sources/records', { token: user, body: { owner: userId, name: 'Stored', kind: 'feed', input: 'https://feeds.example.com/rss', feed_url: 'https://127.0.0.1/api/health', status: 'pending' } });
    expect(stored.status).toBe(200);
    const r = await api('/api/sa/digest/refresh', { method: 'POST', token: user });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ sources: 5, working: 0 });
    const after = await api(`/api/collections/digest_sources/records/${src.body.id}`, { token: user });
    expect(after.body).toMatchObject({ status: 'failing', items: 0 });
    expect(after.body.last_error).not.toBe('');
    for (const id of hostile) {
      const h = await api(`/api/collections/digest_sources/records/${id}`, { token: user });
      expect(h.body).toMatchObject({ status: 'no_feed', items: 0, last_error: 'Only public https addresses' });
    }
    const st = await api(`/api/collections/digest_sources/records/${stored.body.id}`, { token: user });
    expect(st.body).toMatchObject({ status: 'failing', items: 0 });
    expect(st.body.last_error).toContain('blocked url: IP address');
    const g = await api(`/api/collections/core_glances/records?filter=${encodeURIComponent('app_id="news"')}`, { token: user });
    expect(g.body.items).toEqual([expect.objectContaining({ key: 'news_none', title: 'Local news', detail: 'No new local news', deleted: false })]);
    expect((await api('/api/sa/digest/refresh', { method: 'POST', token: user })).status).toBe(429);
  });
});

describe('server push through ntfy (ADR-015, SA-2026-004 S3)', () => {
  it('gives each device a hidden secret topic and the owner a subscription address', async () => {
    const rec = await api(`/api/collections/core_devices/records/${deviceId}`, { token: user });
    expect(rec.status).toBe(200);
    expect(rec.body).not.toHaveProperty('ntfy_topic'); // hidden from the normal API
    const sub = await api(`/api/sa/notify/subscription?device=${deviceId}`, { token: user });
    expect(sub.status).toBe(200);
    expect(sub.body.topic).toMatch(/^supra-[a-z0-9]{24}$/);
    // CI sets no public ntfy URL, so there is nothing to subscribe to yet.
    expect(sub.body).toMatchObject({ url: null, configured: false });
    const again = await api(`/api/sa/notify/subscription?device=${deviceId}`, { token: user });
    expect(again.body.topic).toBe(sub.body.topic);
  });

  it('refuses other people and anonymous callers', async () => {
    expect((await api(`/api/sa/notify/subscription?device=${deviceId}`)).status).toBeGreaterThanOrEqual(401);
    expect((await api('/api/sa/notify/subscription?device=aaaaaaaaaaaaaaa', { token: user })).status).toBe(404);
    expect((await api('/api/sa/notify/test', { method: 'POST' })).status).toBeGreaterThanOrEqual(401);
  });

  it('a test push reports per-device results without failing when ntfy is not running', async () => {
    const r = await api('/api/sa/notify/test', { method: 'POST', token: user });
    expect(r.status).toBe(200);
    expect(r.body.devices).toBeGreaterThanOrEqual(1);
    expect(r.body.sent).toBe(0); // no ntfy server in CI
  });
});

describe('Today projections (SA-2026-009, ADR-011)', () => {
  const op = (collection: string, recordId: string, o: string, payload?: Record<string, unknown>, baseVersion?: number) =>
    api('/api/sa/ops', { token: user, body: { opId: opId(), collection, recordId, op: o, ...(payload ? { payload } : {}), ...(baseVersion ? { baseVersion } : {}) } });
  const agenda = async (key: string) =>
    (await api(`/api/collections/core_agenda/records?filter=${encodeURIComponent(`source_key="${key}"`)}`, { token: user })).body.items as Record<string, unknown>[];

  it('projects a contact key date and a reach-out due date into core_agenda', async () => {
    const id = rid();
    await op('contacts_entities', id, 'create', { kind: 'person', title: 'Cleo Park', title_key: 'cleo park' });
    await op('contacts_people', id, 'create', { entity: id, display_name: 'Cleo Park', next_touch: '2030-01-15' });
    const kd = rid();
    expect((await op('contacts_key_dates', kd, 'create', { entity: id, kind: 'birthday', month: 6, day: 1, recurring: true, source: 'test' })).status).toBe(200);

    const [birthday] = await agenda(`contacts:key_date:${kd}`);
    expect(birthday).toMatchObject({ kind: 'date', title: 'Birthday: Cleo Park', all_day: true, source_app: 'contacts', person: id, deleted: false, version: 1 });
    const [reach] = await agenda(`contacts:reach_out:${id}`);
    expect(reach).toMatchObject({ kind: 'task', title: 'Reach out to Cleo Park', start: '2030-01-15', person: id });
  });

  it('a touch logged in the app clears a pending next touch; vault history does not; "Off" removes the reach-out', async () => {
    const live = async (key: string) => (await agenda(key)).filter((r) => !r.deleted);
    const person = async (id: string) => (await api(`/api/collections/contacts_people/records/${id}`, { token: user })).body as Record<string, unknown>;
    const id = rid();
    await op('contacts_entities', id, 'create', { kind: 'person', title: 'Rae Soon', title_key: 'rae soon' });
    await op('contacts_people', id, 'create', { entity: id, display_name: 'Rae Soon', next_touch: '2030-03-04', cadence_days: 30 });
    expect(await live(`contacts:reach_out:${id}`)).toMatchObject([{ start: '2030-03-04' }]);
    // History pushed from the vault keeps the scheduled next touch.
    await op('contacts_interactions', rid(), 'create', { entity: id, occurred_on: '2029-01-02', kind: 'Call', source: 'vault:interaction_log' });
    expect((await person(id)).next_touch).toBe('2030-03-04');
    // A touch logged now fulfils it: due moves to the touch + cadence.
    await op('contacts_interactions', rid(), 'create', { entity: id, occurred_on: '2030-02-01', kind: 'Call', source: 'contacts-app' });
    expect((await person(id)).next_touch).toBe('');
    expect(await live(`contacts:reach_out:${id}`)).toMatchObject([{ start: '2030-03-03' }]);
    // "Off" removes it, and a never-touched contact set to Off is not queued either.
    const p = await person(id);
    await op('contacts_people', id, 'update', { no_reach_out: true, cadence_days: 0 }, Number(p.version));
    expect(await live(`contacts:reach_out:${id}`)).toEqual([]);
    const id2 = rid();
    await op('contacts_entities', id2, 'create', { kind: 'person', title: 'Ola Off', title_key: 'ola off' });
    await op('contacts_people', id2, 'create', { entity: id2, display_name: 'Ola Off', no_reach_out: true });
    expect(await live(`contacts:reach_out:${id2}`)).toEqual([]);
  });

  it('reach-out dates are not projected again as dated items', async () => {
    const id = rid();
    await op('contacts_entities', id, 'create', { kind: 'person', title: 'Dee Dupe', title_key: 'dee dupe' });
    await op('contacts_people', id, 'create', { entity: id, display_name: 'Dee Dupe', next_touch: '2030-04-05' });
    const kd = rid();
    await op('contacts_key_dates', kd, 'create', { entity: id, kind: 'next_touch', year: 2030, month: 4, day: 5, recurring: false, source: 'vault:next_touch' });
    expect((await agenda(`contacts:key_date:${kd}`)).filter((r) => !r.deleted)).toEqual([]);
  });

  it('projects EatWell intake into a daily core_glances card', async () => {
    const date = '2030-02-03';
    await op('eatwell_entries', rid(), 'create', { date, meal: 'breakfast', name: 'Oats', kcal: 300 });
    await op('eatwell_water', rid(), 'create', { date, ml: 500 });
    const res = await api(`/api/collections/core_glances/records?filter=${encodeURIComponent(`app_id="eatwell" && date="${date}"`)}`, { token: user });
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ key: 'intake', value: 300, unit: 'kcal', detail: '500 ml water' });
  });

  it('projects a contact with no logged touch as overdue from today, and keeps that day (ADR-012 #8)', async () => {
    const id = rid();
    await op('contacts_entities', id, 'create', { kind: 'person', title: 'Nia Brooks', title_key: 'nia brooks' });
    await op('contacts_people', id, 'create', { entity: id, display_name: 'Nia Brooks' });
    const [first] = await agenda(`contacts:reach_out:${id}`);
    expect(first).toMatchObject({ kind: 'task', title: 'Reach out to Nia Brooks', notes: 'No touch logged yet', all_day: true });
    expect(String(first!.start)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // A rebuild does not restart the clock.
    expect((await api('/api/sa/agenda/rebuild', { method: 'POST', token: su })).status).toBe(200);
    const [again] = await agenda(`contacts:reach_out:${id}`);
    expect(again).toMatchObject({ id: first!.id, start: first!.start });
  });

  it('rebuild restores projections for data that predates Today (superuser only)', async () => {
    const id = rid();
    await op('contacts_entities', id, 'create', { kind: 'person', title: 'Dev Rao', title_key: 'dev rao' });
    await op('contacts_people', id, 'create', { entity: id, display_name: 'Dev Rao', next_touch: '2030-04-02' });
    const [reach] = await agenda(`contacts:reach_out:${id}`);
    expect(reach).toBeTruthy();
    // Simulate pre-existing data: remove the projection behind the hooks' back.
    expect((await api(`/api/collections/core_agenda/records/${reach!.id}`, { method: 'DELETE', token: su })).status).toBe(204);
    expect(await agenda(`contacts:reach_out:${id}`)).toHaveLength(0);

    expect((await api('/api/sa/agenda/rebuild', { method: 'POST', token: user })).status).toBeGreaterThanOrEqual(401);
    const r = await api('/api/sa/agenda/rebuild', { method: 'POST', token: su });
    expect(r.status).toBe(200);
    expect(r.body.people).toBeGreaterThanOrEqual(1);
    const [again] = await agenda(`contacts:reach_out:${id}`);
    expect(again).toMatchObject({ id: reach!.id, title: 'Reach out to Dev Rao', start: '2030-04-02', deleted: false });
  });

  it('core_agenda accepts items from apps through ops and rejects malformed times', async () => {
    const ok = await op('core_agenda', rid(), 'create', { kind: 'focus', title: 'Deep work', start: '2030-03-01T09:00', end: '2030-03-01T10:30', source_app: 'shell', status: 'open' });
    expect(ok.status).toBe(200);
    const bad = await op('core_agenda', rid(), 'create', { kind: 'event', title: 'x', start: 'tomorrow', source_app: 'shell' });
    expect(bad.status).toBe(400);
  });
});

describe('weather collections (SA-2026-011)', () => {
  it('take the place through ops (rounded by the phone) and refuse direct writes to server-derived records', async () => {
    const id = rid();
    const r = await api('/api/sa/ops', { token: user, body: { opId: opId(), collection: 'weather_places', recordId: id, op: 'create', payload: { name: 'Current location', lat: 42.14, lon: -71.52, current: true, source: 'gps', located_at: new Date().toISOString() } } });
    expect(r.status).toBe(200);
    expect(r.body.record).toMatchObject({ id, version: 1, lat: 42.14 });
    for (const c of ['weather_snapshots', 'weather_alerts', 'weather_briefs', 'core_forecast']) {
      const direct = await api(`/api/collections/${c}/records`, { token: user, body: { owner: userId, version: 1 } });
      expect(direct.status).toBe(403);
    }
    const bad = await api('/api/sa/ops', { token: user, body: { opId: opId(), collection: 'weather_settings', recordId: rid(), op: 'create', payload: { brief_time: '25:00' } } });
    expect(bad.status).toBe(400);
  });
});

describe('uat collections (SA-2026-013 Test checklist)', () => {
  const post = (token: string, collection: string, recordId: string, op: string, payload: Record<string, unknown>, baseVersion?: number) => api('/api/sa/ops', { token, body: { opId: opId(), collection, recordId, op, payload, ...(baseVersion ? { baseVersion } : {}) } });

  it('take runs and results through ops, versioned, owner-only, with no direct writes', async () => {
    const run = rid();
    const r = await post(user, 'uat_runs', run, 'create', { checklist: 'p2-1', build: 'P2-1 S1 debug APK', started_at: new Date().toISOString() });
    expect(r.status).toBe(200);
    expect(r.body.record).toMatchObject({ id: run, version: 1, checklist: 'p2-1' });
    const id = rid();
    const res = await post(user, 'uat_results', id, 'create', { run, checklist: 'p2-1', item: 'N-1', result: '', values: {}, note: '', shots: {}, at: new Date().toISOString() });
    expect(res.status).toBe(200);
    expect(res.body.record).toMatchObject({ id, version: 1, item: 'N-1', result: '' });
    const done = await post(user, 'uat_results', id, 'update', { result: 'pass', values: { ready: [412, null, 405] }, note: 'fine', shots: { main: { taken: true, label: 'run 3' } } }, 1);
    expect(done.status).toBe(200);
    expect(done.body.record).toMatchObject({ version: 2, result: 'pass', values: { ready: [412, null, 405] }, shots: { main: { taken: true, label: 'run 3' } } });
    expect((await post(user, 'uat_results', rid(), 'create', { run, checklist: 'p2-1', item: 'N-2', result: 'maybe' })).status).toBe(400);
    expect((await post(user, 'uat_results', rid(), 'create', { run: 'not-a-run', checklist: 'p2-1', item: 'N-2' })).status).toBe(400);
    expect((await post(user, 'uat_runs', rid(), 'create', { checklist: 'P2 1!' })).status).toBe(400);
    for (const c of ['uat_runs', 'uat_results']) {
      expect((await api(`/api/collections/${c}/records`, { token: user, body: { owner: userId, version: 1, checklist: 'p2-1', run, item: 'x' } })).status).toBe(403);
    }
    // Another user sees nothing.
    const email = `uat-other-${Date.now()}@example.test`;
    await api('/api/collections/users/records', { token: su, body: { email, password: 'other-password-123', passwordConfirm: 'other-password-123', name: 'Other' } });
    const other = (await api('/api/collections/users/auth-with-password', { body: { identity: email, password: 'other-password-123' } })).body.token;
    expect((await api('/api/collections/uat_results/records', { token: other })).body.items).toEqual([]);
    expect((await api(`/api/collections/uat_runs/records/${run}`, { token: other })).status).toBe(404);
    expect((await api(`/api/collections/uat_results/records/${id}`, { token: user })).status).toBe(200);
  });
});

describe('owner view: inbox and log export (SA-2026-005 S2)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  let other = '';
  let otherId = '';
  let otherDevice = '';
  const pbDate = (ms: number) => new Date(ms).toISOString().replace('T', ' ');
  const post = (token: string, body: Record<string, unknown>, headers: Record<string, string> = {}) => api('/api/sa/ops', { token, body, headers });
  const uploadDiag = (token: string, owner: string, device: string, zip: Uint8Array = zipSync({ 'logs.jsonl': new TextEncoder().encode('{"msg":"x"}\n') })) => {
    const form = new FormData();
    form.append('owner', owner);
    form.append('device', device);
    form.append('summary', 'Supra 0.1.0 · bridge 1.5 · Android 16');
    form.append('file', new Blob([zip], { type: 'application/zip' }), 'supra-diagnostics.zip');
    return fetch(`${PB}/api/collections/diagnostics/records`, { method: 'POST', headers: { authorization: token }, body: form }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
  };

  beforeAll(async () => {
    const email = `other-${Date.now()}@example.test`;
    await api('/api/collections/users/records', { token: su, body: { email, password: 'other-password-123', passwordConfirm: 'other-password-123', name: 'Other' } });
    const o = await api('/api/collections/users/auth-with-password', { body: { identity: email, password: 'other-password-123' } });
    other = o.body.token;
    otherId = o.body.record.id;
    const d = await api('/api/collections/core_devices/records', { token: other, body: { name: 'Other phone', kind: 'phone', formFactor: 'phone', owner: otherId } });
    otherDevice = d.body.id;
  });

  it('M5-24 core_notifications takes inbox rows from the shell through ops, with at and channel; a bad channel is refused', async () => {
    const id = rid();
    const at = new Date(Date.now() - 60_000).toISOString();
    const r = await post(user, { opId: opId(), collection: 'core_notifications', recordId: id, op: 'create', payload: { appId: 'eatwell', title: 'EatWell: Log lunch', body: 'Chicken salad again?', deepLink: 'superapp://eatwell/log', at, channel: 'nudges', readAt: '', targetDevice: deviceId } }, { 'x-superapp-device': deviceId });
    expect(r.status).toBe(200);
    expect(r.body.record).toMatchObject({ id, version: 1, appId: 'eatwell', channel: 'nudges', at: pbDate(Date.parse(at)), readAt: '' });
    const read = await post(user, { opId: opId(), collection: 'core_notifications', recordId: id, op: 'update', baseVersion: 1, payload: { readAt: new Date().toISOString() } });
    expect(read.status).toBe(200);
    expect(read.body.record.readAt).not.toBe('');
    const repost = await post(user, { opId: opId(), collection: 'core_notifications', recordId: id, op: 'update', baseVersion: 2, payload: { title: 'EatWell: Still no lunch', readAt: '' } });
    expect(repost.body.record).toMatchObject({ version: 3, readAt: '', title: 'EatWell: Still no lunch' });
    const bad = await post(user, { opId: opId(), collection: 'core_notifications', recordId: rid(), op: 'create', payload: { appId: 'eatwell', title: 'x', channel: 'shouty' } });
    expect(bad.status).toBe(400);
    const direct = await api('/api/collections/core_notifications/records', { token: user, body: { appId: 'eatwell', title: 'x', owner: userId, version: 1 } });
    expect(direct.status).toBe(403);
  });

  it('M5-27 core_notifications owner-only: another user cannot list or read the rows', async () => {
    const id = rid();
    await post(user, { opId: opId(), collection: 'core_notifications', recordId: id, op: 'create', payload: { appId: 'eatwell', title: 'EatWell: private', at: new Date().toISOString(), channel: 'nudges' } });
    const mine = await api(`/api/collections/core_notifications/records/${id}`, { token: user });
    expect(mine.status).toBe(200);
    const list = await api('/api/collections/core_notifications/records', { token: other });
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual([]);
    expect((await api(`/api/collections/core_notifications/records/${id}`, { token: other })).status).toBe(404);
    expect((await api(`/api/collections/core_notifications/records/${id}`)).status).toBe(404);
    // Ops cannot touch another owner's row either.
    const hijack = await post(other, { opId: opId(), collection: 'core_notifications', recordId: id, op: 'update', baseVersion: 1, payload: { title: 'x' } });
    expect(hijack.status).toBeGreaterThanOrEqual(400);
  });

  it('M5-28 diagnostics create by owner: one record with device, zip and summary; no update', async () => {
    const r = await uploadDiag(user, userId, deviceId);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ owner: userId, device: deviceId, summary: 'Supra 0.1.0 · bridge 1.5 · Android 16' });
    expect(r.body.file).toMatch(/\.zip$/);
    expect((await fetch(`${PB}/api/files/diagnostics/${r.body.id}/${r.body.file}`)).status).toBe(404); // protected
    const tok = await api('/api/files/token', { method: 'POST', token: user });
    expect((await fetch(`${PB}/api/files/diagnostics/${r.body.id}/${r.body.file}?token=${tok.body.token}`)).status).toBe(200);
    const upd = await api(`/api/collections/diagnostics/records/${r.body.id}`, { method: 'PATCH', token: user, body: { summary: 'changed' } });
    expect(upd.status).toBeGreaterThanOrEqual(400);
    const forged = await uploadDiag(user, otherId, deviceId);
    expect(forged.status).toBeGreaterThanOrEqual(400);
  });

  it('M5-27 diagnostics owner-only: another user cannot list or read exports', async () => {
    const r = await uploadDiag(user, userId, deviceId);
    const list = await api('/api/collections/diagnostics/records', { token: other });
    expect(list.body.items.map((x: { id: string }) => x.id)).not.toContain(r.body.id);
    expect((await api(`/api/collections/diagnostics/records/${r.body.id}`, { token: other })).status).toBe(404);
    const theirs = await uploadDiag(other, otherId, otherDevice);
    expect(theirs.status).toBe(200);
    const mine = await api('/api/collections/diagnostics/records', { token: user });
    expect(mine.body.items.map((x: { id: string }) => x.id)).not.toContain(theirs.body.id);
  });

  it('M5-26 core_notifications purge and M5-31 diagnostics purge: removed 30 days after posting or creation (superuser route)', async () => {
    const now = Date.now();
    const keep = rid();
    const old = rid();
    await post(user, { opId: opId(), collection: 'core_notifications', recordId: keep, op: 'create', payload: { appId: 'eatwell', title: 'recent', at: new Date(now - 29 * DAY - 23 * 3600_000).toISOString(), channel: 'nudges' } });
    await post(user, { opId: opId(), collection: 'core_notifications', recordId: old, op: 'create', payload: { appId: 'eatwell', title: 'old', at: new Date(now - 30 * DAY - 60_000).toISOString(), channel: 'nudges', readAt: '' } });
    const diag = await uploadDiag(user, userId, deviceId);
    expect((await api('/api/sa/owner/purge', { method: 'POST', token: user, body: {} })).status).toBeGreaterThanOrEqual(401);
    const r = await api('/api/sa/owner/purge', { method: 'POST', token: su, body: { nowMs: now } });
    expect(r.status).toBe(200);
    expect(r.body.core_notifications).toBeGreaterThanOrEqual(1);
    expect((await api(`/api/collections/core_notifications/records/${old}`, { token: user })).status).toBe(404);
    expect((await api(`/api/collections/core_notifications/records/${keep}`, { token: user })).status).toBe(200);
    expect((await api(`/api/collections/diagnostics/records/${diag.body.id}`, { token: user })).status).toBe(200);
    // 30 days after creation, the export goes too.
    const later = await api('/api/sa/owner/purge', { method: 'POST', token: su, body: { nowMs: now + 30 * DAY + 60_000 } });
    expect(later.body.diagnostics).toBeGreaterThanOrEqual(1);
    expect((await api(`/api/collections/diagnostics/records/${diag.body.id}`, { token: user })).status).toBe(404);
  });
});

describe('The Aerie server archive (SA-2026-014 §8, ADR-023, AE-05, AE-06, AE-10, AE-15)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const post = (token: string, collection: string, recordId: string, op: string, payload: Record<string, unknown>, baseVersion?: number) =>
    api('/api/sa/ops', { token, body: { opId: opId(), collection, recordId, op, payload, ...(baseVersion ? { baseVersion } : {}) } });
  let owner = '';
  let ownerId = '';
  let other = '';
  const newUser = async (tag: string) => {
    const email = `aerie-${tag}-${Date.now()}@example.test`;
    expect((await api('/api/collections/users/records', { token: su, body: { email, password: 'aerie-password-123', passwordConfirm: 'aerie-password-123', name: tag } })).status).toBe(200);
    const a = await api('/api/collections/users/auth-with-password', { body: { identity: email, password: 'aerie-password-123' } });
    return { token: a.body.token as string, id: a.body.record.id as string };
  };
  const item = (o: Record<string, unknown>) => ({ owner: ownerId, version: 1, deleted: false, source: 'srcaaaaaaaaaaaa', source_name: 'Town', section: 'town', kind: 'news', title: 'T', link: 'https://www.milfordma.gov/a', dedupe_key: rid(), ...o });

  beforeAll(async () => {
    const a = await newUser('owner');
    owner = a.token;
    ownerId = a.id;
    other = (await newUser('other')).token;
  });

  // The seeded catalogue rows would be fetched by the cron on the real sites: remove them whatever happens.
  afterAll(async () => {
    for (const c of ['digest_sources', 'aerie_settings', 'aerie_items', 'aerie_feeds']) {
      const rows = await api(`/api/collections/${c}/records?perPage=500&filter=${encodeURIComponent(`owner="${ownerId}"`)}`, { token: su });
      for (const r of (rows.body?.items ?? []) as { id: string }[]) await api(`/api/collections/${c}/records/${r.id}`, { method: 'DELETE', token: su });
    }
  });

  it('AE-06: aerie_items and aerie_feeds refuse client writes directly and through ops', async () => {
    for (const c of ['aerie_items', 'aerie_feeds']) {
      const body = c === 'aerie_items' ? item({}) : { owner: ownerId, version: 1, source: 'srcaaaaaaaaaaaa', name: 'x', status: 'working' };
      expect((await api(`/api/collections/${c}/records`, { token: owner, body })).status).toBe(403);
      const ops = await post(owner, c, rid(), 'create', c === 'aerie_items' ? { title: 'Fake', dedupe_key: 'k', source: 'srcaaaaaaaaaaaa' } : { name: 'Fake', source: 'srcaaaaaaaaaaaa' });
      expect(ops.status).toBe(403);
      expect(ops.body.code).toBe('SCOPE_DENIED');
    }
    // A server-written row cannot be edited or deleted by its owner, directly or by ops.
    const made = await api('/api/collections/aerie_items/records', { token: su, body: item({ title: 'Real' }) });
    expect(made.status).toBe(200);
    const id = made.body.id as string;
    expect((await api(`/api/collections/aerie_items/records/${id}`, { method: 'PATCH', token: owner, body: { title: 'Forged' } })).status).toBe(403);
    expect((await api(`/api/collections/aerie_items/records/${id}`, { method: 'DELETE', token: owner })).status).toBe(403);
    expect((await post(owner, 'aerie_items', id, 'update', { title: 'Forged' }, 1)).status).toBe(403);
    expect((await post(owner, 'aerie_items', id, 'delete', {}, 1)).status).toBe(403);
    expect((await api(`/api/collections/aerie_items/records/${id}`, { token: owner })).body.title).toBe('Real');
  });

  it('P25-C7: contacts_org_news (migration 1766600000) refuses client writes directly and through ops; org gains enrichment fields', async () => {
    const cols = await api('/api/collections/contacts_organizations', { token: su });
    const names = (cols.body.fields as { name: string }[]).map((f) => f.name);
    for (const f of ['description', 'rss_url', 'enriched_at', 'enrich_requested_at', 'news_enabled']) expect(names, f).toContain(f);
    const news = await api('/api/collections/contacts_org_news', { token: su });
    expect(news.status).toBe(200);
    expect([news.body.createRule, news.body.updateRule, news.body.deleteRule]).toEqual([null, null, null]);
    expect((await api('/api/collections/contacts_org_news/records', { token: owner, body: { owner: ownerId, version: 1, title: 'Fake' } })).status).toBe(403);
    for (const op of ['create', 'update', 'delete'] as const) {
      const r = await post(owner, 'contacts_org_news', 'abcdefghij12345', op, { title: 'Fake headline' }, op === 'create' ? undefined : 1);
      expect(r.status, op).toBe(403);
      expect(r.body.code).toBe('SCOPE_DENIED');
    }
  });

  it('P2-7 ST-6: stride_* collections take writes through ops only and are owner-isolated (T-105)', async () => {
    const id = rid();
    const made = await post(owner, 'stride_activities', id, 'create', { sport: 'run', category: 'cardio', start: '2026-12-09T07:00:00Z', duration_s: 3000, distance_m: 8000, cadence_avg: 172, hr_zones: [10, 40, 30, 15, 5], onsets: [{ kind: 'discomfort', timing: 'mid', region: 'achilles', side: 'right', severity: 3, sharp: false, joint: false }] });
    expect(made.status).toBe(200);
    expect(made.body.record).toMatchObject({ id, version: 1, sport: 'run', cadence_avg: 172, hr_zones: [10, 40, 30, 15, 5] });
    expect(made.body.record.onsets[0]).toMatchObject({ kind: 'discomfort', severity: 3 });
    expect((await post(owner, 'stride_activities', rid(), 'create', { sport: 'run', category: 'swim', start: 'x' })).status).toBe(400);
    for (const c of ['stride_activities', 'stride_workouts', 'stride_readiness', 'stride_recovery', 'stride_body_comp', 'stride_physiology', 'stride_goals', 'stride_settings']) {
      expect((await api(`/api/collections/${c}/records`, { token: owner, body: { owner: ownerId, version: 1 } })).status, c).toBe(403);
    }
    expect((await api(`/api/collections/stride_activities/records/${id}`, { token: owner })).status).toBe(200);
    expect((await api(`/api/collections/stride_activities/records/${id}`, { token: other })).status).toBe(404);
    expect((await api('/api/collections/stride_activities/records', { token: other })).body.items).toEqual([]);
    expect((await post(other, 'stride_activities', id, 'update', { sport: 'bike' }, 1)).status).toBe(404);
  });

  it('P3-1 T-109: home_* collections take writes through ops only and are owner-isolated', async () => {
    const id = rid();
    const made = await post(owner, 'tasks_items', id, 'create', { kind: 'task', title: 'Change HVAC filter', status: 'open', soft_window: 'this_week', recurrence_mode: 'after_completion', interval_days: 90 });
    expect(made.status).toBe(200);
    expect(made.body.record).toMatchObject({ id, version: 1, kind: 'task', soft_window: 'this_week', interval_days: 90 });
    expect((await post(owner, 'tasks_items', rid(), 'create', { kind: 'bogus', title: 'x' })).status).toBe(400);
    for (const c of ['tasks_assets', 'tasks_pm_rules', 'tasks_items', 'tasks_service_logs', 'tasks_weather_state']) {
      expect((await api(`/api/collections/${c}/records`, { token: owner, body: { owner: ownerId, version: 1 } })).status, c).toBe(403);
    }
    expect((await api(`/api/collections/tasks_items/records/${id}`, { token: owner })).status).toBe(200);
    expect((await api(`/api/collections/tasks_items/records/${id}`, { token: other })).status).toBe(404);
    expect((await api('/api/collections/tasks_items/records', { token: other })).body.items).toEqual([]);
    expect((await post(other, 'tasks_items', id, 'update', { title: 'hijack' }, 1)).status).toBe(404);
  });

  it('P2-7 T-106b: core_nutrition_day is owner-readable, refuses client writes directly and through ops, and projects numbers only', async () => {
    const col = await api('/api/collections/core_nutrition_day', { token: su });
    expect(col.status).toBe(200);
    expect([col.body.createRule, col.body.updateRule, col.body.deleteRule]).toEqual([null, null, null]);
    expect((await api('/api/collections/core_nutrition_day/records', { token: owner, body: { owner: ownerId, version: 1, date: '2026-12-01' } })).status).toBe(403);
    for (const op of ['create', 'update', 'delete'] as const) {
      const r = await post(owner, 'core_nutrition_day', 'abcdefghij12345', op, { date: '2026-12-01', intake_kcal: 1 }, op === 'create' ? undefined : 1);
      expect(r.status, op).toBe(403);
      expect(r.body.code).toBe('SCOPE_DENIED');
    }
    // The hook projects an EatWell entry and weight into the owner's day, with totals only.
    const date = '2026-12-02';
    expect((await post(owner, 'eatwell_entries', rid(), 'create', { date, meal: 'lunch', name: 'Private note meal', kcal: 640, protein_g: 40, carbs_g: 70 })).status).toBe(200);
    expect((await post(owner, 'eatwell_weights', rid(), 'create', { date, kg: 77.5 })).status).toBe(200);
    const mine = await api(`/api/collections/core_nutrition_day/records?filter=${encodeURIComponent(`date="${date}"`)}`, { token: owner });
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0]).toMatchObject({ date, intake_kcal: 640, protein_g: 40, carbs_g: 70, logged_meals: 1, weight_kg: 77.5 });
    expect(JSON.stringify(mine.body.items[0])).not.toContain('Private note meal');
    expect((await api('/api/collections/core_nutrition_day/records', { token: other })).body.items).toEqual([]);
    expect((await api(`/api/collections/core_nutrition_day/records/${mine.body.items[0].id}`, { token: other })).status).toBe(404);
  });

  it('P3-3 T-113/T-114: core_training_day and core_air_quality are owner-readable, refuse client writes, and a Stride activity projects the day', async () => {
    for (const c of ['core_training_day', 'core_air_quality']) {
      const col = await api(`/api/collections/${c}`, { token: su });
      expect(col.status, c).toBe(200);
      expect([col.body.createRule, col.body.updateRule, col.body.deleteRule], c).toEqual([null, null, null]);
      expect((await api(`/api/collections/${c}/records`, { token: owner, body: { owner: ownerId, version: 1, date: '2026-12-01' } })).status, c).toBe(403);
      for (const op of ['create', 'update', 'delete'] as const) {
        const r = await post(owner, c, 'abcdefghij12345', op, { date: '2026-12-01' }, op === 'create' ? undefined : 1);
        expect(r.status, `${c} ${op}`).toBe(403);
        expect(r.body.code).toBe('SCOPE_DENIED');
      }
    }
    // The hook projects a Stride activity into the owner's day: numbers and enums only.
    const date = '2026-12-03';
    expect((await post(owner, 'stride_activities', rid(), 'create', { sport: 'run', category: 'cardio', start: `${date}T07:00:00Z`, duration_s: 3600, distance_m: 10000, kcal: 700, notes: 'left knee twinge' })).status).toBe(200);
    const mine = await api(`/api/collections/core_training_day/records?filter=${encodeURIComponent(`date="${date}"`)}`, { token: owner });
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0]).toMatchObject({ date, active_kcal: 700, run_minutes: 60, run_distance_m: 10000, strength_minutes: 0, session_kind: 'cardio', recovery_state: 'elevated_protein', protein_g_per_kg: 1.9 });
    expect(JSON.stringify(mine.body.items[0])).not.toContain('knee');
    expect((await api('/api/collections/core_training_day/records', { token: other })).body.items).toEqual([]);
    expect((await api(`/api/collections/core_training_day/records/${mine.body.items[0].id}`, { token: other })).status).toBe(404);
    expect((await api('/api/collections/core_air_quality/records', { token: other })).body.items).toEqual([]);
  });

  it('AE-06: reads are owner-only', async () => {
    const made = await api('/api/collections/aerie_items/records', { token: su, body: item({ title: 'Mine' }) });
    expect(made.status).toBe(200);
    expect((await api(`/api/collections/aerie_items/records/${made.body.id}`, { token: owner })).status).toBe(200);
    expect((await api(`/api/collections/aerie_items/records/${made.body.id}`, { token: other })).status).toBe(404);
    expect((await api('/api/collections/aerie_items/records', { token: other })).body.items).toEqual([]);
    expect((await api('/api/collections/aerie_items/records')).body?.items ?? []).toHaveLength(0);
  });

  it('AE-06: only https links are stored', async () => {
    expect((await api('/api/collections/aerie_items/records', { token: su, body: item({ link: 'http://insecure.example.com/a' }) })).status).toBe(400);
    expect((await api('/api/collections/aerie_items/records', { token: su, body: item({ link: 'javascript:alert(1)' }) })).status).toBe(400);
  });

  it('AE-06: digest_sources refuses the server-only Aerie fields from the client, and still takes a plain source', async () => {
    const base = { owner: ownerId, name: 'Mine', kind: 'feed', input: 'https://feeds.invalid/aerie', status: 'pending' };
    const ok = await api('/api/collections/digest_sources/records', { token: owner, body: base });
    expect(ok.status).toBe(200);
    for (const extra of [{ use: ['aerie'] }, { section: 'town' }, { trust: 'official' }, { interval_min: 10 }, { window: '07-22' }, { etag: 'x' }, { body_hash: 'x' }, { next_fetch_at: '2026-01-01' }, { fail_count: 1 }, { origin: 'aerie_starter' }]) {
      const c = await api('/api/collections/digest_sources/records', { token: owner, body: { ...base, ...extra } });
      expect(c.status, JSON.stringify(extra)).toBeGreaterThanOrEqual(400);
      const u = await api(`/api/collections/digest_sources/records/${ok.body.id}`, { method: 'PATCH', token: owner, body: extra });
      expect(u.status, JSON.stringify(extra)).toBeGreaterThanOrEqual(400);
    }
    expect((await api(`/api/collections/digest_sources/records/${ok.body.id}`, { method: 'DELETE', token: owner })).status).toBe(204);
  });

  it('AE-15: aerie_settings writes succeed through ops (versioned, validated); direct writes are refused', async () => {
    const id = rid();
    const r = await post(owner, 'aerie_settings', id, 'create', { alert_push: 'nudge', quiet_start: '22:00', quiet_end: '07:00', sections: ['town', 'news'], hidden_sources: [], town: 'Milford' });
    expect(r.status).toBe(200);
    expect(r.body.record).toMatchObject({ id, version: 1, alert_push: 'nudge', quiet_start: '22:00', town: 'Milford' });
    const up = await post(owner, 'aerie_settings', id, 'update', { alert_push: 'off', quiet_start: '21:30' }, 1);
    expect(up.status).toBe(200);
    expect(up.body.record).toMatchObject({ version: 2, alert_push: 'off', quiet_start: '21:30' });
    // Q-4: there is no "alert" push level; quiet hours must be HH:MM.
    expect((await post(owner, 'aerie_settings', id, 'update', { alert_push: 'alert' }, 2)).status).toBe(400);
    expect((await post(owner, 'aerie_settings', id, 'update', { quiet_start: '25:99' }, 2)).status).toBe(400);
    expect((await api('/api/collections/aerie_settings/records', { token: owner, body: { owner: ownerId, version: 1, alert_push: 'off' } })).status).toBe(403);
    expect((await api(`/api/collections/aerie_settings/records/${id}`, { token: other })).status).toBe(404);
    // The first save seeds the Milford catalogue as the owner's hidden Aerie rows: Settings → Digest does not list them.
    const seeded = await api(`/api/collections/digest_sources/records?perPage=100&filter=${encodeURIComponent(`owner="${ownerId}"`)}`, { token: su });
    expect(seeded.body.items.some((s: { origin: string }) => s.origin === 'aerie_starter')).toBe(true);
    expect((await api('/api/collections/digest_sources/records', { token: owner })).body.items.filter((s: { origin: string }) => s.origin === 'aerie_starter')).toEqual([]);
  });

  it('AE-10: source health is readable by its owner only and cannot be forged', async () => {
    const h = await api('/api/collections/aerie_feeds/records', { token: su, body: { owner: ownerId, version: 1, source: 'srcaaaaaaaaaaaa', name: 'Town Alert Center', section: 'alerts', trust: 'official', status: 'failing', last_error: 'HTTP 503', items: 0, polls: 5, not_modified: 1, unchanged: 0 } });
    expect(h.status).toBe(200);
    const mine = await api(`/api/collections/aerie_feeds/records/${h.body.id}`, { token: owner });
    expect(mine.body).toMatchObject({ status: 'failing', last_error: 'HTTP 503', polls: 5 });
    expect((await api(`/api/collections/aerie_feeds/records/${h.body.id}`, { token: other })).status).toBe(404);
    expect((await api(`/api/collections/aerie_feeds/records/${h.body.id}`, { method: 'PATCH', token: owner, body: { status: 'working' } })).status).toBe(403);
    expect((await post(owner, 'aerie_feeds', h.body.id, 'update', { status: 'working' }, 1)).status).toBe(403);
    expect((await api(`/api/collections/aerie_feeds/records/${h.body.id}`, { token: owner })).body.status).toBe('failing');
    // Only a superuser may run the cycle or the purge by hand.
    expect((await api('/api/sa/aerie/refresh', { method: 'POST', token: owner, body: {} })).status).toBeGreaterThanOrEqual(401);
    expect((await api('/api/sa/aerie/purge', { method: 'POST', token: owner, body: {} })).status).toBeGreaterThanOrEqual(401);
  });

  it('AE-05: retention soft-deletes expired items, and tombstones go after 14 days', async () => {
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    const mk = async (title: string, o: Record<string, unknown>) => (await api('/api/collections/aerie_items/records', { token: su, body: item({ title, ...o }) })).body.id as string;
    const expired = await mk('expired', { published_at: iso(now - 40 * DAY), fetched_at: iso(now - 40 * DAY), expires_at: iso(now - 10 * DAY) });
    const fresh = await mk('fresh', { published_at: iso(now - DAY), fetched_at: iso(now - DAY), expires_at: iso(now + 29 * DAY) });
    const run = await api('/api/sa/aerie/purge', { method: 'POST', token: su, body: {} });
    expect(run.status).toBe(200);
    expect((await api(`/api/collections/aerie_items/records/${expired}`, { token: owner })).body.deleted).toBe(true);
    expect((await api(`/api/collections/aerie_items/records/${fresh}`, { token: owner })).body.deleted).toBe(false);
    // 15 days later the tombstone is purged for good and the live item is untouched (it has not expired).
    const later = await api('/api/sa/aerie/purge', { method: 'POST', token: su, body: { nowMs: now + 15 * DAY } });
    expect(later.status).toBe(200);
    expect(later.body.purged).toBeGreaterThanOrEqual(1);
    expect((await api(`/api/collections/aerie_items/records/${expired}`, { token: owner })).status).toBe(404);
    expect((await api(`/api/collections/aerie_items/records/${fresh}`, { token: owner })).body.deleted).toBe(false);
  });
});

describe('Recipe Book platform enablers (SA-2026-016, ADR-024: RB-1, RB-6, RB-8, T-98, T-101, T-102)', () => {
  const post = (token: string, collection: string, recordId: string, op: string, payload: Record<string, unknown>, baseVersion?: number) =>
    api('/api/sa/ops', { token, body: { opId: opId(), collection, recordId, op, payload, ...(baseVersion ? { baseVersion } : {}) } });
  let owner = '';
  let ownerId = '';
  let other = '';
  const newUser = async (tag: string) => {
    const email = `recipes-${tag}-${Date.now()}@example.test`;
    expect((await api('/api/collections/users/records', { token: su, body: { email, password: 'recipes-password-123', passwordConfirm: 'recipes-password-123', name: tag } })).status).toBe(200);
    const a = await api('/api/collections/users/auth-with-password', { body: { identity: email, password: 'recipes-password-123' } });
    return { token: a.body.token as string, id: a.body.record.id as string };
  };
  const mine = async (token: string, collection: string) => ((await api(`/api/collections/${collection}/records?perPage=100`, { token })).body?.items ?? []) as Record<string, unknown>[];

  beforeAll(async () => {
    const a = await newUser('owner');
    owner = a.token;
    ownerId = a.id;
    other = (await newUser('other')).token;
  });

  it('RB-8: saving a recipe projects it into core_recipes, and an edit and a delete follow', async () => {
    const id = rid();
    expect((await post(owner, 'recipes_recipes', id, 'create', { title: 'Pancakes', yield_servings: 4, fodmap: 'high', allergen_ids: ['egg'], notes: 'private note' })).status).toBe(200);
    const row = (await mine(owner, 'core_recipes')).find((r) => r.recipe_id === id);
    expect(row).toMatchObject({ title: 'Pancakes', fodmap: 'high', allergen_ids: ['egg'], deleted: false });
    expect(JSON.stringify(row)).not.toContain('private note');
    expect((await post(owner, 'recipes_recipes', id, 'update', { title: 'Better Pancakes' }, 1)).status).toBe(200);
    expect((await mine(owner, 'core_recipes')).find((r) => r.recipe_id === id)?.title).toBe('Better Pancakes');
    expect((await post(owner, 'recipes_recipes', id, 'delete', {}, 2)).status).toBe(200);
    expect((await mine(owner, 'core_recipes')).find((r) => r.recipe_id === id)?.deleted).toBe(true);
  });

  it('T-102: core_recipes refuses client writes directly and through ops, and is owner-isolated', async () => {
    const id = rid();
    await post(owner, 'recipes_recipes', id, 'create', { title: 'Mine' });
    const row = (await mine(owner, 'core_recipes')).find((r) => r.recipe_id === id) as { id: string } | undefined;
    expect(row).toBeTruthy();
    const rowId = row!.id;
    expect((await api('/api/collections/core_recipes/records', { token: owner, body: { owner: ownerId, version: 1, recipe_id: rid(), title: 'Forged' } })).status).toBe(403);
    expect((await api(`/api/collections/core_recipes/records/${rowId}`, { method: 'PATCH', token: owner, body: { title: 'Forged' } })).status).toBe(403);
    expect((await api(`/api/collections/core_recipes/records/${rowId}`, { method: 'DELETE', token: owner })).status).toBe(403);
    expect((await post(owner, 'core_recipes', rid(), 'create', { recipe_id: rid(), title: 'Forged' })).status).toBe(403);
    expect((await post(owner, 'core_recipes', rowId, 'update', { title: 'Forged' }, 1)).status).toBe(403);
    expect((await api(`/api/collections/core_recipes/records/${rowId}`, { token: owner })).body.title).toBe('Mine');
    expect((await api(`/api/collections/core_recipes/records/${rowId}`, { token: other })).status).toBe(404);
    expect(await mine(other, 'core_recipes')).toEqual([]);
    expect((await api('/api/collections/core_recipes/records')).body?.items ?? []).toHaveLength(0);
  });

  it('RB-6, T-101: core_events are owner-only, topic-scoped to the source app, size-capped and unique per transfer', async () => {
    const ev = (o: Record<string, unknown>) => ({ topic: 'recipes.groceries.send', source_app: 'recipes', transfer_id: rid(), payload_json: { transferId: 'x', items: [{ name: 'milk' }] }, ...o });
    const id = rid();
    const made = await post(owner, 'core_events', id, 'create', ev({}));
    expect(made.status).toBe(200);
    expect((await mine(owner, 'core_events')).some((e) => e.id === id)).toBe(true);
    expect(await mine(other, 'core_events')).toEqual([]);
    expect((await api(`/api/collections/core_events/records/${id}`, { token: other })).status).toBe(404);
    // a spoofed topic (another app's prefix) and an oversized payload are refused and nothing is written
    const spoof = await post(owner, 'core_events', rid(), 'create', ev({ topic: 'eatwell.plan.add' }));
    expect(spoof.status).toBeGreaterThanOrEqual(400);
    const big = await post(owner, 'core_events', rid(), 'create', ev({ payload_json: { s: 'x'.repeat(17000) } }));
    expect(big.status).toBeGreaterThanOrEqual(400);
    // a repeated transferId from the same app and topic is refused by the unique index
    const tid = rid();
    expect((await post(owner, 'core_events', rid(), 'create', ev({ transfer_id: tid }))).status).toBe(200);
    expect((await post(owner, 'core_events', rid(), 'create', ev({ transfer_id: tid }))).status).toBeGreaterThanOrEqual(400);
  });

  it('RB-Q6: core_dietary_profile is a normal owner-only synced collection', async () => {
    const id = rid();
    expect((await post(owner, 'core_dietary_profile', id, 'create', { avoid_ids: ['fructans'], updated_by: 'recipes' })).status).toBe(200);
    expect((await mine(owner, 'core_dietary_profile')).find((r) => r.id === id)?.avoid_ids).toEqual(['fructans']);
    expect(await mine(other, 'core_dietary_profile')).toEqual([]);
  });

  it('RB-1, T-98: the import route needs a signed-in owner and refuses non-https and private targets without fetching', async () => {
    expect((await api('/api/sa/recipes/import', { body: { url: 'https://example.com/r' } })).status).toBe(401);
    for (const url of ['http://example.com/r', 'file:///etc/passwd', 'https://127.0.0.1/r', 'https://100.64.0.1/r', 'https://192.168.1.10/r', 'https://[::1]/r', '', 42]) {
      const r = await api('/api/sa/recipes/import', { token: owner, body: { url } });
      expect(r.status, String(url)).toBe(400);
      expect(r.body.code).toBe('INVALID_PARAMS');
    }
  });
});
