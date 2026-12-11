import type { MethodName } from '@superapp/contracts';
import type { Handler } from '../bridge/types.ts';
import type { SyncEngine } from './engine.ts';
import { ShellError } from '../bridge/types.ts';

/**
 * Shared core collections that many apps contribute to (ADR-011). An app may only create, change or
 * delete records that carry its own id in the owner field; the scope (core.<x>.write) alone is not
 * enough, so one app cannot rewrite another app's agenda items or glances.
 */
export const APP_OWNED_FIELD: Readonly<Record<string, string>> = { core_agenda: 'source_app', core_glances: 'app_id' };

async function assertAppOwns(engine: SyncEngine, appId: string, collection: string, id: string | null, data: Record<string, unknown> | null): Promise<void> {
  const field = APP_OWNED_FIELD[collection];
  if (!field) return;
  if (data && field in data && data[field] !== appId) throw new ShellError('SCOPE_DENIED', `${collection}.${field} must be "${appId}".`);
  if (id === null) {
    if (!data || data[field] !== appId) throw new ShellError('SCOPE_DENIED', `${collection}.${field} must be "${appId}".`);
    return;
  }
  const existing = await engine.data.get(collection, id);
  if (existing && existing[field] !== appId) throw new ShellError('SCOPE_DENIED', `${collection} record ${id} belongs to ${String(existing[field])}.`);
}

/**
 * T-75 (SA-2026-005 M5-11): an agenda item or glance card may only deep-link to its own app, the
 * rule `notify.post` already enforces (T-48). Today opens the link, so a link to another app would
 * bypass `nav.open`. An empty link is allowed.
 */
function assertOwnLink(appId: string, collection: string, data: Record<string, unknown> | null): void {
  if (!APP_OWNED_FIELD[collection] || !data || !('deep_link' in data)) return;
  const link = data.deep_link;
  if (link === null || link === undefined || link === '') return;
  const own = `superapp://${appId}`;
  if (typeof link !== 'string' || (link !== own && !link.startsWith(`${own}/`))) {
    throw new ShellError('INVALID_PARAMS', `deep_link must point at this app (${own}/...).`);
  }
}

/**
 * Core collections only the shell reads and writes (SA-2026-005 T-72): the notification inbox holds
 * every app's notification text, so no subapp may list it, read it or forge rows in it, whatever
 * `core.<x>.*` scope its manifest declares.
 */
// core_events is the durable bus (ADR-024 #7, T-101): apps reach it only through bus.emit/poll/ack, which
// check topic ownership, shape and rate; a `core.events.*` scope in a manifest never opens it directly.
export const SHELL_ONLY_COLLECTIONS: ReadonlySet<string> = new Set(['core_notifications', 'core_events']);

/**
 * Collections apps may read (with their `core.<x>.read` scope) but never write (ADR-024 #13, T-102):
 * `core_recipes` is projected by the server from `recipes_recipes`, which is its only writer.
 */
export const READ_ONLY_COLLECTIONS: ReadonlySet<string> = new Set(['core_recipes', 'core_nutrition_day', 'core_training_day', 'core_air_quality']);

/** Collections only these apps may use at all, whatever scope a manifest declares (ADR-024 #14, T-102). */
export const COLLECTION_APPS: Readonly<Record<string, readonly string[]>> = { core_dietary_profile: ['eatwell', 'recipes'] };

const WRITE_METHODS: ReadonlySet<string> = new Set(['data.create', 'data.update', 'data.delete']);

function shellOnly(handlers: Partial<Record<MethodName, Handler>>): Partial<Record<MethodName, Handler>> {
  const out: Partial<Record<MethodName, Handler>> = {};
  for (const [m, h] of Object.entries(handlers) as [MethodName, Handler][]) {
    out[m] = (ctx, p) => {
      const c = p.collection;
      if (typeof c === 'string') {
        if (SHELL_ONLY_COLLECTIONS.has(c)) throw new ShellError('SCOPE_DENIED', `${c} is kept by the shell; apps cannot use it.`);
        if (READ_ONLY_COLLECTIONS.has(c) && WRITE_METHODS.has(m)) throw new ShellError('SCOPE_DENIED', `${c} is read-only; the server keeps it up to date.`);
        const allowed = COLLECTION_APPS[c];
        if (allowed && !allowed.includes(ctx.appId)) throw new ShellError('SCOPE_DENIED', `${c} is not available to ${ctx.appId}.`);
      }
      return h(ctx, p);
    };
  }
  return out;
}

export const READ_REFRESH_MAX_AGE_MS = 10_000;

/** M3 handlers: `data.*` (scopes and declared collections are checked by the router first). */
export function dataHandlers(engine: SyncEngine): Partial<Record<MethodName, Handler>> {
  const str = (v: unknown) => String(v);
  // Reads also pull from the server, but at most once per 10 s per collection (realtime covers the rest).
  const refreshLater = (collection: string) => void engine.refresh(collection, { maxAgeMs: READ_REFRESH_MAX_AGE_MS });
  return shellOnly({
    'data.list': async (_ctx, p) => {
      const res = await engine.data.list(str(p.collection), {
        filter: p.filter as string | undefined,
        sort: p.sort as string | undefined,
        page: p.page as number | undefined,
        perPage: p.perPage as number | undefined,
      });
      refreshLater(str(p.collection)); // local first, then server (spec §Read path)
      return res;
    },
    'data.get': async (_ctx, p) => {
      const r = await engine.data.get(str(p.collection), str(p.id));
      refreshLater(str(p.collection));
      return r;
    },
    'data.create': async ({ appId }, p) => {
      assertOwnLink(appId, str(p.collection), p.data as Record<string, unknown>);
      await assertAppOwns(engine, appId, str(p.collection), null, p.data as Record<string, unknown>);
      return engine.data.create(appId, str(p.collection), p.data as Record<string, unknown>, p.id as string | undefined);
    },
    'data.update': async ({ appId }, p) => {
      assertOwnLink(appId, str(p.collection), p.data as Record<string, unknown>);
      await assertAppOwns(engine, appId, str(p.collection), str(p.id), p.data as Record<string, unknown>);
      return engine.data.update(appId, str(p.collection), str(p.id), p.data as Record<string, unknown>, p.baseVersion as number | undefined);
    },
    'data.delete': async ({ appId }, p) => {
      await assertAppOwns(engine, appId, str(p.collection), str(p.id), null);
      return engine.data.delete(appId, str(p.collection), str(p.id));
    },
    'data.subscribe': ({ appId }, p) => {
      const subscriptionId = engine.subscribe(appId, str(p.collection));
      refreshLater(str(p.collection));
      return { subscriptionId };
    },
    'data.unsubscribe': ({ appId }, p) => ({ ok: engine.unsubscribe(appId, str(p.subscriptionId)) }),
  });
}
