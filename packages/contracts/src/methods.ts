/**
 * Bridge API v1 method registry (spec §Bridge API, "v1 methods"). Each method declares:
 *   - params: JSON Schema (draft 2020-12 subset understood by Ajv) validated by the shell before acting
 *   - scopes: the scope(s) the caller must hold for these params (resolved per call)
 *   - since:  the milestone that implements the handler; the shell answers NOT_IMPLEMENTED before it.
 * Change this file first, then the SDK, then the shell handler (spec implementation note 1).
 */
import { parseTopic } from './topics.ts';
import { HEALTH_READ_METRICS, HEALTH_WRITE_TYPES, MEAL_TYPES } from './health.ts';
import { FILE_MAX_BASE64 } from './files.ts';
import { BUS_POLL_MAX, BUS_TOPIC_MAX_LEN } from './bus.ts';
import { RECIPE_URL_MAX_LEN } from './recipes.ts';

/** `launcher.open` target length caps (API 1.7, I-3): `https:` URLs up to 2048, anything else up to 128. */
export const LAUNCH_TARGET_MAX_LEN = 128;
export const LAUNCH_URL_MAX_LEN = 2048;

export type JsonSchema = Record<string, unknown>;

export interface MethodSpec {
  params: JsonSchema;
  /** Returns the scopes required for this call, or null if the call can never be authorised. */
  scopes: (params: Record<string, unknown>, appId: string) => string[] | null;
  since: 'M2' | 'M3' | 'M4' | 'M5' | 'M6';
}

const obj = (properties: Record<string, JsonSchema> = {}, required: string[] = []): JsonSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const str = (maxLength = 256, extra: JsonSchema = {}): JsonSchema => ({ type: 'string', minLength: 1, maxLength, ...extra });
const COLLECTION = str(64, { pattern: '^[a-z][a-z0-9_]*$' });
const RECORD_ID = str(15, { pattern: '^[a-z0-9]{15}$' });
const TOPIC = str(128, { pattern: '^[a-z][a-z0-9]*\\.[a-z][a-z0-9_]*\\.[a-z][a-z0-9_]*$' });
const BUS_TOPIC = str(BUS_TOPIC_MAX_LEN, { pattern: '^[a-z][a-z0-9]*\\.[a-z][a-z0-9_]*\\.[a-z][a-z0-9_]*$' });
const DEVICE = str(15, { pattern: '^([a-z0-9]{15}|\\*)$' });
const JSON_OBJECT: JsonSchema = { type: 'object' };

// ISO 8601 instant with an explicit offset, e.g. 2026-11-28T07:30:00Z or 2026-11-28T07:30:00.000-05:00.
const INSTANT = str(40, { pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,3})?)?(Z|[+-]\\d{2}:\\d{2})$' });
const CLIENT_ID = str(64, { pattern: '^[A-Za-z0-9_-]+$' });
const NUM = (max: number): JsonSchema => ({ type: 'number', minimum: 0, maximum: max });
const READ_METRICS: JsonSchema = { type: 'array', items: { enum: [...HEALTH_READ_METRICS] }, minItems: 1, maxItems: HEALTH_READ_METRICS.length, uniqueItems: true };
const WRITE_TYPES: JsonSchema = { type: 'array', items: { enum: [...HEALTH_WRITE_TYPES] }, maxItems: HEALTH_WRITE_TYPES.length, uniqueItems: true };
const HEALTH_RECORD: JsonSchema = {
  oneOf: [
    obj(
      {
        type: { const: 'nutrition' },
        clientId: CLIENT_ID,
        start: INSTANT,
        end: INSTANT,
        name: str(100),
        mealType: { enum: [...MEAL_TYPES] },
        energyKcal: NUM(20_000),
        proteinG: NUM(2000),
        carbsG: NUM(2000),
        fatG: NUM(2000),
        fiberG: NUM(1000),
        sugarG: NUM(2000),
        sodiumMg: NUM(100_000),
      },
      ['type', 'clientId', 'start', 'end', 'energyKcal'],
    ),
    obj({ type: { const: 'weight' }, clientId: CLIENT_ID, time: INSTANT, kg: { type: 'number', minimum: 1, maximum: 1000 } }, ['type', 'clientId', 'time', 'kg']),
    obj({ type: { const: 'hydration' }, clientId: CLIENT_ID, start: INSTANT, end: INSTANT, liters: NUM(100) }, ['type', 'clientId', 'start', 'end', 'liters']),
  ],
};

const none = (): string[] => [];
const fixed = (...scopes: string[]) => (): string[] => scopes;

/** data.* scope: own collections → data.own; core_<x> → core.<x>.read|write; anything else is denied. */
function dataScope(mode: 'read' | 'write') {
  return (params: Record<string, unknown>, appId: string): string[] | null => {
    const collection = params.collection;
    if (typeof collection !== 'string') return null;
    if (collection.startsWith(`${appId}_`)) return ['data.own'];
    if (collection.startsWith('core_')) return [`core.${collection.slice('core_'.length)}.${mode}`];
    return null;
  };
}

function busScope(mode: 'emit' | 'listen') {
  return (params: Record<string, unknown>, appId: string): string[] | null => {
    const topic = params.topic;
    const parsed = parseTopic(topic);
    if (!parsed || typeof topic !== 'string') return null;
    if (mode === 'emit' && parsed.owner !== appId) return null;
    return [`bus.${mode}:${topic}`];
  };
}

export const METHODS = {
  // app: lifecycle, no scope
  'app.ready': { params: obj(), scopes: none, since: 'M2' },
  'app.setTitle': { params: obj({ title: str(80) }, ['title']), scopes: none, since: 'M2' },
  'app.close': { params: obj(), scopes: none, since: 'M2' },
  // API 1.6: the result adds `openedBy` (links.ts AppContext); the `app.navigate` event carries it too.
  'app.getContext': { params: obj(), scopes: none, since: 'M2' },
  // API 1.2: an app with its own screens asks for Android Back while it has somewhere to go back to;
  // the shell then sends it an `app.back` event instead of closing it (SA-U4 still holds at its root).
  'app.handleBack': { params: obj({ enabled: { type: 'boolean' } }, ['enabled']), scopes: none, since: 'M4' },

  // sys: capability discovery and logging, no scope
  'sys.capabilities': { params: obj(), scopes: none, since: 'M2' },
  'sys.log': {
    params: obj(
      {
        level: { enum: ['debug', 'info', 'warn', 'error'] },
        msg: str(200),
        fields: { type: 'object', maxProperties: 20 },
      },
      ['level', 'msg'],
    ),
    scopes: none,
    since: 'M2',
  },

  // data: store (M3)
  'data.list': {
    params: obj({ collection: COLLECTION, filter: str(512), sort: str(128), page: { type: 'integer', minimum: 1 }, perPage: { type: 'integer', minimum: 1, maximum: 500 } }, ['collection']),
    scopes: dataScope('read'),
    since: 'M3',
  },
  'data.get': { params: obj({ collection: COLLECTION, id: RECORD_ID }, ['collection', 'id']), scopes: dataScope('read'), since: 'M3' },
  'data.create': { params: obj({ collection: COLLECTION, id: RECORD_ID, data: JSON_OBJECT }, ['collection', 'data']), scopes: dataScope('write'), since: 'M3' },
  'data.update': {
    params: obj({ collection: COLLECTION, id: RECORD_ID, data: JSON_OBJECT, baseVersion: { type: 'integer', minimum: 1 } }, ['collection', 'id', 'data']),
    scopes: dataScope('write'),
    since: 'M3',
  },
  'data.delete': { params: obj({ collection: COLLECTION, id: RECORD_ID }, ['collection', 'id']), scopes: dataScope('write'), since: 'M3' },
  'data.subscribe': { params: obj({ collection: COLLECTION, filter: str(512) }, ['collection']), scopes: dataScope('read'), since: 'M3' },
  'data.unsubscribe': { params: obj({ subscriptionId: str(64) }, ['subscriptionId']), scopes: none, since: 'M3' },

  // bus (M5). API 1.8 (ADR-024 #7-#10, T-101): a durable bus over `core_events`. `emit` writes one event
  // (own-prefix, declared topics only; per-topic shape and size caps are checked by the shell via
  // busPayloadError); `poll` returns this app's un-acked events (catch-up on open); `ack` confirms one.
  'bus.emit': {
    params: obj({ topic: BUS_TOPIC, payload: { type: 'object' }, transferId: CLIENT_ID, targetApp: str(32, { pattern: '^[a-z][a-z0-9]{1,31}$' }) }, ['topic', 'payload', 'transferId']),
    scopes: busScope('emit'),
    since: 'M5',
  },
  'bus.on': { params: obj({ topic: TOPIC }, ['topic']), scopes: busScope('listen'), since: 'M5' },
  'bus.off': { params: obj({ topic: TOPIC }, ['topic']), scopes: none, since: 'M5' },
  // No topic = every topic the manifest declares in events.listens (the shell filters).
  'bus.poll': {
    params: obj({ topic: BUS_TOPIC, limit: { type: 'integer', minimum: 1, maximum: BUS_POLL_MAX } }),
    scopes: (p, appId) => (p.topic === undefined ? [] : busScope('listen')(p, appId)),
    since: 'M5',
  },
  'bus.ack': { params: obj({ id: RECORD_ID }, ['id']), scopes: none, since: 'M5' },
  'bus.request': {
    params: obj({ topic: TOPIC, payload: {}, device: DEVICE, timeoutMs: { type: 'integer', minimum: 100, maximum: 60_000 } }, ['topic']),
    scopes: busScope('emit'),
    since: 'M5',
  },

  // nav (M4/M5)
  // API 1.6 (SA-2026-005 S1): open another app on a route it declares in `deepLinks` (links.ts).
  // Errors: SCOPE_DENIED, NOT_FOUND, INVALID_PARAMS, UNAVAILABLE (safe mode, disabled), RATE_LIMITED (loop guard).
  'nav.open': { params: obj({ link: str(512, { pattern: '^superapp://' }) }, ['link']), scopes: fixed('nav.open'), since: 'M5' },
  'nav.back': { params: obj(), scopes: none, since: 'M5' },
  'nav.share': { params: obj({ title: str(200), text: str(4000), url: str(2048) }), scopes: fixed('nav.open'), since: 'M4' },

  // launcher (M4). API 1.7 (I-3): an `https:` target may be up to 2048 characters (a long news link); every
  // other target stays within 128 (LAUNCH_TARGET_MAX_LEN), which the shell enforces (T-44, T-81).
  'launcher.open': { params: obj({ target: str(LAUNCH_URL_MAX_LEN), device: DEVICE }, ['target']), scopes: fixed('apps.launch'), since: 'M4' },

  // files (M4)
  // API 1.5 (ADR-017): `capture` asks for a new photo from the camera instead of the file picker.
  'files.pick': { params: obj({ accept: { type: 'array', items: str(64), maxItems: 10 }, multiple: { type: 'boolean' }, capture: { enum: ['environment', 'user'] } }), scopes: fixed('files.read'), since: 'M4' },
  // P2-1 fix: dataBase64 holds a whole 25 MiB file (34,952,536 chars), as the SDK and shell promise.
  'files.upload': { params: obj({ name: str(200), mime: str(100), dataBase64: { type: 'string', maxLength: FILE_MAX_BASE64 }, tags: { type: 'array', items: str(64) } }, ['name', 'mime', 'dataBase64']), scopes: fixed('files.write'), since: 'M4' },
  'files.getUrl': { params: obj({ id: RECORD_ID }, ['id']), scopes: fixed('files.read'), since: 'M4' },
  // API 1.4: the file's bytes, for showing an uploaded image inside the sandbox (img-src allows data:/blob: only).
  'files.get': { params: obj({ id: RECORD_ID }, ['id']), scopes: fixed('files.read'), since: 'M4' },

  // notify (M4)
  // API 1.3 (ADR-015): channel, id (a repost with the same id replaces), up to 2 actions, scheduled `at`.
  // The `alerts` channel also needs the `notify.alerts` scope (its own consent).
  'notify.post': {
    params: obj(
      {
        title: str(120),
        body: str(1000),
        deepLink: str(512, { pattern: '^superapp://' }),
        channel: { enum: ['alerts', 'nudges', 'briefs', 'status'] },
        id: str(64, { pattern: '^[A-Za-z0-9_-]{1,64}$' }),
        at: str(40, { pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}' }),
        actions: {
          type: 'array',
          maxItems: 2,
          items: obj({ id: str(32, { pattern: '^[a-z][a-z0-9_]{0,31}$' }), label: str(24) }, ['id', 'label']),
        },
      },
      ['title'],
    ),
    scopes: (p: Record<string, unknown>) => (p.channel === 'alerts' ? ['notify.post', 'notify.alerts'] : ['notify.post']),
    since: 'M4',
  },
  'notify.cancel': { params: obj({ id: str(64) }, ['id']), scopes: fixed('notify.post'), since: 'M4' },
  'notify.badge': { params: obj({ count: { type: 'integer', minimum: 0, maximum: 9999 } }, ['count']), scopes: fixed('notify.post'), since: 'M4' },

  // device (M4)
  'device.info': { params: obj(), scopes: fixed('device.info'), since: 'M4' },
  'device.battery': { params: obj(), scopes: fixed('device.battery'), since: 'M4' },
  'device.network': { params: obj(), scopes: fixed('device.network'), since: 'M4' },
  'device.location': { params: obj({ highAccuracy: { type: 'boolean' } }), scopes: fixed('device.location'), since: 'M4' },
  'device.contacts.list': { params: obj({ query: str(100) }), scopes: fixed('device.contacts.read'), since: 'M4' },
  'device.haptics': { params: obj({ style: { enum: ['light', 'medium', 'heavy'] } }), scopes: fixed('device.haptics'), since: 'M4' },

  // device.health: Health Connect (ADR-010). status needs the scope declared but no consent (it shows
  // what the shell holds, so an app can offer "Connect"); request shows Health Connect's own dialog;
  // read/write never show a dialog and report what is missing instead.
  'device.health.status': { params: obj(), scopes: none, since: 'M4' },
  'device.health.request': {
    params: obj({ read: { ...READ_METRICS, minItems: 0 }, write: WRITE_TYPES }),
    scopes: (p) => (Array.isArray(p.write) && p.write.length > 0 ? ['device.health.read', 'device.health.write'] : ['device.health.read']),
    since: 'M4',
  },
  'device.health.read': {
    params: obj({ metrics: READ_METRICS, start: INSTANT, end: INSTANT, bucket: { enum: ['day', 'none'] } }, ['metrics', 'start', 'end']),
    scopes: fixed('device.health.read'),
    since: 'M4',
  },
  'device.health.write': {
    params: obj({ records: { type: 'array', items: HEALTH_RECORD, minItems: 1, maxItems: 100 } }, ['records']),
    scopes: fixed('device.health.write'),
    since: 'M4',
  },
  'device.health.delete': {
    params: obj({ type: { enum: [...HEALTH_WRITE_TYPES] }, clientIds: { type: 'array', items: CLIENT_ID, minItems: 1, maxItems: 100 } }, ['type', 'clientIds']),
    scopes: fixed('device.health.write'),
    since: 'M4',
  },

  // food (API 1.5, ADR-017): packaged foods via the owner's server (Open Food Facts, cached there).
  'food.lookup': { params: obj({ barcode: str(14, { pattern: '^\\d{8,14}$' }) }, ['barcode']), scopes: fixed('food.lookup'), since: 'M6' },
  'food.search': { params: obj({ query: str(100, { minLength: 2 }) }, ['query']), scopes: fixed('food.lookup'), since: 'M6' },

  // recipes (API 1.8, ADR-024 #1-#2): the shell proxies to the owner's server; the subapp never fetches.
  // Errors: INVALID_PARAMS (not an https address), SCOPE_DENIED, RATE_LIMITED, NOT_FOUND (no recipe on the page), UNAVAILABLE (offline, site error).
  'recipes.importUrl': { params: obj({ url: str(RECIPE_URL_MAX_LEN, { pattern: '^https://' }) }, ['url']), scopes: fixed('recipes.import'), since: 'M6' },

  // integrations (M6)
  'ha.states': { params: obj({ entityIds: { type: 'array', items: str(128), maxItems: 200 } }), scopes: fixed('home.read'), since: 'M6' },
  'ha.call': { params: obj({ domain: str(64), service: str(64), data: JSON_OBJECT }, ['domain', 'service']), scopes: fixed('home.control'), since: 'M6' },
  'ha.subscribe': { params: obj({ entityIds: { type: 'array', items: str(128), maxItems: 200 } }, ['entityIds']), scopes: fixed('home.read'), since: 'M6' },
  'media.search': { params: obj({ query: str(200), limit: { type: 'integer', minimum: 1, maximum: 100 } }, ['query']), scopes: fixed('media.read'), since: 'M6' },
  'media.item': { params: obj({ id: str(64) }, ['id']), scopes: fixed('media.read'), since: 'M6' },
  'media.streamUrl': { params: obj({ id: str(64) }, ['id']), scopes: fixed('media.play'), since: 'M6' },
  'media.playOn': { params: obj({ id: str(64), device: DEVICE }, ['id', 'device']), scopes: fixed('media.play'), since: 'M6' },
  'ai.chat': {
    params: obj(
      {
        messages: {
          type: 'array',
          minItems: 1,
          maxItems: 100,
          items: obj({ role: { enum: ['user', 'assistant'] }, content: str(100_000) }, ['role', 'content']),
        },
        system: str(20_000),
        maxTokens: { type: 'integer', minimum: 1, maximum: 8192 },
      },
      ['messages'],
    ),
    scopes: fixed('ai.chat'),
    since: 'M6',
  },
} as const satisfies Record<string, MethodSpec>;

export type MethodName = keyof typeof METHODS;

export function isMethodName(name: string): name is MethodName {
  return Object.prototype.hasOwnProperty.call(METHODS, name);
}
