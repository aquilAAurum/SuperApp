import { describe, expect, it } from 'vitest';
import {
  API_VERSION,
  METHODS,
  MAX_BUS_PAYLOAD_BYTES,
  busPayloadError,
  isImportableUrl,
  canEmit,
  declaredScopes,
  isHelloMessage,
  isAppId,
  isKnownScope,
  parseRequest,
  parseDeepLinkPattern,
  parseTopic,
  sdkCompatibility,
  sdkSatisfies,
  validateManifest,
  type MethodName,
  type MethodSpec,
} from './index.ts';
import { compileParamValidators, describeAjvError } from './schemas.ts';
import { FILE_MAX_BASE64, FILE_MAX_BYTES, FILE_TOO_LARGE } from './files.ts';

const goodManifest = {
  id: 'budget',
  name: 'Budget',
  version: '1.4.0',
  sdk: '>=1.0 <2.0',
  entry: 'index.html',
  icon: 'icon.png',
  formFactors: ['phone', 'tv'],
  scopes: { required: ['data.own', 'core.people.read'], optional: ['device.contacts.read', 'notify.post'] },
  collections: ['budget_expenses', 'budget_categories'],
  events: { emits: ['budget.expense.created'], listens: ['core.person.updated'] },
  deepLinks: ['/expense/:id', '/report/:month'],
  intents: [{ action: 'share.receive', types: ['text/plain', 'image/*'] }],
  car: null,
  background: { tasks: [] },
};

describe('manifest', () => {
  it('accepts the spec example', () => {
    expect(validateManifest(goodManifest)).toEqual({ ok: true, manifest: goodManifest });
  });

  it.each([
    ['uppercase id', { id: 'Budget' }],
    ['reserved id', { id: 'core' }],
    ['unprefixed collection', { collections: ['expenses'] }],
    ['foreign emitted topic', { events: { emits: ['other.thing.done'], listens: [] } }],
    ['reserved scope', { scopes: { required: ['device.sms.read'], optional: [] } }],
    ['unknown scope', { scopes: { required: ['root'], optional: [] } }],
    ['car set in v1', { car: { screens: [] } }],
    ['background tasks in v1', { background: { tasks: ['sync'] } }],
    ['path traversal entry', { entry: '../index.html' }],
    ['bad sdk range', { sdk: 'latest please' }],
    ['unknown form factor', { formFactors: ['fridge'] }],
  ])('rejects %s', (_name, patch) => {
    const res = validateManifest({ ...goodManifest, ...patch });
    expect(res.ok).toBe(false);
  });

  // P2-2 threat review TR-1: `shell` and `android` are openedBy values (T-68) that the link opener
  // trusts with Supra's own screens (T-71); a subapp must never be able to take either id.
  it.each(['shell', 'android', 'core'])('reserves the app id %s', (id) => {
    expect(isAppId(id)).toBe(false);
    const res = validateManifest({ ...goodManifest, id, collections: [`${id}_things`] });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.join(' ')).toMatch(/id/);
  });

  it('derives bus scopes from events', () => {
    const res = validateManifest(goodManifest);
    if (!res.ok) throw new Error('expected ok');
    const scopes = declaredScopes(res.manifest);
    expect(scopes.has('bus.emit:budget.expense.created')).toBe(true);
    expect(scopes.has('bus.listen:core.person.updated')).toBe(true);
  });

  it('checks sdk ranges', () => {
    expect(sdkSatisfies('1.0.0', '>=1.0 <2.0')).toBe(true);
    expect(sdkSatisfies('2.0.0', '>=1.0 <2.0')).toBe(false);
    expect(sdkSatisfies('nope', '>=1.0')).toBe(false);
  });

  it('classifies sdk range compatibility', () => {
    expect(sdkCompatibility('1.6.0', '>=1.0 <2.0')).toBe('ok');
    expect(sdkCompatibility('1.6.0', '>=9.0 <10.0')).toBe('too-new');
    expect(sdkCompatibility('1.6.0', '>=0.1 <1.0')).toBe('too-old');
    expect(sdkCompatibility('1.6.0', '<1.0 || >=2.0')).toBe('too-old'); // gap
    expect(sdkCompatibility('1.6.0', 'bad')).toBe('invalid');
    expect(sdkCompatibility('nope', '>=1.0')).toBe('invalid');
  });
});

// M5-01 (API 1.6, SA-2026-005 §5.1): deep-link patterns may declare query names.
describe('deepLinks query names', () => {
  const withLinks = (deepLinks: unknown) => validateManifest({ ...goodManifest, deepLinks });
  it.each([['/add?name&kcal&meal'], ['/person/:id'], ['/new?name&email'], ['/'], ['/?q'], ['/a?' + Array.from({ length: 10 }, (_, i) => `n${i}`).join('&')]])('accepts %s', (p) => {
    expect(withLinks([p]).ok).toBe(true);
  });
  it.each([
    ['upper-case query name', '/add?Name'],
    ['duplicate query name', '/add?a&a'],
    ['empty query', '/add?'],
    ['fragment', '/add?a#b'],
    ['11 query names', '/a?' + Array.from({ length: 11 }, (_, i) => `n${i}`).join('&')],
    ['a value in the pattern', '/add?kcal=1'],
    ['no leading slash', 'add'],
    ['dot segment', '/../x'],
  ])('rejects %s', (_name, p) => {
    const res = withLinks([p]);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.join(' ')).toMatch(/deepLinks/);
  });
  it('checks uniqueness on its own (the regex alone accepts a duplicate name)', () => {
    expect(/^\/[A-Za-z0-9/:_-]*(\?[a-z][a-z0-9_]{0,31}(&[a-z][a-z0-9_]{0,31}){0,9})?$/.test('/add?a&a')).toBe(true);
    expect(parseDeepLinkPattern('/add?a&a')).toBeNull();
    expect(parseDeepLinkPattern('/add?a&b')).not.toBeNull();
  });
  it('splits a pattern into segments and query names', () => {
    expect(parseDeepLinkPattern('/add?name&kcal&meal')).toEqual({ pattern: '/add?name&kcal&meal', segments: ['add'], query: ['name', 'kcal', 'meal'] });
    expect(parseDeepLinkPattern('/person/:id')).toEqual({ pattern: '/person/:id', segments: ['person', ':id'], query: [] });
    expect(parseDeepLinkPattern('/')).toEqual({ pattern: '/', segments: [], query: [] });
    expect(parseDeepLinkPattern('/add?a&a')).toBeNull();
  });
  // Every manifest in subapps/ and published/ still passes: tools/published.test.mjs.
});

describe('envelope', () => {
  it('accepts a valid hello', () => {
    expect(isHelloMessage({ type: 'hello', appId: 'hello', sdkVersion: '1.0.0' })).toBe(true);
  });

  it.each([null, 'hello', { type: 'hello', appId: 'Hello', sdkVersion: '1.0.0' }, { type: 'hello', appId: 'hello', sdkVersion: 'x' }])(
    'rejects malformed hello %#',
    (data) => expect(isHelloMessage(data)).toBe(false),
  );

  it('parses a request and defaults params', () => {
    const r = parseRequest({ v: 1, id: 'abcdefgh-1234', kind: 'req', method: 'app.ready', token: 't' });
    expect(r).toMatchObject({ ok: true, req: { params: {} } });
  });

  it.each([
    [{ v: 2, id: 'abcdefgh', kind: 'req', method: 'app.ready', token: 't' }, 'version'],
    [{ v: 1, id: 'short', kind: 'req', method: 'app.ready', token: 't' }, 'id'],
    [{ v: 1, id: 'abcdefgh', kind: 'res', method: 'app.ready', token: 't' }, 'kind'],
    [{ v: 1, id: 'abcdefgh', kind: 'req', method: 'app.ready', params: [], token: 't' }, 'params'],
    [{ v: 1, id: 'abcdefgh', kind: 'req', method: 'app.ready' }, 'token'],
  ])('rejects bad request (%#: %s)', (data, _reason) => {
    expect(parseRequest(data).ok).toBe(false);
  });
});

describe('topics', () => {
  it('parses and restricts emitters', () => {
    expect(parseTopic('budget.expense.created')).toEqual({ owner: 'budget', entity: 'expense', verb: 'created' });
    expect(parseTopic('core.person.updated')?.owner).toBe('core');
    expect(parseTopic('budget.expense')).toBeNull();
    expect(canEmit('budget', 'budget.expense.created')).toBe(true);
    expect(canEmit('budget', 'core.person.updated')).toBe(false);
  });
});

describe('methods', () => {
  const validators = compileParamValidators();

  it('every method has a compiled schema and a scope rule', () => {
    for (const name of Object.keys(METHODS) as MethodName[]) {
      expect(typeof validators[name]).toBe('function');
      expect(typeof METHODS[name].scopes).toBe('function');
    }
  });

  it('rejects unknown params (additionalProperties: false)', () => {
    expect(validators['app.setTitle']({ title: 'Hi' })).toBe(true);
    expect(validators['app.setTitle']({ title: 'Hi', evil: true })).toBe(false);
    expect(validators['app.setTitle']({})).toBe(false);
  });

  it('resolves data scopes from the collection prefix', () => {
    expect(METHODS['data.create'].scopes({ collection: 'budget_expenses' }, 'budget')).toEqual(['data.own']);
    expect(METHODS['data.list'].scopes({ collection: 'core_people' }, 'budget')).toEqual(['core.people.read']);
    expect(METHODS['data.update'].scopes({ collection: 'core_people' }, 'budget')).toEqual(['core.people.write']);
    expect(METHODS['data.get'].scopes({ collection: 'other_things' }, 'budget')).toBeNull();
    expect(METHODS['data.get'].scopes({ collection: 'subapps' }, 'budget')).toBeNull();
  });

  it('only lets apps emit their own topics', () => {
    expect(METHODS['bus.emit'].scopes({ topic: 'budget.expense.created' }, 'budget')).toEqual(['bus.emit:budget.expense.created']);
    expect(METHODS['bus.emit'].scopes({ topic: 'core.person.updated' }, 'budget')).toBeNull();
    expect(METHODS['bus.on'].scopes({ topic: 'core.person.updated' }, 'budget')).toEqual(['bus.listen:core.person.updated']);
  });

  it('knows the scope vocabulary', () => {
    expect(isKnownScope('core.people.read')).toBe(true);
    expect(isKnownScope('bus.emit:budget.expense.created')).toBe(true);
    expect(isKnownScope('admin')).toBe(false);
  });

  it('validates Health Connect params (ADR-010)', () => {
    const t0 = '2026-11-28T00:00:00-05:00';
    const t1 = '2026-11-29T00:00:00-05:00';
    expect(validators['device.health.read']({ metrics: ['steps', 'activeCalories'], start: t0, end: t1, bucket: 'day' })).toBe(true);
    expect(validators['device.health.read']({ metrics: ['heartbeat'], start: t0, end: t1 })).toBe(false);
    expect(validators['device.health.read']({ metrics: ['steps', 'steps'], start: t0, end: t1 })).toBe(false);
    expect(validators['device.health.read']({ metrics: ['steps'], start: '2026-11-28', end: t1 })).toBe(false);
    const meal = { type: 'nutrition', clientId: 'abc123def456ghi', start: t0, end: t0, name: 'Oatmeal', mealType: 'breakfast', energyKcal: 300, proteinG: 10 };
    expect(validators['device.health.write']({ records: [meal, { type: 'weight', clientId: 'w1', time: t0, kg: 80.2 }] })).toBe(true);
    expect(validators['device.health.write']({ records: [{ ...meal, steps: 5 }] })).toBe(false);
    expect(validators['device.health.write']({ records: [{ type: 'steps', clientId: 'x', time: t0 }] })).toBe(false);
    expect(validators['device.health.write']({ records: [{ ...meal, energyKcal: -1 }] })).toBe(false);
    expect(validators['device.health.delete']({ type: 'nutrition', clientIds: ['abc'] })).toBe(true);
  });

  it('health writes need the write scope; reads only the read scope', () => {
    const scopes = (m: MethodName, p: Record<string, unknown>) => (METHODS[m] as MethodSpec).scopes(p, 'eatwell');
    expect(scopes('device.health.read', {})).toEqual(['device.health.read']);
    expect(scopes('device.health.request', { read: ['steps'] })).toEqual(['device.health.read']);
    expect(scopes('device.health.request', { read: [], write: ['nutrition'] })).toEqual(['device.health.read', 'device.health.write']);
    expect(scopes('device.health.write', {})).toEqual(['device.health.write']);
    expect(isKnownScope('device.health.read')).toBe(true);
    expect(validateManifest({ ...goodManifest, scopes: { required: ['data.own'], optional: ['device.health.read', 'device.health.write'] } }).ok).toBe(true);
  });

  it('validates packaged-food lookups and camera capture (API 1.5, ADR-017)', () => {
    expect(validators['food.lookup']({ barcode: '0818290011565' })).toBe(true);
    expect(validators['food.lookup']({ barcode: '1234567' })).toBe(false);
    expect(validators['food.lookup']({ barcode: '../../x' })).toBe(false);
    expect(validators['food.search']({ query: 'chobani' })).toBe(true);
    expect(validators['food.search']({ query: 'a' })).toBe(false);
    expect(validators['files.pick']({ accept: ['image/*'], capture: 'environment' })).toBe(true);
    expect(validators['files.pick']({ accept: ['image/*'], capture: 'front' })).toBe(false);
    expect(isKnownScope('food.lookup')).toBe(true);
  });

  it('files.upload takes a whole 25 MiB file: 24 MB accepted, 26 MB refused with a clear error (SA-2026-004, P2-1)', () => {
    /** Valid base64 (with padding) of a file of `bytes` bytes. */
    const b64 = (bytes: number) => 'A'.repeat(4 * Math.floor(bytes / 3)) + ['', 'AA==', 'AAA='][bytes % 3];
    const MB = 1024 * 1024;
    expect(FILE_MAX_BYTES).toBe(26_214_400); // = core_files.file.maxSize on the server
    expect(FILE_MAX_BASE64).toBe(34_952_536);
    const upload = validators['files.upload'];
    expect(upload({ name: 'a.bin', mime: 'application/octet-stream', dataBase64: b64(24 * MB) })).toBe(true);
    expect(upload({ name: 'a.bin', mime: 'application/octet-stream', dataBase64: b64(FILE_MAX_BYTES) })).toBe(true);
    expect(upload({ name: 'a.bin', mime: 'application/octet-stream', dataBase64: b64(26 * MB) })).toBe(false);
    expect(describeAjvError(upload)).toBe(FILE_TOO_LARGE);
    // One base64 quantum over the limit is refused too.
    expect(upload({ name: 'a.bin', mime: 'application/octet-stream', dataBase64: 'A'.repeat(FILE_MAX_BASE64 + 4) })).toBe(false);
  });
});

// I-3 (API 1.7, P23-I3): launcher.open takes an https: target up to 2048 characters; the 128 cap for other
// schemes is enforced by the shell (parseLaunchTarget), the schema only bounds the whole field.
describe('launcher.open target length (API 1.7)', () => {
  const open = compileParamValidators()['launcher.open'];
  const https = (n: number) => 'https://news.example.test/a/'.padEnd(n, 'x');
  it('accepts a 2048-character target and refuses 2049', () => {
    expect(open({ target: https(2048) })).toBe(true);
    expect(open({ target: https(2049) })).toBe(false);
    expect(open({ target: '' })).toBe(false);
  });
});

// API 1.8 (ADR-024, T-101, T-102): recipes.importUrl and the durable bus.
describe('API 1.8: recipes.importUrl and the durable bus', () => {
  const v = compileParamValidators();
  it('is version 1.8 and recipes declare the scope', () => {
    expect(API_VERSION).toBe('1.8');
    expect(isKnownScope('recipes.import')).toBe(true);
    expect(isKnownScope('core.recipes.read')).toBe(true);
    expect(isKnownScope('core.dietary_profile.write')).toBe(true);
    expect(sdkSatisfies('1.8.0', '>=1.8 <2.0')).toBe(true);
    expect(sdkSatisfies('1.7.0', '>=1.8 <2.0')).toBe(false);
    expect(METHODS['recipes.importUrl'].scopes()).toEqual(['recipes.import']);
  });

  it('recipes.importUrl takes an https address up to 2048 characters', () => {
    expect(v['recipes.importUrl']({ url: 'https://a.example/r' })).toBe(true);
    expect(v['recipes.importUrl']({ url: 'http://a.example/r' })).toBe(false);
    expect(v['recipes.importUrl']({ url: `https://a.example/${'x'.repeat(2040)}` })).toBe(false);
    expect(v['recipes.importUrl']({ url: 'https://a.example/', extra: 1 })).toBe(false);
    expect(isImportableUrl('https://user:pw@a.example/')).toBe(false);
    expect(isImportableUrl('https://a.example/ x')).toBe(false);
    expect(isImportableUrl('https://a.example/x?y=1')).toBe(true);
  });

  it('bus.emit needs a transferId and a payload object; poll and ack are shaped', () => {
    const ok = { topic: 'recipes.menu.send', payload: {}, transferId: 'tx-1' };
    expect(v['bus.emit'](ok)).toBe(true);
    expect(v['bus.emit']({ ...ok, transferId: '' })).toBe(false);
    expect(v['bus.emit']({ ...ok, transferId: 'x'.repeat(65) })).toBe(false);
    expect(v['bus.emit']({ ...ok, transferId: 'a b' })).toBe(false);
    expect(v['bus.emit']({ topic: ok.topic, payload: [], transferId: 'tx' })).toBe(false);
    expect(v['bus.emit']({ topic: ok.topic, payload: {} })).toBe(false);
    expect(v['bus.poll']({})).toBe(true);
    expect(v['bus.poll']({ topic: 'recipes.menu.send', limit: 10 })).toBe(true);
    expect(v['bus.poll']({ limit: 0 })).toBe(false);
    expect(v['bus.ack']({ id: 'a'.repeat(15) })).toBe(true);
    expect(v['bus.ack']({ id: 'nope' })).toBe(false);
    expect(METHODS['bus.poll'].scopes({}, 'eatwell')).toEqual([]);
    expect(METHODS['bus.poll'].scopes({ topic: 'recipes.menu.send' }, 'eatwell')).toEqual(['bus.listen:recipes.menu.send']);
    expect(METHODS['bus.emit'].scopes({ topic: 'eatwell.menu.send' }, 'recipes')).toBeNull(); // T-101: no spoofing
  });

  it('busPayloadError enforces size and the per-topic caps (T-101)', () => {
    const groc = (n: number) => ({ sourceLabel: 'Pasta', items: Array.from({ length: n }, (_, i) => ({ name: `item ${i}` })) });
    expect(busPayloadError('recipes.groceries.send', groc(200), MAX_BUS_PAYLOAD_BYTES)).toBeNull();
    expect(busPayloadError('recipes.groceries.send', groc(201), MAX_BUS_PAYLOAD_BYTES)).toMatch(/200/);
    const menu = (n: number) => ({ targetDate: '2026-12-09', meal: 'dinner', items: Array.from({ length: n }, (_, i) => ({ recipeId: `r${i}`, name: 'x', servings: 2 })) });
    expect(busPayloadError('recipes.menu.send', menu(50), MAX_BUS_PAYLOAD_BYTES)).toBeNull();
    expect(busPayloadError('recipes.menu.send', menu(51), MAX_BUS_PAYLOAD_BYTES)).toMatch(/50/);
    expect(busPayloadError('recipes.menu.send', { ...menu(1), evil: 1 }, MAX_BUS_PAYLOAD_BYTES)).toMatch(/not allowed/);
    expect(busPayloadError('recipes.groceries.send', { sourceLabel: 'x', items: [{ name: 'a', qty: -1 }] }, MAX_BUS_PAYLOAD_BYTES)).toMatch(/qty/);
    expect(busPayloadError('recipes.groceries.send', { sourceLabel: 'x' }, MAX_BUS_PAYLOAD_BYTES)).toMatch(/items/);
    expect(busPayloadError('other.thing.happened', { blob: 'x'.repeat(70_000) }, MAX_BUS_PAYLOAD_BYTES)).toMatch(/over/);
    expect(busPayloadError('other.thing.happened', { a: 1 }, MAX_BUS_PAYLOAD_BYTES)).toBeNull();
    expect(busPayloadError('other.thing.happened', 'str', MAX_BUS_PAYLOAD_BYTES)).toMatch(/object/);
  });
});

